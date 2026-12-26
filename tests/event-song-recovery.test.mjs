import assert from 'node:assert/strict'
import test from 'node:test'
import { mountEditor } from '../src/events/editor.js'

const track = {
  live_track_id: 10, name: 'Recovered track', name_en: '', member_category: 1,
  live_time: 120, cover_asset: '', daily: false, detailed: false,
  charts: [{ live_setting_id: null, difficulty: 4, stage_level: 9, attribute_icon_id: 1 }],
}
const detailedTrack = {
  ...track, detailed: true,
  charts: [{ live_setting_id: 1042, difficulty: 4, stage_level: 9, attribute_icon_id: 1,
    s_rank_combo: 450, swing_flag: 0, ac_flag: 0 }],
}

function deferred() {
  let resolve, reject
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

async function waitFor(condition) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (condition()) return
    await new Promise(resolve => setImmediate(resolve))
  }
  assert.fail('Timed out waiting for the editor')
}

function editorHarness(t, { saved, tracks, loadTracks, loadTrackDetail, deployment, memberService: customMemberService, jpRewards = {} }) {
  const originals = {
    document: globalThis.document, window: globalThis.window,
    location: globalThis.location, indexedDB: globalThis.indexedDB,
  }
  t.after(() => Object.assign(globalThis, originals))

  const listeners = new Map(), created = [], nodes = new Map()
  const makeNode = () => ({
    hidden: false, inert: false, innerHTML: '', textContent: '',
    classList: { toggle() {}, remove() {}, add() {} },
    setAttribute() {}, removeAttribute() {}, append() {}, replaceChildren() {},
    querySelector() { return null }, querySelectorAll() { return [] },
    getBoundingClientRect() { return { top: 0 } },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    },
  })
  const root = makeNode()
  root.querySelector = selector => {
    if (!nodes.has(selector)) nodes.set(selector, makeNode())
    return nodes.get(selector)
  }
  globalThis.document = { createElement() { const node = makeNode(); created.push(node); return node } }
  globalThis.window = { confirm: () => true }
  globalThis.location = { pathname: '/events' }

  let stored = saved ? structuredClone(saved) : undefined
  globalThis.indexedDB = {
    open() {
      const request = {}
      queueMicrotask(() => {
        request.result = {
          close() {},
          transaction() {
            const transaction = {
              objectStore() {
                return {
                  get() {
                    const operation = { result: structuredClone(stored) }
                    queueMicrotask(() => { operation.onsuccess?.(); transaction.oncomplete() })
                    return operation
                  },
                  openCursor() { const operation = { result: null }; queueMicrotask(() => operation.onsuccess?.()); return operation },
                  put(record) {
                    stored = structuredClone(record)
                    const operation = { result: undefined }
                    queueMicrotask(() => transaction.oncomplete())
                    return operation
                  },
                }
              },
            }
            return transaction
          },
        }
        request.onsuccess()
      })
      return request
    },
  }

  const snapshot = {
    revision: 0,
    document: { schema_version: 1, base_client_version: '59.4', templates: {}, events: {} },
    jpRewards, prizes: [],
    ...(tracks ? { tracks } : {}),
  }
  const memberService = customMemberService || { peopleCount: 0, getCard() {}, async ensureCards() { return [] }, previewUrl() {} }
  const api = { async loadItems() { return [] }, loadTracks, loadTrackDetail, deployment }
  mountEditor(root, snapshot, memberService, {}, api, () => '', () => {})
  return {
    html: () => created[0].innerHTML,
    results: () => nodes.get('#music-results')?.innerHTML || '',
    stored: () => stored,
    async click(act) {
      await listeners.get('click')[0]({ target: { closest: () => ({ dataset: { act } }) } })
    },
    input(field, value) {
      const event = { target: { dataset: { field }, value, removeAttribute() {} } }
      for (const listener of listeners.get('input')) listener(event)
    },
    changeTrack(id) {
      const event = { target: { id: '', matches: selector => selector === 'input[data-track]',
        dataset: { track: String(id), pool: '0' }, checked: true } }
      for (const listener of listeners.get('change')) listener(event)
    },
  }
}

test('reopened event drafts retain their captured revision across status refreshes', async t => {
  const saved = {
    rev: 2, step: 0, eventId: 'd'.repeat(32), eventBase: null, globalRevision: 1, art: [],
    data: { k: 0, art: [null, null], name: 'Retained draft', focus: [], songs: [], multi: true,
      files: {}, rows: [], times: ['2027-01-02T16:00', '2027-01-09T15:00', '2027-01-09T15:10', '2027-01-16T15:00'] },
  }
  const editor = editorHarness(t, { saved, loadTracks: async () => [],
    deployment: async () => ({ revision: 5, pending_apply: true, dirty_domains: ['events'], entries: {}, installed: {} }) })
  await waitFor(() => /版本 1/.test(editor.html()))
  await editor.click('refresh-deployment')
  assert.match(editor.html(), /版本 1/)
  assert.match(editor.html(), /Retained draft|继续草稿/)
})

test('browser draft restores before song requests finish and retries legacy references without losing edits', async t => {
  const firstRequest = deferred(), retryRequest = deferred()
  let songCalls = 0, detailCalls = 0
  const saved = {
    rev: 3, step: 2, eventId: 'a'.repeat(32), eventBase: null, art: [],
    data: {
      k: 0, art: [null, null], name: 'Saved name', focus: [],
      songs: [['0', 1042]], multi: true, files: {}, rows: [],
      times: ['2027-01-02T16:00', '2027-01-09T15:00', '2027-01-09T15:10', '2027-01-16T15:00'],
    },
  }
  const editor = editorHarness(t, {
    saved,
    loadTracks() {
      songCalls++
      return songCalls === 1 ? firstRequest.promise : retryRequest.promise
    },
    async loadTrackDetail() { detailCalls++; return { ...detailedTrack, member_category: 2 } },
  })

  try {
    await waitFor(() => songCalls === 1)
    assert.match(editor.html(), /继续草稿 v3 · 配置曲目/)

    firstRequest.reject(new Error('temporary songs outage'))
    await waitFor(() => /曲目.*加载失败/.test(editor.html()))
    assert.match(editor.html(), /data-act="retry-songs"/)

    const retry = editor.click('retry-songs')
    await waitFor(() => songCalls === 2)
    assert.doesNotMatch(editor.html(), /曲目列表加载失败/)
    await editor.click('hub-deploy')
    assert.match(editor.html(), /chart:1042/)
    assert.doesNotMatch(editor.html(), /已失效 · chart:1042/)
    await editor.click('save')
    await waitFor(() => editor.stored().data.songs[0] === 'chart:1042')
    await editor.click('tab4')
    editor.input('name', 'Edited during retry')
    retryRequest.resolve([{ ...track, member_category: 2 }])
    await retry
    await waitFor(() => detailCalls === 1)
    assert.match(editor.html(), /Edited during retry/)

    await editor.click('tab2')
    assert.match(editor.html(), /已选 <b>Recovered track<\/b>/)
    await editor.click('save')
    await waitFor(() => editor.stored().rev === 4)
    assert.equal(editor.stored().data.name, 'Edited during retry')
    assert.equal(editor.stored().data.team, 2)
    assert.deepEqual(editor.stored().data.songs, [10])
  } finally {
    firstRequest.resolve([])
    retryRequest.resolve([])
  }
})

test('legacy charts for one Token Collection track remain one selection after delayed hydration', async t => {
  const songs = deferred()
  const saved = {
    rev: 2, step: 2, eventId: 'b'.repeat(32), eventBase: null, art: [],
    data: {
      k: 0, team: 1, art: [null, null], name: 'Legacy modes', focus: [],
      songs: [['0', 1041], ['0', 1042]], multi: true, files: {}, rows: [],
      times: ['2027-01-02T16:00', '2027-01-09T15:00', '2027-01-09T15:10', '2027-01-16T15:00'],
    },
  }
  const editor = editorHarness(t, {
    saved,
    loadTracks() { return songs.promise },
    async loadTrackDetail() {
      return { ...detailedTrack, charts: [
        { ...detailedTrack.charts[0], live_setting_id: 1041, difficulty: 3 },
        detailedTrack.charts[0],
      ] }
    },
  })

  try {
    await waitFor(() => /继续草稿 v2/.test(editor.html()))
    await editor.click('hub-deploy')
    assert.match(editor.html(), /chart:1041/)
    assert.match(editor.html(), /chart:1042/)
    songs.resolve([track])
    await waitFor(() => /已选 <b>Recovered track<\/b>/.test(editor.html()))
    assert.doesNotMatch(editor.html(), /旧草稿有 .* 首活动曲/)
    await editor.click('save')
    await waitFor(() => editor.stored().data.songs[0] === 10)
    assert.deepEqual(editor.stored().data.songs, [10])
  } finally {
    songs.resolve([])
  }
})

test('an explicitly chosen team survives late legacy draft hydration', async t => {
  const songs = deferred()
  const saved = {
    rev: 1, step: 2, eventId: 'c'.repeat(32), eventBase: null, art: [],
    data: {
      k: 0, art: [null, null], name: 'Team choice', focus: [],
      songs: [['0', 1042]], multi: true, files: {}, rows: [],
      times: ['2027-01-02T16:00', '2027-01-09T15:00', '2027-01-09T15:10', '2027-01-16T15:00'],
    },
  }
  const editor = editorHarness(t, {
    saved,
    loadTracks() { return songs.promise },
    async loadTrackDetail() { return { ...detailedTrack, member_category: 2 } },
  })

  try {
    await waitFor(() => /继续草稿 v1/.test(editor.html()))
    await editor.click('hub-deploy')
    await editor.click('tab0')
    await editor.click('team-1')
    songs.resolve([{ ...track, member_category: 2 }])
    await editor.click('tab2')
    await waitFor(() => /已选 <b>Recovered track<\/b>/.test(editor.html()))
    await editor.click('save')
    await waitFor(() => editor.stored().rev === 2)
    assert.equal(editor.stored().data.team, 1)
    assert.deepEqual(editor.stored().data.songs, [10])
  } finally {
    songs.resolve([])
  }
})

test('Score Match retries failed visible track details and enables the real chart after success', async t => {
  let detailCalls = 0
  const editor = editorHarness(t, {
    tracks: [track],
    async loadTracks() { return [track] },
    async loadTrackDetail() {
      detailCalls++
      if (detailCalls < 3) throw new Error('temporary track outage')
      return detailedTrack
    },
  })
  await editor.click('hub-deploy')
  await editor.click('kind1')
  await editor.click('tab2')
  await waitFor(() => /data-act="retry-songs"/.test(editor.results()))
  assert.match(editor.results(), /谱面信息加载失败/)
  assert.match(editor.results(), /disabled/)
  assert.equal(detailCalls, 1)

  await editor.click('retry-songs')
  await waitFor(() => detailCalls === 2 && /谱面信息加载失败/.test(editor.results()))
  assert.match(editor.results(), /data-act="retry-songs"/)
  await editor.click('retry-songs')
  await waitFor(() => detailCalls === 3 && /Recovered track/.test(editor.results()) && !/disabled/.test(editor.results()))
  assert.doesNotMatch(editor.results(), /加载失败|正在加载谱面信息/)

  editor.changeTrack(10)
  await editor.click('save')
  await waitFor(() => !!editor.stored())
  assert.deepEqual(editor.stored().data.songs, [['0', 't10']])
  assert.deepEqual(editor.stored().scoreMatchPools.map(item => item.live_setting_id), [1042, 1042])
})

test('draft saved on step 0 hydrates focus cards when navigating to rewards', async t => {
  const cards = new Map()
  let ensureCalls = 0
  const saved = {
    rev: 1, step: 0, eventId: 'd'.repeat(32), eventBase: null, art: [],
    data: {
      k: 0, team: 1, art: [null, null], name: 'Step 0 draft', focus: [132],
      songs: [], multi: false, files: {}, rows: [],
      times: ['2027-01-02T16:00', '2027-01-09T15:00', '2027-01-09T15:10', '2027-01-16T15:00'],
    },
  }
  const editor = editorHarness(t, {
    saved,
    jpRewards: { '0-0': { num: 1, name: 'Test', start: '2013-05-03', pt: [[100, 0, 100]], rank: [[1, 100, 1, 1]] } },
    async loadTracks() { return [] },
    memberService: {
      peopleCount: 0,
      getCard(id) { return cards.get(id) },
      async ensureCards(ids) {
        ensureCalls++
        const loaded = ids.map(id => ({
          id, no: 127, who: 9, zhName: '矢泽妮可', zhTitle: '炎夏',
          rarity: 'UR', color: 'Pure', team: "μ's", name: '矢澤にこ', title: '真夏', sub: 'BiBi', kind: 1, avatar: '',
        }))
        for (const c of loaded) cards.set(c.id, c)
        return loaded
      },
      previewUrl() { return '' },
    },
  })
  await waitFor(() => /继续草稿 v1 · 活动类型/.test(editor.html()))
  await editor.click('hub-deploy')
  assert.equal(ensureCalls, 0)
  await editor.click('tab3')
  await waitFor(() => ensureCalls === 1 && /No\.127 矢泽妮可/.test(editor.html()))
  assert.doesNotMatch(editor.html(), /选中的社员卡已失效/)
})
