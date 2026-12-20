import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { createRenderer, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterLink, RouterView } from 'vue-router'

const vuePlugin = vue()
const origTransform = vuePlugin.transform
vuePlugin.transform = function (code, id, opts) {
  return origTransform.call(this, code, id, { ...opts, ssr: false })
}
const vite = await createServer({
  configFile: false, plugins: [vuePlugin],
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom',
})
const { cardPreview, framePreview, listUnits, pageSizes, previewUrl, unitDetail, unitListPath } =
  await vite.ssrLoadModule('/src/api/catalog.ts')
const { readOverrideSnapshot } = await vite.ssrLoadModule('/src/api/members.ts')
const { skillAt, statsAt } = await vite.ssrLoadModule('/src/members/catalog.ts')
const { draftKey, editableFields, prepareSkillSync, previewEdits, skillScope } =
  await vite.ssrLoadModule('/src/members/editor.ts')
const { createLibrary } = await vite.ssrLoadModule('/src/members/skillTemplates.ts')
const { fillTables, loadIndex } = await vite.ssrLoadModule('/src/members/search.ts')
const { ensureCards, ensureGrowthBase, ensurePracticeSkills, loadDetail, loadPeerDetails, loadTemplate } =
  await vite.ssrLoadModule('/src/members/loaders.ts')
const MemberAvatar = (await vite.ssrLoadModule('/src/members/MemberAvatar.vue')).default
const MemberEditor = (await vite.ssrLoadModule('/src/members/MemberEditor.vue')).default
const MemberEditorView = (await vite.ssrLoadModule('/src/views/MemberEditorView.vue')).default
const MemberPicker = (await vite.ssrLoadModule('/src/members/MemberPicker.vue')).default
const MemberWorkspace = (await vite.ssrLoadModule('/src/members/MemberWorkspace.vue')).default
const eventsApi = await vite.ssrLoadModule('/src/api/events.ts')
const songsApi = await vite.ssrLoadModule('/src/api/songs.ts')
const { mountEditor } = await vite.ssrLoadModule('/src/events/editor.js')
await vite.close()

const fixture = JSON.parse(readFileSync(new URL('./fixtures/memberCatalogFixture.json', import.meta.url), 'utf8'))
const taxonomy = JSON.parse(readFileSync(new URL('../src/members/taxonomy.json', import.meta.url), 'utf8'))
const nico = fixture.cards.find(c => c.no === 127)
const firstCard = fixture.cards[0]

function makeUnitDetail(card, overrides = {}) {
  return {
    card,
    native: { unit_id: card.id, unit_number: card.no },
    original: card.id >= 1000001 ? null : { card, native: { unit_id: card.id, unit_number: card.no } },
    override: {},
    growth: fixture.growth[card.pattern],
    unit_level_limit_id: card.rarity === 'UR' && card.stats.length > 1 ? 1 : null,
    limit_growth: fixture.limitGrowth,
    skill_levels: card.sid ? fixture.skillLevels[card.sid] : null,
    centers: fixture.centers,
    pairs: fixture.duos.find(d => d[0].ids.includes(card.id)) ?? [],
    previews: {
      avatar_normal: `/api/v1/previews/units/official/${card.id}/avatar_normal.png`,
      avatar_rank_max: `/api/v1/previews/units/official/${card.id}/avatar_rank_max.png`,
      normal: `/api/v1/previews/units/official/${card.id}/normal.png`,
      rank_max: `/api/v1/previews/units/official/${card.id}/rank_max.png`,
      pairs: [],
    },
    translations: { zh: fixture.zh, en: fixture.en },
    ...overrides,
  }
}

test('members initial browse requests only catalog summary and unit 1 detail with zero GitHub or legacy fetches', async t => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(String(url))
    if (String(url).startsWith('/api/v1/members/catalog?')) {
      return Response.json({
        items: fixture.cards.slice(0, 24).map(c => ({
          ...c,
          previews: { avatar_normal: `/api/v1/previews/units/official/${c.id}/avatar_normal.png`, pairs: [] },
          paired: false,
        })),
        total: 3828,
        page: 1,
        page_size: 24,
        facets: { kind: { 1: 1599, 2: 611, 3: 700, 5: 918 }, effect: { 5: 100, 9: 50 }, trigger: { 3: 80 } },
      })
    }
    if (String(url) === '/api/v1/members/catalog/1') {
      return Response.json(makeUnitDetail(firstCard))
    }
    throw new Error('Unexpected request during member browse: ' + url)
  })

  const index = await loadIndex()
  assert.deepEqual(requests, [
    '/api/v1/members/catalog?page_size=24&kind=1%2C2%2C3%2C5%2C4%2C6%2C7',
    '/api/v1/members/catalog/1',
  ])
  assert.ok(!requests.some(u => u.includes('catalog-59.4.json') || u.includes('ganbaru') || u.includes('overrides') || u.includes('sync-status')))
  assert.equal(index.options.kind.find(o => o.id === '1').count, 1599)
  assert.equal(index.byId.get(firstCard.id).id, firstCard.id)
  assert.deepEqual(pageSizes, [24, 48, 96])
  assert.equal(unitListPath({ q: 'ID:132', page: 1, page_size: 48, filters: { kind: ['1', '2', '3', '5'] } }),
    '/api/v1/members/catalog?q=ID%3A132&page=1&page_size=48&kind=1%2C2%2C3%2C5')
  assert.equal(unitListPath({ page: 2, page_size: 96, sort: 'stat:2:smile', direction: 'desc' }),
    '/api/v1/members/catalog?sort=stat%3A2%3Asmile&direction=desc&page=2&page_size=96')
})

test('lazy member loaders, custom bases, practice skills and unified preview helpers follow Stage 5 contracts', async t => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async url => {
    const path = String(url)
    requests.push(path)
    if (path.startsWith('/api/v1/members/catalog/')) {
      const id = Number(path.split('/').pop())
      const card = fixture.cards.find(c => c.id === id)
      return Response.json(makeUnitDetail(card))
    }
    if (path.startsWith('/api/v1/members/catalog?')) {
      const parsed = new URL(path, 'http://localhost')
      const q = parsed.searchParams.get('q')
      const sid = parsed.searchParams.get('sid')
      const kind = parsed.searchParams.get('kind')
      const effect = parsed.searchParams.get('effect')
      let items = fixture.cards
      if (q === 'ID:' + nico.id) items = [nico]
      else if (sid) items = fixture.cards.filter(c => c.sid === Number(sid))
      else if (kind === '4' && effect === '0') items = fixture.cards.filter(c => c.kind === 4 && c.effect === 0)
      return Response.json({ items, total: items.length, page: 1, page_size: 96, facets: {} })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  assert.equal('sharedSkills' in taxonomy, false)

  const index = await loadIndex()
  requests.length = 0

  const detail = await loadDetail(index, nico.id)
  assert.equal(detail.card.id, nico.id)
  assert.ok(index.data.skillLevels[nico.sid].length === 16)
  assert.ok(index.data.limitGrowth[1].length > 0)

  const peerIds = fixture.cards.filter(c => c.sid === 1 && c.rarity === 'R' && c.kind !== 3).map(c => c.id)
  const peers = await loadPeerDetails(index, peerIds)
  assert.equal(peers.length, peerIds.length)
  assert.ok(!requests.some(u => u.includes('/api/v1/members/overrides') || u.includes('sid=1')))

  const tpl = await loadTemplate(index, 29)
  assert.equal(tpl.sid, 29)
  assert.ok(index.data.skillLevels[29].length > 0)

  const base = await ensureGrowthBase(index, 5, 'UR', 'Smile')
  assert.equal(base.kind, 5)
  assert.equal(base.rarity, 'UR')

  await ensurePracticeSkills(index)
  assert.ok(index.data.cards.some(c => c.kind === 4 && c.effect === 0))

  await ensureCards(index, [3989])
  assert.equal(index.byId.get(3989).no, 3881)

  // Preview URLs and missing fallback contracts
  assert.equal(cardPreview(nico, 'normal', 'medium'), `/api/v1/previews/units/official/${nico.id}/normal.png?variant=medium`)
  assert.equal(cardPreview({ id: 1000001, previews: { main_rendered: '/api/v1/previews/units/custom/1000001/assets/main-crop.png' } }, 'main_rendered', 'thumb'),
    '/api/v1/previews/units/custom/1000001/assets/main-crop.png?variant=thumb')
  assert.equal(cardPreview({ id: 1000001 }, 'main_rendered', 'thumb'), undefined)
  assert.equal(framePreview('ev_01'), '/api/v1/previews/frames/ev_01.png?variant=full')
  assert.equal(previewUrl('events/definitions/abc/assets/banner.png', 'thumb'),
    '/api/v1/previews/events/definitions/abc/assets/banner.png?variant=thumb')
  assert.ok(!requests.some(u => u.includes('ganbaru')))
})

test('events initial load fetches summaries only and loads details, templates, items, tracks and pickers lazily', async t => {
  const requests = []
  const eventId = 'a'.repeat(32)
  const storedEvent = {
    k: 0,
    team: 1,
    multi: false,
    noFocus: false,
    focus: [nico.id],
    additional: {},
    name: 'Winter Live',
    songs: [1],
    rows: [[0, '100', '0', 'u' + nico.id, '1']],
    times: ['2027-01-02T16:00', '2027-01-09T15:00', '2027-01-09T15:10', '2027-01-16T15:00'],
    revision: 2,
    art: [`events/definitions/${eventId}/assets/banner.png`, `events/definitions/${eventId}/assets/background.png`],
  }
  const fullTemplate = {
    id: 'jp-0-0',
    k: 0,
    v: 2,
    variant: 0,
    name: '1 张 SR',
    note: 'Edited',
    people: '',
    rows: [[0, '1000', '0', 's1', '1']],
  }
  const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

  t.mock.method(globalThis, 'fetch', async (url, opts = {}) => {
    const path = String(url)
    requests.push([opts.method || 'GET', path])
    if (path === '/api/v1/events') {
      return Response.json({
        base_commit_sha: null,
        target: { repo: 'owner/static', branch: 'main', path: 'events/config.json' },
        document: {
          schema_version: 1,
          base_client_version: '59.4',
          templates: {
            'jp-0-0': { id: 'jp-0-0', k: 0, v: 2, variant: 0, name: '1 张 SR', note: 'Edited', people: '' },
          },
          events: {
            [eventId]: {
              id: eventId,
              name: 'Winter Live',
              k: 0,
              revision: 2,
              state: 'configured',
              published_event_id: null,
              published_revision: null,
              published_saved_revision: null,
              schedule: { start_at: '2027-01-02T08:00:00+00:00' },
              previews: {
                banner: `/api/v1/previews/events/definitions/${eventId}/assets/banner.png`,
                background: `/api/v1/previews/events/definitions/${eventId}/assets/background.png`,
              },
            },
          },
        },
        jpRewards: { '0-0': { num: 1, name: 'Test', start: '2013-05-03', pt: [[100, 0, 100]], rank: [[1, 100, 1, 1]] } },
        prizes: ['金币', '友情点', 'Loveca', '招募券', '贴纸'],
        modules: {
          events: { active_revision: '11111111aaaa', github_head_sha: '22222222bbbb', in_sync: false, pending_deployment: true },
        },
        write_configured: true,
      })
    }
    if (path === `/api/v1/events/${eventId}`) {
      return Response.json({ base_commit_sha: '22222222bbbb', target: null, document: storedEvent })
    }
    if (path.startsWith(`/api/v1/events/${eventId}/images`)) {
      return Response.json({ images: [pngBytes.toString('base64'), pngBytes.toString('base64')] })
    }
    if (path === '/api/v1/events/templates/jp-0-0') {
      return Response.json({ base_commit_sha: '22222222bbbb', target: null, document: fullTemplate })
    }
    if (path.startsWith('/api/v1/items?')) {
      return Response.json({ items: [], total: 0, page: 1, page_size: 96 })
    }
    if (path.startsWith('/api/v1/songs?')) {
      return Response.json({
        items: [{
          live_track_id: 1,
          name: 'Bokura no LIVE',
          name_en: 'Bokura no LIVE',
          member_category: 1,
          live_time: 120,
          cover_asset: 'assets/image/live/icon_001.png',
          in_rotation: false,
          difficulties: [{ difficulty: 1, stage_level: 1, attribute_icon_id: 1, modes: ['normal'] }],
        }],
        total: 1,
        page: 1,
        page_size: 100,
      })
    }
    if (path === '/api/v1/songs/1') {
      return Response.json({
        base_commit_sha: '22222222bbbb',
        track: {
          live_track_id: 1,
          origin: 'official',
          enabled: true,
          archived: false,
          name: 'Bokura no LIVE',
          name_en: 'Bokura no LIVE',
          name_kana: '',
          name_kana_en: null,
          member_category: 1,
          member_tag_id: 1,
          unit_type_id: null,
          live_time: 120,
          title_asset: null,
          title_asset_en: null,
          sound_asset: null,
          asset_overrides: {},
          settings: [{
            live_setting_id: 101,
            difficulty: 1,
            stage_level: 1,
            attribute_icon_id: 1,
            live_icon_asset: 'assets/image/live/icon_001.png',
            live_icon_asset_en: null,
            asset_movie_id: null,
            asset_background_id: null,
            notes_setting_asset: null,
            notes_setting_asset_en: null,
            c_rank_score: 1,
            b_rank_score: 2,
            a_rank_score: 3,
            s_rank_score: 4,
            c_rank_combo: 10,
            b_rank_combo: 20,
            a_rank_combo: 30,
            s_rank_combo: 100,
            ac_flag: 0,
            swing_flag: 0,
            lane_count: 9,
            entries: [{ mode: 'normal', live_difficulty_id: 1, enabled: true }],
          }],
        },
        references: {
          live_clear_count: 0,
          normal_unlock_count: 0,
          live_replay_count: 0,
          event_references: [],
          can_hard_delete: false,
          hard_delete_block_reason: null,
        },
      })
    }
    if (path === '/api/v1/assets/sync-status') {
      return Response.json({
        catalog_configured: true,
        github_configured: true,
        github_repo: 'owner/static',
        github_branch: 'main',
        active_revision: '11111111aaaa',
        active_built_at: '2026-12-20T00:00:00Z',
        active_track_count: 10,
        github_head_sha: '22222222bbbb',
        github_head_message: 'feat(units): update 132',
        in_sync: false,
        pending_deployment: true,
        modules: {
          units: { active_revision: '11111111aaaa', github_head_sha: '22222222bbbb', in_sync: false, pending_deployment: true },
          events: { active_revision: '11111111aaaa', github_head_sha: '22222222bbbb', in_sync: false, pending_deployment: true },
        },
        latest_workflow: { status: 'completed', conclusion: 'success', html_url: null, updated_at: null, head_sha: '22222222bbbb' },
        error: null,
      })
    }
    if (path === '/api/v1/assets/sync-now' && opts.method === 'POST') {
      return Response.json({ triggered: true, trigger_file: '/tmp/sync', triggered_at: '2026-12-20T00:01:00Z' })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  // 1. Initial browse fetches ONLY /api/v1/events
  const snapshot = await eventsApi.loadEvents()
  assert.deepEqual(requests, [['GET', '/api/v1/events']])

  // 2. Mount editor with minimal DOM shim and verify zero extra requests + summary rendering
  const listeners = new Map()
  const makeNode = (id = '') => ({
    id,
    hidden: false,
    inert: false,
    innerHTML: '',
    textContent: '',
    classList: { toggle() {}, remove() {}, add() {} },
    setAttribute() {},
    removeAttribute() {},
    append() {},
    replaceChildren() {},
    querySelector() { return null },
    querySelectorAll() { return [] },
    getBoundingClientRect() { return { top: 0 } },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    },
  })
  const root = makeNode('npps-events')
  let createdDivs = []
  const origDoc = globalThis.document
  const origWin = globalThis.window
  const origCreateImageBitmap = globalThis.createImageBitmap
  const origIndexedDB = globalThis.indexedDB
  globalThis.document = {
    createElement(tag) {
      const n = makeNode(tag)
      if (tag === 'div') createdDivs.push(n)
      if (tag === 'canvas') {
        n.width = 0
        n.height = 0
        n.getContext = () => ({ drawImage() {}, imageSmoothingQuality: 'high' })
        n.toDataURL = () => 'data:image/png;base64,AA=='
      }
      return n
    },
  }
  globalThis.window = { confirm: () => true }
  globalThis.location = { pathname: '/events' }
  globalThis.createImageBitmap = async () => ({ width: 1380, height: 640, close() {} })
  globalThis.indexedDB = { open() { return { set onerror(fn) { fn() } } } }

  try {
    const shownCalls = []
    const memberService = {
      peopleCount: 286,
      async ensureCards(ids) {
        return ids.map(id => ({
          id, no: 127, who: 9, zhName: '矢泽妮可', zhTitle: '炎夏', rarity: 'UR', color: 'Pure',
          team: "μ's", name: '矢澤にこ', title: '真夏', sub: 'BiBi', kind: 1,
          avatar: `/api/v1/previews/units/official/${id}/avatar_normal.png?variant=thumb`,
        }))
      },
      getCard(id) {
        return {
          id, no: 127, who: 9, zhName: '矢泽妮可', zhTitle: '炎夏', rarity: 'UR', color: 'Pure',
          team: "μ's", name: '矢澤にこ', title: '真夏', sub: 'BiBi', kind: 1,
          avatar: `/api/v1/previews/units/official/${id}/avatar_normal.png?variant=thumb`,
        }
      },
      previewUrl,
    }
    mountEditor(
      root,
      snapshot,
      memberService,
      {},
      eventsApi,
      songsApi.previewAssetUrl,
      (...args) => shownCalls.push(args),
    )

    // After mount, still ONLY GET /api/v1/events was called!
    assert.deepEqual(requests, [['GET', '/api/v1/events']])
    const homeHtml = createdDivs[0].innerHTML
    assert.match(homeHtml, /Winter Live · 2027-01-02 16:00/)
    assert.match(homeHtml, /待部署 · GitHub 22222222 · 已安装 11111111/)
    assert.match(homeHtml, /\/api\/v1\/previews\/events\/definitions\/a{32}\/assets\/banner\.png\?variant=thumb/)
    assert.ok(!homeHtml.includes('ganbaru'))

    // 3. Open saved event lazily
    const click = listeners.get('click')[0]
    await click({ target: { closest: () => ({ dataset: { act: `open-event-${eventId}` } }) } })
    assert.ok(requests.some(([, p]) => p === `/api/v1/events/${eventId}`))
    assert.ok(requests.some(([, p]) => p.startsWith(`/api/v1/events/${eventId}/images`)))
    assert.ok(requests.some(([, p]) => p.startsWith('/api/v1/items?')))
    assert.ok(requests.some(([, p]) => p.startsWith('/api/v1/songs?')))
    assert.ok(requests.some(([, p]) => p === '/api/v1/songs/1'))
    const detailHtml = createdDivs[0].innerHTML
    assert.match(detailHtml, /\/api\/v1\/previews\/units\/official\/132\/avatar_normal\.png\?variant=thumb/)
    assert.ok(!detailHtml.includes('ganbaru'))

    // 4. Open template library lazily -> fetches /api/v1/events/templates/jp-0-0 and hydrates rows
    await click({ target: { closest: () => ({ dataset: { act: 'hub-open' } }) } })
    await new Promise(resolve => setTimeout(resolve, 10))
    assert.ok(requests.some(([, p]) => p === '/api/v1/events/templates/jp-0-0'))
    const policyHtml = createdDivs[0].innerHTML
    assert.match(policyHtml, /累计 PT <small>1 条<\/small>/)
    assert.match(policyHtml, /value="1000"/)
    assert.doesNotMatch(policyHtml, /有未保存的修改/)

    // 5. Sync status & sync trigger contract
    const status = await songsApi.getSyncStatus()
    assert.equal(status.modules.units.pending_deployment, true)
    assert.equal(status.modules.events.pending_deployment, true)
    const triggered = await songsApi.triggerSyncNow()
    assert.equal(triggered.triggered, true)
  } finally {
    globalThis.document = origDoc
    globalThis.window = origWin
    globalThis.createImageBitmap = origCreateImageBitmap
    globalThis.indexedDB = origIndexedDB
  }
})

function makeVDomHost() {
  const createNode = (tag, text = '') => {
    const listeners = new Map()
    return {
      tag,
      text,
      props: {},
      children: [],
      parentNode: null,
      scrollTop: 0,
      style: {},
      value: '',
      selected: false,
      get options() { return this.querySelectorAll('option') },
      getRootNode() { return this },
      _vei: {},
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set())
        listeners.get(type).add(fn)
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn) },
      dispatchEvent(event) {
        for (const fn of listeners.get(event.type) ?? []) fn(event)
        return true
      },
      querySelectorAll(selector) {
        const found = []
        const match = node => {
          if (!node || typeof node !== 'object') return
          if (node.tag && matchesSelector(node, selector)) found.push(node)
          for (const child of node.children ?? []) match(child)
        }
        for (const child of this.children ?? []) match(child)
        return found
      },
      querySelector(selector) {
        return this.querySelectorAll(selector)[0] ?? null
      },
      matches(selector) { return matchesSelector(this, selector) },
      focus() {},
      scrollIntoView() {},
      showModal() {},
      close() {},
    }
  }
  const textOf = node => node?.tag === '#text' ? node.text : (node?.children ?? []).map(textOf).join('')
  function matchesSelector(node, selector) {
    if (selector.startsWith('#')) return node.props.id === selector.slice(1)
    const attr = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/)
    if (attr) {
      const val = node.props[attr[1]]
      return attr[2] === undefined ? val !== undefined : String(val) === attr[2]
    }
    return node.tag === selector
  }
  const { createApp } = createRenderer({
    createElement: tag => createNode(tag),
    createText: text => createNode('#text', text),
    createComment: text => createNode('#comment', text),
    setText: (node, text) => { node.text = text },
    setElementText: (node, text) => { node.children = text ? [createNode('#text', text)] : [] },
    insert(child, parent, anchor) {
      if (child.parentNode) {
        const idx = child.parentNode.children.indexOf(child)
        if (idx >= 0) child.parentNode.children.splice(idx, 1)
      }
      child.parentNode = parent
      const at = anchor ? parent.children.indexOf(anchor) : -1
      if (at >= 0) parent.children.splice(at, 0, child)
      else parent.children.push(child)
    },
    remove(child) {
      if (!child.parentNode) return
      const idx = child.parentNode.children.indexOf(child)
      if (idx >= 0) child.parentNode.children.splice(idx, 1)
      child.parentNode = null
    },
    parentNode: node => node.parentNode,
    nextSibling(node) {
      if (!node.parentNode) return null
      const list = node.parentNode.children
      return list[list.indexOf(node) + 1] ?? null
    },
    patchProp(el, key, _prev, next) {
      if (key.startsWith('on') && key.length > 2) {
        el.props[key] = next
        return
      }
      if (next == null || next === false) delete el.props[key]
      else el.props[key] = next
      if (key === 'value') el.value = next ?? ''
    },
  })
  return { createApp, createNode, textOf }
}

test('P1 regression: deployed overrides never contaminate baseline growth or skill tables', async t => {
  const editedNico = {
    ...structuredClone(nico),
    pattern: 90001,
    sid: 90001,
    stats: [[1, 5, 4000, 5000, 3000], [80, 5, 5000, 6000, 4000], [100, 5, 5500, 6500, 4500]],
  }
  const editedGrowth = fixture.growth[nico.pattern].map((row, idx) => idx === 0 ? [1, 100, 100, 100] : row)
  const editedSkill = fixture.skillLevels[nico.sid].map((row, idx) => idx === 0 ? [99, 99, 999, 9.9, null, 100] : row)
  const peerCard = fixture.cards.find(c => c.id !== nico.id && c.sid === nico.sid) ?? {
    ...structuredClone(nico),
    id: 999,
    no: 999,
  }
  const baseUrCard = fixture.cards.find(c => c.id === 69) ?? {
    ...structuredClone(nico),
    id: 69,
    no: 69,
  }

  t.mock.method(globalThis, 'fetch', async url => {
    const path = String(url)
    if (path === '/api/v1/members/catalog/1') {
      return Response.json(makeUnitDetail(firstCard))
    }
    if (path === `/api/v1/members/catalog/${nico.id}`) {
      return Response.json(makeUnitDetail(editedNico, {
        original: { card: nico, native: { unit_id: nico.id, unit_number: nico.no } },
        override: { unitId: nico.id, changes: {}, growth: { mode: 'manual', curve: 1, levels: [1, 500], edits: { 'manual.1.1': '4900' } }, skillTemplate: { sid: 29, effect: 9, trigger: 1 } },
        growth: editedGrowth,
        skill_levels: editedSkill,
      }))
    }
    if (path === `/api/v1/members/catalog/${peerCard.id}`) {
      return Response.json(makeUnitDetail(peerCard))
    }
    if (path === `/api/v1/members/catalog/${baseUrCard.id}`) {
      return Response.json(makeUnitDetail(baseUrCard))
    }
    if (path.startsWith('/api/v1/members/catalog?')) {
      const parsed = new URL(path, 'http://localhost')
      const sid = parsed.searchParams.get('sid')
      if (sid === String(nico.sid)) {
        return Response.json({ items: [peerCard], total: 1, page: 1, page_size: 24, facets: {} })
      }
      return Response.json({
        items: [firstCard, baseUrCard],
        total: 2,
        page: 1,
        page_size: 24,
        facets: { kind: { 1: 2 } },
      })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  const index = await loadIndex()
  // Direct fillTables must never copy edited tables onto baseline keys.
  const isolatedIndex = await loadIndex()
  fillTables(isolatedIndex, makeUnitDetail(editedNico, {
    original: { card: nico, native: { unit_id: nico.id, unit_number: nico.no } },
    growth: editedGrowth,
    skill_levels: editedSkill,
  }))
  assert.equal(isolatedIndex.data.growth[nico.pattern], undefined)
  assert.equal(isolatedIndex.data.skillLevels[nico.sid], undefined)
  assert.equal(statsAt(nico, isolatedIndex.data, 1), null)
  assert.equal(skillAt(nico, isolatedIndex.data, 1), null)
  assert.ok(Array.isArray(editableFields(nico, isolatedIndex.data)))
  assert.deepEqual(previewEdits(nico, isolatedIndex.data, { 'skill.1.1': 50 }).card.stats, nico.stats)

  // loadDetail loads actual baseline tables separately without contaminating them with edited tables.
  const detail = await loadDetail(index, nico.id)
  assert.deepEqual(index.data.growth[90001], editedGrowth)
  assert.deepEqual(index.data.skillLevels[90001], editedSkill)
  assert.deepEqual(index.data.growth[nico.pattern], fixture.growth[nico.pattern])
  assert.deepEqual(index.data.skillLevels[nico.sid], fixture.skillLevels[nico.sid])
  assert.deepEqual(statsAt(detail.original.card, index.data, 1), [4, 2850, 3760, 2710])
  assert.deepEqual(skillAt(detail.original.card, index.data, 1), fixture.skillLevels[nico.sid][0])
})

test('P1 regression: event songs never fabricate IDs/flags and lazily resolve legacy charts & swing/AC flags', async t => {
  const requests = []
  const tracks = [
    {
      live_track_id: 10,
      name: 'Legacy Token Track',
      name_en: 'Legacy Token Track',
      member_category: 1,
      live_time: 120,
      cover_asset: 'assets/image/live/icon_010.png',
      in_rotation: false,
      difficulties: [{ difficulty: 4, stage_level: 9, attribute_icon_id: 1, modes: ['normal'] }],
      settings: [
        {
          live_setting_id: 1041,
          difficulty: 4,
          stage_level: 10,
          attribute_icon_id: 1,
          live_icon_asset: 'assets/image/live/icon_010.png',
          s_rank_combo: 500,
          swing_flag: 1,
          ac_flag: 0,
          entries: [{ mode: 'normal', live_difficulty_id: 10410, enabled: true }],
        },
        {
          live_setting_id: 1042,
          difficulty: 4,
          stage_level: 9,
          attribute_icon_id: 1,
          live_icon_asset: 'assets/image/live/icon_010.png',
          s_rank_combo: 450,
          swing_flag: 0,
          ac_flag: 0,
          entries: [{ mode: 'normal', live_difficulty_id: 10420, enabled: true }],
        },
      ],
    },
    {
      live_track_id: 11,
      name: 'Swing Only Track',
      name_en: 'Swing Only Track',
      member_category: 1,
      live_time: 120,
      cover_asset: 'assets/image/live/icon_011.png',
      in_rotation: false,
      difficulties: [{ difficulty: 4, stage_level: 10, attribute_icon_id: 2, modes: ['normal'] }],
      settings: [
        {
          live_setting_id: 1141,
          difficulty: 4,
          stage_level: 10,
          attribute_icon_id: 2,
          live_icon_asset: 'assets/image/live/icon_011.png',
          s_rank_combo: 600,
          swing_flag: 1,
          ac_flag: 0,
          entries: [{ mode: 'normal', live_difficulty_id: 11410, enabled: true }],
        },
      ],
    },
  ]

  t.mock.method(globalThis, 'fetch', async url => {
    const path = String(url)
    requests.push(path)
    if (path.startsWith('/api/v1/songs?')) {
      return Response.json({ items: tracks, total: tracks.length, page: 1, page_size: 100 })
    }
    const match = path.match(/^\/api\/v1\/songs\/(\d+)$/)
    if (match) {
      const id = Number(match[1])
      const found = tracks.find(item => item.live_track_id === id)
      return Response.json({
        base_commit_sha: '22222222bbbb',
        track: { origin: 'official', enabled: true, archived: false, ...found },
        references: {},
      })
    }
    if (path === '/api/v1/events/' + 'b'.repeat(32)) {
      return Response.json({
        base_commit_sha: '22222222bbbb',
        target: null,
        document: {
          k: 1,
          team: 1,
          multi: false,
          noFocus: false,
          focus: [nico.id],
          additional: {},
          name: 'Legacy Chart Event',
          songs: [['0', 1042]],
          rows: [[0, '100', '0', 'u' + nico.id, '1']],
          times: ['2027-01-02T16:00', '2027-01-09T15:00', '2027-01-09T15:10', '2027-01-16T15:00'],
          revision: 1,
          art: [`events/definitions/${'b'.repeat(32)}/assets/banner.png`, `events/definitions/${'b'.repeat(32)}/assets/background.png`],
        },
      })
    }
    if (path.startsWith(`/api/v1/events/${'b'.repeat(32)}/images`)) {
      return Response.json({ images: [] })
    }
    if (path.startsWith('/api/v1/items?')) {
      return Response.json({ items: [], total: 0, page: 1, page_size: 96 })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  // loadTracks does not fabricate live_setting_id: 0 or mark summary tracks as detailed.
  const summaryTracks = await eventsApi.loadTracks()
  assert.equal(summaryTracks[0].detailed, false)
  assert.equal(summaryTracks[0].charts[0].live_setting_id, null)

  // loadTrackDetail fetches real IDs and swing/AC flags.
  const detail10 = await eventsApi.loadTrackDetail(10)
  assert.equal(detail10.detailed, true)
  assert.deepEqual(detail10.charts.map(c => [c.live_setting_id, c.swing_flag, c.s_rank_combo]), [
    [1041, 1, 500],
    [1042, 0, 450],
  ])

  const listeners = new Map()
  const makeNode = (id = '') => ({
    id,
    hidden: false,
    inert: false,
    innerHTML: '',
    textContent: '',
    classList: { toggle() {}, remove() {}, add() {} },
    setAttribute() {},
    removeAttribute() {},
    append() {},
    replaceChildren() {},
    querySelector() { return null },
    querySelectorAll() { return [] },
    getBoundingClientRect() { return { top: 0 } },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    },
  })
  const root = makeNode('npps-events')
  const createdDivs = []
  const origDoc = globalThis.document
  const origWin = globalThis.window
  const origIndexedDB = globalThis.indexedDB
  globalThis.document = {
    createElement(tag) {
      const n = makeNode(tag)
      if (tag === 'div') createdDivs.push(n)
      return n
    },
  }
  globalThis.window = { confirm: () => true }
  globalThis.location = { pathname: '/events' }
  globalThis.indexedDB = { open() { return { set onerror(fn) { fn() } } } }

  try {
    const eventId = 'b'.repeat(32)
    const snapshot = {
      base_commit_sha: '22222222bbbb',
      target: { repo: 'owner/static', branch: 'main', path: 'events/config.json' },
      document: {
        schema_version: 1,
        base_client_version: '59.4',
        templates: {},
        events: { [eventId]: { id: eventId, name: 'Legacy Chart Event', k: 0, revision: 1 } },
      },
      jpRewards: {},
      prizes: ['金币', '友情点', 'Loveca', '招募券', '贴纸'],
      write_configured: true,
    }
    const memberService = {
      peopleCount: 286,
      async ensureCards(ids) {
        return ids.map(id => ({
          id, no: 127, who: 9, zhName: '矢泽妮可', zhTitle: '炎夏', rarity: 'UR', color: 'Pure',
          team: "μ's", name: '矢澤にこ', title: '真夏', sub: 'BiBi', kind: 1,
          avatar: `/api/v1/previews/units/official/${id}/avatar_normal.png?variant=thumb`,
        }))
      },
      getCard(id) {
        return {
          id, no: 127, who: 9, zhName: '矢泽妮可', zhTitle: '炎夏', rarity: 'UR', color: 'Pure',
          team: "μ's", name: '矢澤にこ', title: '真夏', sub: 'BiBi', kind: 1,
          avatar: `/api/v1/previews/units/official/${id}/avatar_normal.png?variant=thumb`,
        }
      },
      previewUrl,
    }
    mountEditor(root, snapshot, memberService, {}, eventsApi, songsApi.previewAssetUrl, () => {})
    const click = listeners.get('click')[0]
    await click({ target: { closest: () => ({ dataset: { act: `open-event-${eventId}` } }) } })
    const summaryHtml = createdDivs[0].innerHTML
    assert.match(summaryHtml, /Legacy Token Track/)
    assert.doesNotMatch(summaryHtml, /已失效|chart:1042/)

    // Switch to Score Match step 2 and verify swing-only track 11 is rejected after lazy detail hydration.
    await click({ target: { closest: () => ({ dataset: { act: 'tab2' } }) } })
    await new Promise(resolve => setTimeout(resolve, 10))
    const step2Html = createdDivs[0].innerHTML
    assert.match(step2Html, /没有适用于 Score Match 的谱面/)
    // Token Collection mode selects non-swing Expert chart 1042 rather than swing chart 1041.
    await click({ target: { closest: () => ({ dataset: { act: 'tab0' } }) } })
    await click({ target: { closest: () => ({ dataset: { act: 'kind0' } }) } })
    await click({ target: { closest: () => ({ dataset: { act: 'switch' } }) } })
    await click({ target: { closest: () => ({ dataset: { act: 'tab2' } }) } })
    const inputChange = listeners.get('change')[0]
    await inputChange({ target: { matches: s => s === 'input[data-track]', dataset: { track: '10', pool: '' }, checked: true } })
    assert.match(createdDivs[0].innerHTML, /已选 <b>Legacy Token Track<\/b>/)
    assert.doesNotMatch(createdDivs[0].innerHTML, /曲库缺少.*EXPERT/)
  } finally {
    globalThis.document = origDoc
    globalThis.window = origWin
    globalThis.indexedDB = origIndexedDB
  }
})

test('P2 regression: MemberAvatar stops after available roles fail and falls back to initial letter', async () => {
  assert.equal(cardPreview(nico, '', 'thumb'), undefined)
  const { createApp, createNode, textOf } = makeVDomHost()

  const host = createNode('div')
  const app = createApp(defineComponent({
    setup() {
      return () => h(MemberAvatar, { card: nico, name: '矢泽妮可' })
    },
  }))
  app.mount(host)
  await nextTick()

  let img = host.querySelector('img')
  assert.ok(img)
  assert.equal(img.props.src, `/api/v1/previews/units/official/${nico.id}/avatar_normal.png?variant=thumb`)

  img.props.onError()
  await nextTick()
  img = host.querySelector('img')
  assert.ok(img)
  assert.equal(img.props.src, `/api/v1/previews/units/official/${nico.id}/avatar_rank_max.png?variant=thumb`)

  img.props.onError()
  await nextTick()
  assert.equal(host.querySelector('img'), null)
  assert.equal(textOf(host).includes('矢'), true)
  app.unmount()

  // Custom card whose main_rendered === main tries the URL once and falls back to the initial.
  const customHost = createNode('div')
  const customCard = {
    id: 1000001,
    color: 'Smile',
    kind: 1,
    previews: {
      main_rendered: '/api/v1/previews/units/custom/1000001/assets/main.png',
      main: '/api/v1/previews/units/custom/1000001/assets/main.png',
    },
  }
  const customApp = createApp(defineComponent({
    setup() {
      return () => h(MemberAvatar, { card: customCard, name: '自制卡' })
    },
  }))
  customApp.mount(customHost)
  await nextTick()
  const customImg = customHost.querySelector('img')
  assert.equal(customImg.props.src, '/api/v1/previews/units/custom/1000001/assets/main.png?variant=thumb')
  customImg.props.onError()
  await nextTick()
  assert.equal(customHost.querySelector('img'), null)
  assert.equal(textOf(customHost).includes('自'), true)
  customApp.unmount()
})

test('P2 regression: MemberWorkspace restores saved rank after the restored page response arrives', async t => {
  const card50 = fixture.cards.find(c => c.id === 50)
  const page2Cards = Array.from({ length: 24 }, (_, i) => i === 0 ? { ...nico } : { ...firstCard, id: 5000 + i, no: 5000 + i })
  let pendingPage2Resolve
  let deferNextPage2 = false

  t.mock.method(globalThis, 'fetch', async url => {
    const path = String(url)
    if (path === '/api/v1/members/catalog/1') return Response.json(makeUnitDetail(firstCard))
    if (path === `/api/v1/members/catalog/${nico.id}`) return Response.json(makeUnitDetail(nico))
    if (path === `/api/v1/members/catalog/${card50.id}`) return Response.json(makeUnitDetail(card50))
    if (path.startsWith('/api/v1/members/catalog?')) {
      const parsed = new URL(path, 'http://localhost')
      const q = parsed.searchParams.get('q')
      const page = Number(parsed.searchParams.get('page') || 1)
      if (q === 'ID:50') {
        return Response.json({ items: [card50], total: 1, page: 1, page_size: 24, facets: {} })
      }
      if (page === 2) {
        if (deferNextPage2) {
          deferNextPage2 = false
          return await new Promise(resolve => {
            pendingPage2Resolve = () => resolve(Response.json({
              items: page2Cards.map(c => ({ ...c })),
              total: 48,
              page: 2,
              page_size: 24,
              facets: { kind: { 1: 48 } },
            }))
          })
        }
        return Response.json({
          items: page2Cards.map(c => ({ ...c })),
          total: 48,
          page: 2,
          page_size: 24,
          facets: { kind: { 1: 48 } },
        })
      }
      return Response.json({
        items: fixture.cards.slice(0, 24),
        total: 48,
        page: 1,
        page_size: 24,
        facets: { kind: { 1: 48 } },
      })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  const origMatchMedia = globalThis.matchMedia
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  const { createApp, createNode, textOf } = makeVDomHost()

  try {
    const index = await loadIndex()
    const host = createNode('div')
    const app = createApp(defineComponent({
      setup() {
        return () => h(MemberWorkspace, { index, language: 'zh-CN' })
      },
    }), {}, )
    app.config.globalProperties.$route = {}
    app.component('RouterLink', { props: ['to'], setup: (_, { slots }) => () => h('a', slots.default?.()) })
    app.mount(host)
    await new Promise(resolve => setTimeout(resolve, 20))
    await nextTick()

    // Go to page 2 and select awakened view (rank = 1) on Nico (id: 132).
    const page2Btn = host.querySelector('[data-page="2"]')
    assert.ok(page2Btn)
    page2Btn.props.onClick()
    await new Promise(resolve => setTimeout(resolve, 20))
    await nextTick()
    const art1 = host.querySelector('[data-art="1"]')
    assert.ok(art1)
    art1.props.onClick()
    await nextTick()
    assert.equal(host.querySelector('[data-art="1"]').props['aria-pressed'], true)

    // Direct lookup ID:50 resets rank to 0.
    const input = host.querySelector('#query')
    input.value = 'ID:50'
    input.dispatchEvent({ type: 'input', target: input })
    await new Promise(resolve => setTimeout(resolve, 20))
    await nextTick()
    assert.equal(host.querySelector('[data-art="0"]').props['aria-pressed'], true)

    // Clear query while page 2 fetch is still pending; rank restores only after page 2 resolves.
    deferNextPage2 = true
    input.value = ''
    input.dispatchEvent({ type: 'input', target: input })
    await nextTick()
    assert.ok(pendingPage2Resolve)
    pendingPage2Resolve()
    await new Promise(resolve => setTimeout(resolve, 20))
    await nextTick()
    assert.equal(host.querySelector('[data-page="2"]').props['aria-current'], 'page')
    assert.equal(host.querySelector('[data-art="1"]').props['aria-pressed'], true)
    app.unmount()
  } finally {
    globalThis.matchMedia = origMatchMedia
  }
})

test('P1 regression: saved template rows hydrate when untouched and preserve in-flight edits', async t => {
  const savedTemplateSummary = {
    id: 'custom-saved-1',
    k: 0,
    v: 1,
    variant: 6,
    name: 'Saved Custom Rule',
    note: 'Server note',
    people: '2',
  }
  const savedTemplateFull = {
    ...savedTemplateSummary,
    rows: [[0, '25000', '0', 's1', '1']],
  }
  let resolveTemplateFetch
  let deferTemplateFetch = false

  t.mock.method(globalThis, 'fetch', async url => {
    const path = String(url)
    if (path === `/api/v1/events/templates/${savedTemplateSummary.id}`) {
      if (deferTemplateFetch) {
        deferTemplateFetch = false
        return await new Promise(resolve => {
          resolveTemplateFetch = () => resolve(Response.json({
            base_commit_sha: '22222222bbbb',
            target: null,
            document: savedTemplateFull,
          }))
        })
      }
      return Response.json({
        base_commit_sha: '22222222bbbb',
        target: null,
        document: savedTemplateFull,
      })
    }
    if (path.startsWith('/api/v1/items?')) {
      return Response.json({ items: [], total: 0, page: 1, page_size: 96 })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  const listeners = new Map()
  let currentStatus = ''
  const statusNode = {
    get textContent() { return currentStatus },
    set textContent(v) { currentStatus = v },
  }
  const makeNode = (id = '') => ({
    id,
    hidden: false,
    inert: false,
    innerHTML: '',
    textContent: '',
    classList: { toggle() {}, remove() {}, add() {} },
    setAttribute() {},
    removeAttribute() {},
    append() {},
    replaceChildren() {},
    querySelector(sel) {
      if (sel === '#ruleStatus') return statusNode
      if (sel === '#notice') return makeNode('notice')
      return null
    },
    querySelectorAll() { return [] },
    getBoundingClientRect() { return { top: 0 } },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    },
  })
  const root = makeNode('npps-events')
  const createdDivs = []
  const origDoc = globalThis.document
  const origWin = globalThis.window
  const origIndexedDB = globalThis.indexedDB
  globalThis.document = {
    createElement(tag) {
      const n = makeNode(tag)
      if (tag === 'div') createdDivs.push(n)
      return n
    },
  }
  globalThis.window = { confirm: () => true }
  globalThis.location = { pathname: '/events' }
  globalThis.indexedDB = { open() { return { set onerror(fn) { fn() } } } }

  try {
    const snapshot = {
      base_commit_sha: '22222222bbbb',
      target: { repo: 'owner/static', branch: 'main', path: 'events/config.json' },
      document: {
        schema_version: 1,
        base_client_version: '59.4',
        templates: { [savedTemplateSummary.id]: { ...savedTemplateSummary } },
        events: {},
      },
      jpRewards: {},
      prizes: ['金币', '友情点', 'Loveca', '招募券', '贴纸'],
      modules: {},
      write_configured: true,
    }
    const memberService = {
      peopleCount: 286,
      async ensureCards() { return [] },
      getCard() { return null },
      previewUrl,
    }
    mountEditor(root, snapshot, memberService, {}, eventsApi, songsApi.previewAssetUrl, () => {})
    const click = async ev => { for (const fn of listeners.get('click') ?? []) await fn(ev) }
    const input = ev => { for (const fn of listeners.get('input') ?? []) fn(ev) }

    // 1. Open saved custom template while untouched -> hydrates loaded row and stays clean.
    await click({ target: { closest: () => ({ dataset: { act: 'hub-library' } }) } })
    await click({ target: { closest: () => ({ dataset: { act: `hub-profile-${savedTemplateSummary.id}` } }) } })
    await new Promise(resolve => setTimeout(resolve, 10))
    const hydratedHtml = createdDivs[0].innerHTML
    assert.match(hydratedHtml, /累计 PT <small>1 条<\/small>/)
    assert.match(hydratedHtml, /value="25000"/)
    assert.doesNotMatch(hydratedHtml, /有未保存的修改/)

    // 2. Re-open with a fresh summary copy while editing name before fetch completes -> preserves in-flight edit.
    snapshot.document.templates[savedTemplateSummary.id] = { ...savedTemplateSummary }
    deferTemplateFetch = true
    await click({ target: { closest: () => ({ dataset: { act: 'hub-home' } }) } })
    await click({ target: { closest: () => ({ dataset: { act: 'hub-library' } }) } })
    await click({ target: { closest: () => ({ dataset: { act: `hub-profile-${savedTemplateSummary.id}` } }) } })
    assert.ok(resolveTemplateFetch)
    input({ target: { dataset: { rule: 'name' }, value: 'In-flight Name' } })
    assert.equal(currentStatus, '有未保存的修改')
    resolveTemplateFetch()
    await new Promise(resolve => setTimeout(resolve, 10))
    await click({ target: { closest: () => ({ dataset: { act: 'hub-tab-1' } }) } })
    assert.match(createdDivs[0].innerHTML, /value="In-flight Name"/)
    assert.match(createdDivs[0].innerHTML, /有未保存的修改/)
    assert.match(createdDivs[0].innerHTML, /累计 PT <small>0 条<\/small>/)
  } finally {
    globalThis.document = origDoc
    globalThis.window = origWin
    globalThis.indexedDB = origIndexedDB
  }
})

test('P1 regression: shared-skill sync discovers deployed peers from original_peer_ids and prepares edits against baselines', async t => {
  const source50 = fixture.cards.find(c => c.id === 50)
  const peer52Baseline = fixture.cards.find(c => c.id === 52)
  const originalGroup = fixture.cards.filter(c => c.sid === 1 && c.rarity === 'R' && c.kind !== 3)
  assert.equal(originalGroup.length, 9)
  const originalPeerIds = originalGroup.map(c => c.id).sort((a, b) => a - b)

  const editedPeer52 = {
    ...structuredClone(peer52Baseline),
    sid: 90001,
    stats: peer52Baseline.stats.map((row, idx) => idx === 2 ? [row[0], 4000, row[2], row[3], row[4]] : row),
  }
  const editedPeer52Skill = fixture.skillLevels[1].map((row, idx) => idx === 0 ? [20, ...row.slice(1)] : row)
  const peer52Record = { unitId: 52, changes: { 'skill.1.0': 20, 'stat.0': 4000 } }
  const overridesByUnit = { 52: peer52Record }
  const putPayloads = []
  const requests = []

  t.mock.method(globalThis, 'fetch', async (url, opts = {}) => {
    const path = String(url)
    requests.push([opts.method || 'GET', path])
    if (path === '/api/v1/members/catalog/1') return Response.json(makeUnitDetail(firstCard))
    if (path === '/api/v1/members/catalog/50') return Response.json(makeUnitDetail(source50))
    if (path === '/api/v1/members/catalog/52') {
      return Response.json(makeUnitDetail(editedPeer52, {
        original: { card: peer52Baseline, native: { unit_id: 52, unit_number: peer52Baseline.no } },
        override: peer52Record,
        skill_levels: editedPeer52Skill,
      }))
    }
    if (path.startsWith('/api/v1/members/catalog/')) {
      const id = Number(path.split('/').pop())
      const card = fixture.cards.find(c => c.id === id)
      return Response.json(makeUnitDetail(card))
    }
    if (path.startsWith('/api/v1/members/catalog?')) {
      const parsed = new URL(path, 'http://localhost')
      if (parsed.searchParams.get('sid')) {
        throw new Error('Editor must not query /members/catalog?sid= heuristically: ' + path)
      }
      return Response.json({
        items: fixture.cards.slice(0, 24),
        total: fixture.cards.length,
        page: 1,
        page_size: 24,
        facets: { kind: { 1: 100 } },
      })
    }
    if (path === '/api/v1/members/50/overrides' && opts.method === 'PUT') {
      const body = JSON.parse(opts.body)
      putPayloads.push(body)
      return Response.json({
        base_commit_sha: '22222222bbbb',
        target: { repo: 'owner/static', branch: 'main', path: 'units/overrides/50/override.json' },
        document: {
          schema_version: 1,
          base_client_version: '59.4',
          overrides: { 50: body.document },
        },
      })
    }
    const overrideMatch = path.match(/^\/api\/v1\/members\/(\d+)\/overrides$/)
    if (overrideMatch) {
      const id = Number(overrideMatch[1])
      return Response.json({
        base_commit_sha: '11111111aaaa',
        target: { repo: 'owner/static', branch: 'main', path: `units/overrides/${id}/override.json` },
        document: overridesByUnit[id] ?? {},
        original: { card: fixture.cards.find(c => c.id === id), native: { unit_id: id } },
        original_peer_ids: originalPeerIds,
      })
    }
    if (path === '/api/v1/assets/sync-status') {
      return Response.json({
        catalog_configured: true,
        github_configured: true,
        github_repo: 'owner/static',
        github_branch: 'main',
        active_revision: '11111111aaaa',
        active_built_at: null,
        active_track_count: 0,
        github_head_sha: '11111111aaaa',
        github_head_message: null,
        in_sync: true,
        pending_deployment: false,
        modules: { units: { active_revision: '11111111aaaa', github_head_sha: '11111111aaaa', in_sync: true, pending_deployment: false } },
        latest_workflow: null,
        error: null,
      })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  const index = await loadIndex()
  const detail50 = await loadDetail(index, 50)
  const baseline50 = detail50.original.card
  const snapshot50 = await readOverrideSnapshot(50)
  assert.deepEqual(snapshot50.original_peer_ids, originalPeerIds)
  const peers = await loadPeerDetails(index, snapshot50.original_peer_ids)
  assert.deepEqual(peers.map(c => c.id).sort((a, b) => a - b), originalPeerIds)

  const scope = skillScope(baseline50, index.data, snapshot50.original_peer_ids)
  assert.equal(scope.cards.length, 9)
  assert.deepEqual(scope.cards.map(c => c.id).sort((a, b) => a - b), originalPeerIds)
  assert.equal(scope.cards.find(c => c.id === 52).sid, 1)

  // Preparing edits via prepareSkillSync & createLibrary preserves peer 52's baseline stat.0 override.
  const storeMap = new Map([[draftKey(52), JSON.stringify(peer52Record)]])
  const store = {
    getItem: k => storeMap.get(k) ?? null,
    setItem: (k, v) => storeMap.set(k, v),
    removeItem: k => storeMap.delete(k),
  }
  const syncPlan = prepareSkillSync(store, baseline50, index.data, {}, { 'skill.1.1': 65 }, undefined, snapshot50.original_peer_ids)
  assert.equal(syncPlan.cards.length, 9)
  syncPlan.apply()
  assert.deepEqual(JSON.parse(storeMap.get(draftKey(52))).changes, { 'skill.1.0': 20, 'skill.1.1': 65, 'stat.0': 4000 })

  const libPlan = createLibrary(index.data).prepare(store, baseline50, store.getItem(draftKey(50)), 1, { 'skill.1.1': 70 }, undefined, true, snapshot50.original_peer_ids)
  assert.equal(libPlan.cards.length, 9)
  libPlan.apply()
  assert.deepEqual(JSON.parse(storeMap.get(draftKey(52))).changes, { 'skill.1.0': 20, 'skill.1.1': 70, 'stat.0': 4000 })

  // Full MemberEditorView route hydration fetches unit 50 override once and submits all 9 original unit IDs.
  const origStorage = globalThis.localStorage
  const origWin = globalThis.window
  const localMap = new Map()
  globalThis.localStorage = {
    getItem: k => localMap.get(k) ?? null,
    setItem: (k, v) => localMap.set(k, v),
    removeItem: k => localMap.delete(k),
  }
  globalThis.window = { addEventListener() {}, removeEventListener() {}, scrollTo() {}, confirm: () => true }
  const { createApp, createNode } = makeVDomHost()
  try {
    const viewIndex = await loadIndex()
    requests.length = 0
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/members/:unitId(\\d+)/edit', name: 'member-edit', component: MemberEditorView }],
    })
    await router.push('/members/50/edit')
    await router.isReady()

    const host = createNode('div')
    const app = createApp(defineComponent({
      setup() {
        return () => h(RouterView, null, {
          default: ({ Component }) => Component ? h(Component, { index: viewIndex, language: 'zh-CN' }) : null,
        })
      },
    }))
    app.use(router)
    app.mount(host)
    await new Promise(resolve => setTimeout(resolve, 25))
    await nextTick()

    // Exact initial hydration pattern: 1x catalog/50, 1x 50/overrides, 1x catalog/{peer} for each peer != 50, 1x sync-status.
    const initialGets = requests.filter(([m]) => m === 'GET').map(([, p]) => p)
    assert.equal(initialGets.filter(p => p === '/api/v1/members/50/overrides').length, 1)
    assert.equal(initialGets.filter(p => p === '/api/v1/members/catalog/50').length, 1)
    assert.ok(!initialGets.some(p => p === '/api/v1/members/overrides' || p.includes('/api/v1/members/catalog?')))

    const skillTab = host.querySelector('[data-group="skill"]')
    skillTab.props.onClick()
    await nextTick()

    const syncRadio = host.querySelector('#syncSkills')
    assert.ok(syncRadio)
    assert.ok(!syncRadio.props.disabled)
    if (syncRadio.props['onUpdate:modelValue']) syncRadio.props['onUpdate:modelValue'](true)
    else syncRadio.props.onChange({ target: { checked: true, value: true } })
    await nextTick()

    const chanceInput = host.querySelector('[id="skill.1.1"]')
    assert.ok(chanceInput)
    chanceInput.value = '65'
    chanceInput.props.onInput({ target: chanceInput })
    await nextTick()

    const saveOverridesBtn = host.querySelector('#saveOverrides')
    assert.ok(!saveOverridesBtn.props.disabled)
    await saveOverridesBtn.props.onClick()
    await new Promise(resolve => setTimeout(resolve, 25))
    await nextTick()

    const confirmBtn = host.querySelector('#confirmOverride')
    assert.ok(confirmBtn)
    await confirmBtn.props.onClick()
    await new Promise(resolve => setTimeout(resolve, 25))

    assert.equal(putPayloads.length, 1)
    assert.deepEqual(
      putPayloads[0].sync_unit_ids.slice().sort((a, b) => a - b),
      originalPeerIds,
    )
    assert.deepEqual(putPayloads[0].document.changes, { 'skill.1.1': 65 })
    app.unmount()
  } finally {
    globalThis.localStorage = origStorage
    globalThis.window = origWin
  }
})

test('P1 regression: shared-skill sync keeps all original peers during pending HEAD resets', async t => {
  const source50 = fixture.cards.find(c => c.id === 50)
  const peer52Baseline = fixture.cards.find(c => c.id === 52)
  const originalGroup = fixture.cards.filter(c => c.sid === 1 && c.rarity === 'R' && c.kind !== 3)
  assert.equal(originalGroup.length, 9)
  const originalPeerIds = originalGroup.map(c => c.id).sort((a, b) => a - b)

  const editedPeer52 = {
    ...structuredClone(peer52Baseline),
    sid: 90001,
    stats: peer52Baseline.stats.map((row, idx) => idx === 2 ? [row[0], 4000, row[2], row[3], row[4]] : row),
  }
  const editedPeer52Skill = fixture.skillLevels[1].map((row, idx) => idx === 0 ? [20, ...row.slice(1)] : row)
  const putPayloads = []
  const requests = []

  t.mock.method(globalThis, 'fetch', async (url, opts = {}) => {
    const path = String(url)
    requests.push([opts.method || 'GET', path])
    if (path === '/api/v1/members/catalog/1') return Response.json(makeUnitDetail(firstCard))
    if (path === '/api/v1/members/catalog/50') return Response.json(makeUnitDetail(source50))
    if (path === '/api/v1/members/catalog/52') {
      return Response.json(makeUnitDetail(editedPeer52, {
        original: { card: peer52Baseline, native: { unit_id: 52, unit_number: peer52Baseline.no } },
        override: { unitId: 52, changes: { 'skill.1.0': 20, 'stat.0': 4000 } },
        skill_levels: editedPeer52Skill,
      }))
    }
    if (path.startsWith('/api/v1/members/catalog/')) {
      const id = Number(path.split('/').pop())
      const card = fixture.cards.find(c => c.id === id)
      return Response.json(makeUnitDetail(card))
    }
    if (path.startsWith('/api/v1/members/catalog?')) {
      const parsed = new URL(path, 'http://localhost')
      const sid = parsed.searchParams.get('sid')
      if (sid === '1') {
        // Only ensureBaselineTables (when opening unit 52 directly) may resolve unedited sid=1.
        const effectiveMatches = originalGroup.filter(c => c.id !== 52)
        return Response.json({ items: effectiveMatches, total: effectiveMatches.length, page: 1, page_size: 96, facets: {} })
      }
      return Response.json({
        items: fixture.cards.slice(0, 24),
        total: fixture.cards.length,
        page: 1,
        page_size: 24,
        facets: { kind: { 1: 100 } },
      })
    }
    const putMatch = path.match(/^\/api\/v1\/members\/(50|52)\/overrides$/)
    if (putMatch && opts.method === 'PUT') {
      const id = Number(putMatch[1])
      const body = JSON.parse(opts.body)
      putPayloads.push({ id, body })
      return Response.json({
        base_commit_sha: '22222222bbbb',
        target: { repo: 'owner/static', branch: 'main', path: `units/overrides/${id}/override.json` },
        document: {
          schema_version: 1,
          base_client_version: '59.4',
          overrides: { [id]: body.document },
        },
      })
    }
    const overrideMatch = path.match(/^\/api\/v1\/members\/(\d+)\/overrides$/)
    if (overrideMatch) {
      const id = Number(overrideMatch[1])
      return Response.json({
        base_commit_sha: '11111111aaaa',
        target: { repo: 'owner/static', branch: 'main', path: `units/overrides/${id}/override.json` },
        document: {},
        original: { card: fixture.cards.find(c => c.id === id), native: { unit_id: id } },
        original_peer_ids: originalPeerIds,
      })
    }
    if (path === '/api/v1/assets/sync-status') {
      return Response.json({
        catalog_configured: true,
        github_configured: true,
        github_repo: 'owner/static',
        github_branch: 'main',
        active_revision: '11111111aaaa',
        active_built_at: null,
        active_track_count: 0,
        github_head_sha: '11111111aaaa',
        github_head_message: null,
        in_sync: true,
        pending_deployment: false,
        modules: { units: { active_revision: '11111111aaaa', github_head_sha: '11111111aaaa', in_sync: true, pending_deployment: false } },
        latest_workflow: null,
        error: null,
      })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  const origStorage = globalThis.localStorage
  const origWin = globalThis.window
  const localMap = new Map()
  globalThis.localStorage = {
    getItem: k => localMap.get(k) ?? null,
    setItem: (k, v) => localMap.set(k, v),
    removeItem: k => localMap.delete(k),
  }
  globalThis.window = { addEventListener() {}, removeEventListener() {}, scrollTo() {}, confirm: () => true }
  const { createApp, createNode } = makeVDomHost()
  try {
    // 1. Open peer 50 while unit 52 has deployed override + pending HEAD reset.
    const index50 = await loadIndex()
    requests.length = 0
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/members/:unitId(\\d+)/edit', name: 'member-edit', component: MemberEditorView }],
    })
    await router.push('/members/50/edit')
    await router.isReady()

    const host = createNode('div')
    const app = createApp(defineComponent({
      setup() {
        return () => h(RouterView, null, {
          default: ({ Component }) => Component ? h(Component, { index: index50, language: 'zh-CN' }) : null,
        })
      },
    }))
    app.use(router)
    app.mount(host)
    await new Promise(resolve => setTimeout(resolve, 25))
    await nextTick()

    assert.equal(index50.data.baselines.get(52).sid, 1)
    assert.ok(!requests.some(([, p]) => p === '/api/v1/members/overrides' || p.includes('sid=1')))

    host.querySelector('[data-group="skill"]').props.onClick()
    await nextTick()

    const syncRadio = host.querySelector('#syncSkills')
    assert.ok(!syncRadio.props.disabled)
    if (syncRadio.props['onUpdate:modelValue']) syncRadio.props['onUpdate:modelValue'](true)
    else syncRadio.props.onChange({ target: { checked: true, value: true } })
    await nextTick()

    const chanceInput = host.querySelector('[id="skill.1.1"]')
    chanceInput.value = '65'
    chanceInput.props.onInput({ target: chanceInput })
    await nextTick()

    await host.querySelector('#saveOverrides').props.onClick()
    await new Promise(resolve => setTimeout(resolve, 25))
    await nextTick()

    await host.querySelector('#confirmOverride').props.onClick()
    await new Promise(resolve => setTimeout(resolve, 25))
    app.unmount()

    assert.equal(putPayloads.length, 1)
    assert.equal(putPayloads[0].id, 50)
    assert.deepEqual(putPayloads[0].body.sync_unit_ids.slice().sort((a, b) => a - b), originalPeerIds)

    // 2. Open unit 52 directly (deployed sid=90001, HEAD reset, baseline sid=1).
    const index52 = await loadIndex()
    requests.length = 0
    const router52 = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/members/:unitId(\\d+)/edit', name: 'member-edit', component: MemberEditorView }],
    })
    await router52.push('/members/52/edit')
    await router52.isReady()

    const host52 = createNode('div')
    const app52 = createApp(defineComponent({
      setup() {
        return () => h(RouterView, null, {
          default: ({ Component }) => Component ? h(Component, { index: index52, language: 'zh-CN' }) : null,
        })
      },
    }))
    app52.use(router52)
    app52.mount(host52)
    await new Promise(resolve => setTimeout(resolve, 25))
    await nextTick()

    assert.equal(requests.filter(([, p]) => p === '/api/v1/members/52/overrides').length, 1)
    assert.ok(!requests.some(([, p]) => p === '/api/v1/members/overrides'))
    assert.equal(index52.data.baselines.get(52).sid, 1)
    assert.ok(index52.data.skillLevels[1].length > 0)

    host52.querySelector('[data-group="skill"]').props.onClick()
    await nextTick()

    const syncRadio52 = host52.querySelector('#syncSkills')
    assert.ok(syncRadio52 && !syncRadio52.props.disabled)
    if (syncRadio52.props['onUpdate:modelValue']) syncRadio52.props['onUpdate:modelValue'](true)
    else syncRadio52.props.onChange({ target: { checked: true, value: true } })
    await nextTick()

    const chanceInput52 = host52.querySelector('[id="skill.1.1"]')
    chanceInput52.value = '66'
    chanceInput52.props.onInput({ target: chanceInput52 })
    await nextTick()

    await host52.querySelector('#saveOverrides').props.onClick()
    await new Promise(resolve => setTimeout(resolve, 25))
    await nextTick()

    await host52.querySelector('#confirmOverride').props.onClick()
    await new Promise(resolve => setTimeout(resolve, 25))
    app52.unmount()

    assert.equal(putPayloads.length, 2)
    assert.equal(putPayloads[1].id, 52)
    assert.deepEqual(putPayloads[1].body.sync_unit_ids.slice().sort((a, b) => a - b), originalPeerIds)
  } finally {
    globalThis.localStorage = origStorage
    globalThis.window = origWin
  }
})

test('Stage 6 regression: original_peer_ids=[] ignores cached catalog peers and updates dynamically on HEAD refresh', async t => {
  const source50 = fixture.cards.find(c => c.id === 50)
  const peer52 = fixture.cards.find(c => c.id === 52)
  let headSha = 'base1111aaaa'
  let currentPeerIds = []
  const putPayloads = []

  t.mock.method(globalThis, 'fetch', async (url, opts = {}) => {
    const path = String(url)
    if (path === '/api/v1/members/catalog/1') return Response.json(makeUnitDetail(firstCard))
    if (path === '/api/v1/members/catalog/50') return Response.json(makeUnitDetail(source50))
    if (path === '/api/v1/members/catalog/52') return Response.json(makeUnitDetail(peer52))
    if (path.startsWith('/api/v1/members/catalog?')) {
      return Response.json({
        items: [source50, peer52],
        total: 2,
        page: 1,
        page_size: 24,
        facets: { kind: { 1: 2 } },
      })
    }
    if (path === '/api/v1/members/50/overrides' && opts.method === 'PUT') {
      const body = JSON.parse(opts.body)
      putPayloads.push(body)
      return Response.json({
        base_commit_sha: 'next2222bbbb',
        target: { repo: 'owner/static', branch: 'main', path: 'units/overrides/50/override.json' },
        document: { schema_version: 1, base_client_version: '59.4', overrides: { 50: body.document } },
      })
    }
    if (path === '/api/v1/members/50/overrides') {
      return Response.json({
        base_commit_sha: headSha,
        target: { repo: 'owner/static', branch: 'main', path: 'units/overrides/50/override.json' },
        document: {},
        original: { card: source50, native: { unit_id: 50 } },
        original_peer_ids: currentPeerIds,
      })
    }
    if (path === '/api/v1/assets/sync-status') {
      return Response.json({
        catalog_configured: true,
        github_configured: true,
        github_repo: 'owner/static',
        github_branch: 'main',
        active_revision: headSha,
        active_built_at: null,
        active_track_count: 0,
        github_head_sha: headSha,
        github_head_message: null,
        in_sync: true,
        pending_deployment: false,
        modules: { units: { active_revision: headSha, github_head_sha: headSha, in_sync: true, pending_deployment: false } },
        latest_workflow: null,
        error: null,
      })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  const origStorage = globalThis.localStorage
  const origWin = globalThis.window
  const localMap = new Map()
  globalThis.localStorage = {
    getItem: k => localMap.get(k) ?? null,
    setItem: (k, v) => localMap.set(k, v),
    removeItem: k => localMap.delete(k),
  }
  globalThis.window = { addEventListener() {}, removeEventListener() {}, scrollTo() {}, confirm: () => true }
  const { createApp, createNode } = makeVDomHost()
  try {
    // 1. Even when index.data.cards already holds matching peer 52, original_peer_ids=[] disables sync.
    const index = await loadIndex()
    assert.ok(index.data.cards.some(c => c.id === 52))
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/members/:unitId(\\d+)/edit', name: 'member-edit', component: MemberEditorView }],
    })
    await router.push('/members/50/edit')
    await router.isReady()

    const host = createNode('div')
    const app = createApp(defineComponent({
      setup() {
        return () => h(RouterView, null, {
          default: ({ Component }) => Component ? h(Component, { index, language: 'zh-CN' }) : null,
        })
      },
    }))
    app.use(router)
    app.mount(host)
    await new Promise(resolve => setTimeout(resolve, 25))
    await nextTick()

    host.querySelector('[data-group="skill"]').props.onClick()
    await nextTick()
    assert.equal(host.querySelector('#syncSkills'), null)

    // 2. Refreshing after HEAD moves to a [50, 52] group loads peer 52 and enables sync; moving back to [] clears sync.
    headSha = 'mid3333cccc'
    currentPeerIds = [50, 52]
    await host.querySelector('#refreshOverrides').props.onClick()
    await new Promise(resolve => setTimeout(resolve, 25))
    await nextTick()

    const syncRadio = host.querySelector('#syncSkills')
    assert.ok(syncRadio && !syncRadio.props.disabled)
    if (syncRadio.props['onUpdate:modelValue']) syncRadio.props['onUpdate:modelValue'](true)
    else syncRadio.props.onChange({ target: { checked: true, value: true } })
    await nextTick()

    headSha = 'final4444dddd'
    currentPeerIds = []
    await host.querySelector('#refreshOverrides').props.onClick()
    await new Promise(resolve => setTimeout(resolve, 25))
    await nextTick()
    assert.equal(host.querySelector('#syncSkills'), null)

    const chanceInput = host.querySelector('[id="skill.1.1"]')
    chanceInput.value = '67'
    chanceInput.props.onInput({ target: chanceInput })
    await nextTick()

    await host.querySelector('#saveOverrides').props.onClick()
    await new Promise(resolve => setTimeout(resolve, 25))
    await nextTick()
    await host.querySelector('#confirmOverride').props.onClick()
    await new Promise(resolve => setTimeout(resolve, 25))

    assert.equal(putPayloads.length, 1)
    assert.equal(putPayloads[0].base_commit_sha, 'final4444dddd')
    assert.deepEqual(putPayloads[0].sync_unit_ids, [])
    app.unmount()
  } finally {
    globalThis.localStorage = origStorage
    globalThis.window = origWin
  }
})

test('Stage 6 regression: read-only snapshots sync local drafts for original_peer_ids while 502/3989 fail closed', async t => {
  const source50 = fixture.cards.find(c => c.id === 50)
  const peer52 = fixture.cards.find(c => c.id === 52)
  let overrideStatus = 200
  const requests = []

  t.mock.method(globalThis, 'fetch', async url => {
    const path = String(url)
    requests.push(path)
    if (path === '/api/v1/members/catalog/1') return Response.json(makeUnitDetail(firstCard))
    if (path === '/api/v1/members/catalog/50') return Response.json(makeUnitDetail(source50))
    if (path === '/api/v1/members/catalog/52') return Response.json(makeUnitDetail(peer52))
    if (path.startsWith('/api/v1/members/catalog?')) {
      return Response.json({ items: [firstCard], total: 1, page: 1, page_size: 24, facets: { kind: { 1: 1 } } })
    }
    if (path === '/api/v1/members/50/overrides') {
      if (overrideStatus !== 200) {
        return new Response(JSON.stringify({ detail: 'Invalid original skill in member editor rules' }), { status: overrideStatus })
      }
      return Response.json({
        base_commit_sha: null,
        target: null,
        document: {},
        original: { card: source50, native: { unit_id: 50 } },
        original_peer_ids: [50, 52],
      })
    }
    if (path === '/api/v1/assets/sync-status') {
      return Response.json({
        catalog_configured: true,
        github_configured: false,
        github_repo: null,
        github_branch: null,
        active_revision: null,
        active_built_at: null,
        active_track_count: 0,
        github_head_sha: null,
        github_head_message: null,
        in_sync: true,
        pending_deployment: false,
        modules: {},
        latest_workflow: null,
        error: null,
      })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  const origStorage = globalThis.localStorage
  const origWin = globalThis.window
  const localMap = new Map()
  globalThis.localStorage = {
    getItem: k => localMap.get(k) ?? null,
    setItem: (k, v) => localMap.set(k, v),
    removeItem: k => localMap.delete(k),
  }
  globalThis.window = { addEventListener() {}, removeEventListener() {}, scrollTo() {}, confirm: () => true }
  const { createApp, createNode, textOf } = makeVDomHost()
  try {
    // 1. Read-only mode: editor opens, shows read-only notice, disables #saveOverrides, and syncs local drafts for [50, 52].
    const index = await loadIndex()
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/members/:unitId(\\d+)/edit', name: 'member-edit', component: MemberEditorView }],
    })
    await router.push('/members/50/edit')
    await router.isReady()

    const host = createNode('div')
    const app = createApp(defineComponent({
      setup() {
        return () => h(RouterView, null, {
          default: ({ Component }) => Component ? h(Component, { index, language: 'zh-CN' }) : null,
        })
      },
    }))
    app.use(router)
    app.mount(host)
    await new Promise(resolve => setTimeout(resolve, 25))
    await nextTick()

    assert.ok(textOf(host).includes('服务端未配置静态仓库'))
    assert.equal(host.querySelector('#saveOverrides').props.disabled, true)

    host.querySelector('[data-group="skill"]').props.onClick()
    await nextTick()
    const syncRadio = host.querySelector('#syncSkills')
    assert.ok(syncRadio && !syncRadio.props.disabled)
    if (syncRadio.props['onUpdate:modelValue']) syncRadio.props['onUpdate:modelValue'](true)
    else syncRadio.props.onChange({ target: { checked: true, value: true } })
    await nextTick()

    const chanceInput = host.querySelector('[id="skill.1.1"]')
    chanceInput.value = '68'
    chanceInput.props.onInput({ target: chanceInput })
    await nextTick()

    host.querySelector('#saveDraft').props.onClick()
    await nextTick()
    host.querySelector('#confirmSync').props.onClick()
    await nextTick()
    assert.equal(JSON.parse(localMap.get(draftKey(50))).changes['skill.1.1'], 68)
    assert.equal(JSON.parse(localMap.get(draftKey(52))).changes['skill.1.1'], 68)
    app.unmount()

    // 2. 502 from GET /overrides fails closed in MemberEditorView without mounting MemberEditor.
    overrideStatus = 502
    const errRouter = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/members/:unitId(\\d+)/edit', name: 'member-edit', component: MemberEditorView }],
    })
    await errRouter.push('/members/50/edit')
    await errRouter.isReady()
    const errHost = createNode('div')
    const errApp = createApp(defineComponent({
      setup() {
        return () => h(RouterView, null, {
          default: ({ Component }) => Component ? h(Component, { index, language: 'zh-CN' }) : null,
        })
      },
    }))
    errApp.use(errRouter)
    errApp.mount(errHost)
    await new Promise(resolve => setTimeout(resolve, 25))
    await nextTick()
    assert.equal(errHost.querySelector('#saveOverrides'), null)
    assert.ok(textOf(errHost).includes('卡片详情未能加载'))
    errApp.unmount()

    // 3. Native placeholder 3989 stays blocked with zero detail or override requests.
    requests.length = 0
    const blockedRouter = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/members/:unitId(\\d+)/edit', name: 'member-edit', component: MemberEditorView }],
    })
    await blockedRouter.push('/members/3989/edit')
    await blockedRouter.isReady()
    const blockedHost = createNode('div')
    const blockedApp = createApp(defineComponent({
      setup() {
        return () => h(RouterView, null, {
          default: ({ Component }) => Component ? h(Component, { index, language: 'zh-CN' }) : null,
        })
      },
    }))
    blockedApp.use(blockedRouter)
    blockedApp.mount(blockedHost)
    await new Promise(resolve => setTimeout(resolve, 15))
    await nextTick()
    assert.deepEqual(requests, [])
    assert.ok(textOf(blockedHost).includes('3989'))
    blockedApp.unmount()
  } finally {
    globalThis.localStorage = origStorage
    globalThis.window = origWin
  }
})

test('P1 regression: custom card in catalog routes to custom-edit, opens CustomMemberEditor, and saves', async t => {
  const baseUr = fixture.cards.find(c => c.id === 72)
  assert.ok(baseUr)
  const customId = 1000001
  const customCardSummary = {
    ...structuredClone(baseUr),
    id: customId,
    no: customId,
    who: 0,
    name: '原创星',
    title: '初版称号',
    en: null,
    rank: 1,
    art: [customId, customId],
    tag: [],
    album: [],
    team: '',
    sub: '',
    subSource: '无适用小队',
    subReason: '',
    subTeam: '',
    year: '',
    previews: {
      main: `/api/v1/previews/units/custom/${customId}/assets/main.png`,
      main_rendered: `/api/v1/previews/units/custom/${customId}/assets/main.png`,
      awakened: `/api/v1/previews/units/custom/${customId}/assets/main.png`,
      awakened_rendered: `/api/v1/previews/units/custom/${customId}/assets/main.png`,
      pairs: [],
    },
    paired: false,
  }
  const savedCustomMember = {
    name: '原创星',
    title: '初版称号',
    kind: 1,
    rarity: 'UR',
    color: 'Smile',
    awakenedOnly: false,
    art: { main: 'a'.repeat(64) },
    frames: { main: { mode: 'fixed' } },
    baseId: baseUr.id,
    growth: { mode: 'original', curve: 1, levels: [...new Set([...baseUr.stats.map(row => row[0]), 500])], edits: {} },
    sid: baseUr.sid,
    skillName: '',
    lead: baseUr.lead,
    bonusTag: baseUr.extra[0]?.[0] ?? 0,
    bonusColor: baseUr.extra[0]?.[1] ?? 1,
    changes: { rate: baseUr.rate, ...(baseUr.extra[0] ? { 'extra.0': baseUr.extra[0][2] } : {}) },
  }
  const putCustomPayloads = []

  t.mock.method(globalThis, 'fetch', async (url, opts = {}) => {
    const path = String(url)
    if (path === '/api/v1/members/catalog/1') return Response.json(makeUnitDetail(firstCard))
    if (path === `/api/v1/members/catalog/${baseUr.id}`) return Response.json(makeUnitDetail(baseUr))
    if (path === `/api/v1/members/catalog/${customId}`) {
      return Response.json(makeUnitDetail(customCardSummary, {
        original: null,
        override: savedCustomMember,
        previews: customCardSummary.previews,
      }))
    }
    if (path.startsWith('/api/v1/members/catalog?')) {
      return Response.json({
        items: [customCardSummary],
        total: 1,
        page: 1,
        page_size: 24,
        facets: { kind: { 1: 1 } },
      })
    }
    if (path === `/api/v1/members/custom/${customId}` && (!opts.method || opts.method === 'GET')) {
      return Response.json({
        base_commit_sha: '11111111aaaa',
        target: { repo: 'owner/static', branch: 'main', path: `units/custom/${customId}/unit.json` },
        document: savedCustomMember,
      })
    }
    if (path === `/api/v1/members/custom/${customId}` && opts.method === 'PUT') {
      const body = JSON.parse(opts.body)
      putCustomPayloads.push(body)
      return Response.json({
        id: customId,
        base_commit_sha: '22222222bbbb',
        target: { repo: 'owner/static', branch: 'main', path: `units/custom/${customId}/unit.json` },
        document: {
          schema_version: 1,
          base_client_version: '59.4',
          members: { [customId]: body.document },
        },
      })
    }
    if (path.startsWith(`/api/v1/members/${customId}/overrides`)) {
      throw new Error('Custom card must not open official override editor: ' + path)
    }
    if (path === '/api/v1/assets/sync-status') {
      return Response.json({
        catalog_configured: true,
        github_configured: true,
        github_repo: 'owner/static',
        github_branch: 'main',
        active_revision: '11111111aaaa',
        active_built_at: null,
        active_track_count: 0,
        github_head_sha: '11111111aaaa',
        github_head_message: null,
        in_sync: true,
        pending_deployment: false,
        modules: { units: { active_revision: '11111111aaaa', github_head_sha: '11111111aaaa', in_sync: true, pending_deployment: false } },
        latest_workflow: null,
        error: null,
      })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  const origStorage = globalThis.localStorage
  const origWin = globalThis.window
  const origDoc = globalThis.document
  const origMatchMedia = globalThis.matchMedia
  const origIndexedDB = globalThis.indexedDB
  const localMap = new Map()
  globalThis.localStorage = {
    getItem: k => localMap.get(k) ?? null,
    setItem: (k, v) => localMap.set(k, v),
    removeItem: k => localMap.delete(k),
  }
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  globalThis.window = { addEventListener() {}, removeEventListener() {}, scrollTo() {}, confirm: () => true }
  globalThis.document = { querySelector: () => null, addEventListener() {}, removeEventListener() {} }
  globalThis.indexedDB = { open() { return { set onerror(fn) { fn() } } } }

  const { createApp, createNode, textOf } = makeVDomHost()
  try {
    const index = await loadIndex()
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/members', name: 'members', component: MemberWorkspace },
        { path: '/members/custom/new', name: 'custom-new', component: MemberEditorView },
        { path: '/members/custom/:customId(\\d+)/edit', name: 'custom-edit', component: MemberEditorView },
        { path: '/members/:unitId(\\d+)/edit', name: 'member-edit', component: MemberEditorView },
      ],
    })
    await router.push('/members')
    await router.isReady()

    const host = createNode('div')
    const app = createApp(defineComponent({
      setup() {
        return () => h(RouterView, null, {
          default: ({ Component, route }) => Component
            ? h(Component, { key: route.path, index, language: 'zh-CN' })
            : null,
        })
      },
    }))
    app.use(router)
    app.mount(host)
    await new Promise(resolve => setTimeout(resolve, 20))
    await nextTick()

    assert.ok(textOf(host).includes('原创星'))
    const editLink = host.querySelector('#editMember')
    assert.ok(editLink)
    assert.equal(editLink.props.href, `/members/custom/${customId}/edit`)

    await editLink.props.onClick({ button: 0, preventDefault() {} })
    await new Promise(resolve => setTimeout(resolve, 30))
    await nextTick()

    assert.equal(router.currentRoute.value.name, 'custom-edit')
    assert.equal(router.currentRoute.value.params.customId, String(customId))
    assert.equal(host.querySelector('#saveOverrides'), null)

    const titleInput = host.querySelector('#memberTitle')
    assert.ok(titleInput)
    titleInput.value = '更新称号'
    titleInput.dispatchEvent({ type: 'input', target: titleInput })
    await nextTick()

    const submitBtn = host.querySelector('#submitMember')
    assert.ok(submitBtn && !submitBtn.props.disabled)
    submitBtn.props.onClick()
    await nextTick()

    const confirmBtn = host.querySelector('#confirmMember')
    assert.ok(confirmBtn)
    await confirmBtn.props.onClick()
    await new Promise(resolve => setTimeout(resolve, 30))

    assert.equal(putCustomPayloads.length, 1)
    assert.equal(putCustomPayloads[0].base_commit_sha, '11111111aaaa')
    assert.equal(putCustomPayloads[0].document.title, '更新称号')
    assert.equal(putCustomPayloads[0].document.name, '原创星')
    app.unmount()
  } finally {
    globalThis.localStorage = origStorage
    globalThis.window = origWin
    globalThis.document = origDoc
    globalThis.matchMedia = origMatchMedia
    globalThis.indexedDB = origIndexedDB
  }
})

test('P1 regression: unknown people facets (who=0 custom cards) initialize catalog and picker cleanly', async t => {
  const customCard = {
    ...structuredClone(firstCard),
    id: 1000001,
    no: 1000001,
    who: 0,
    name: '原创星',
    title: '自定义',
    team: '',
    sub: '',
    subSource: '无适用小队',
    year: '',
    tag: [],
    album: [],
    previews: {
      main: '/api/v1/previews/units/custom/1000001/assets/main.png',
      main_rendered: '/api/v1/previews/units/custom/1000001/assets/main.png',
      pairs: [],
    },
    paired: false,
  }
  const facetsWithCustom = {
    kind: { 1: 2 },
    who: { 0: 1, 11: 1, 999: 1 },
    team: { '': 1, '其他': 1 },
  }
  const requests = []

  t.mock.method(globalThis, 'fetch', async url => {
    const path = String(url)
    requests.push(path)
    if (path === '/api/v1/members/catalog/1') return Response.json(makeUnitDetail(firstCard))
    if (path === '/api/v1/members/catalog/1000001') {
      return Response.json(makeUnitDetail(customCard, { original: null, previews: customCard.previews }))
    }
    if (path.startsWith('/api/v1/members/catalog?')) {
      const parsed = new URL(path, 'http://localhost')
      const who = parsed.searchParams.get('who')
      const items = who === '0' ? [customCard] : [firstCard, customCard]
      return Response.json({
        items,
        total: items.length,
        page: 1,
        page_size: 24,
        facets: facetsWithCustom,
      })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  const origMatchMedia = globalThis.matchMedia
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  const { createApp, createNode, textOf } = makeVDomHost()
  try {
    const index = await loadIndex()
    assert.equal(index.options.who.find(o => o.id === '0')?.count, 1)
    assert.equal(index.options.who.find(o => o.id === '999')?.count, 1)
    assert.equal(index.texts[0].option('who', '0'), '自定义社员 · 其他 · 0')
    assert.equal(index.texts[2].option('who', '0'), 'Custom member · Other · 0')
    assert.equal(index.texts[0].option('team', ''), '无')
    assert.equal(index.roles.get('0')?.group, '其他')

    const host = createNode('div')
    const app = createApp(defineComponent({
      setup() {
        return () => h(MemberWorkspace, { index, language: 'zh-CN' })
      },
    }))
    app.component('RouterLink', { props: ['to'], setup: (_, { slots }) => () => h('a', slots.default?.()) })
    app.mount(host)
    await new Promise(resolve => setTimeout(resolve, 20))
    await nextTick()

    // Open who picker, expand 其他, select custom member (who=0), and apply.
    host.querySelector('[data-pick="who"]').props.onClick()
    await nextTick()
    const pickerDialog = host.querySelector('[aria-labelledby="picker-title"]')
    assert.ok(pickerDialog)
    const otherExpand = pickerDialog.querySelectorAll('button').find(b => textOf(b).includes('其他'))
    assert.ok(otherExpand)
    otherExpand.props.onClick()
    await nextTick()
    const customPersonBtn = pickerDialog.querySelector('[data-person="0"]')
    assert.ok(customPersonBtn)
    assert.ok(textOf(customPersonBtn).includes('自定义社员'))
    customPersonBtn.props.onClick()
    await nextTick()

    const applyBtn = pickerDialog.querySelectorAll('button').find(b => textOf(b) === '应用筛选')
    assert.ok(applyBtn)
    applyBtn.props.onClick()
    await new Promise(resolve => setTimeout(resolve, 20))
    await nextTick()

    assert.ok(requests.some(u => u.includes('who=0')))
    assert.ok(textOf(host.querySelector('[data-pick="who"]')).includes('自定义社员'))
    assert.ok(textOf(host).includes('自定义社员 · 其他'))
    assert.ok(textOf(host).includes('原创星'))
    app.unmount()

    // Single-role character name picker in CustomMemberEditor must omit unknown people (who=0/999).
    const pickerHost = createNode('div')
    const pickerApp = createApp(defineComponent({
      setup() {
        return () => h(MemberPicker, {
          facet: 'who',
          singleRole: true,
          index,
          filters: { who: [] },
          l: index.texts[0],
        })
      },
    }))
    pickerApp.mount(pickerHost)
    await nextTick()
    assert.equal(pickerHost.querySelectorAll('button').find(b => textOf(b).includes('其他')), undefined)
    const byIdBtn = pickerHost.querySelectorAll('button').find(b => textOf(b) === '按角色 ID')
    assert.ok(byIdBtn)
    byIdBtn.props.onClick()
    await nextTick()
    assert.equal(pickerHost.querySelector('[data-opt="0"]'), null)
    assert.equal(pickerHost.querySelector('[data-opt="999"]'), null)
    assert.ok(pickerHost.querySelector('[data-opt="11"]'))
    pickerApp.unmount()
  } finally {
    globalThis.matchMedia = origMatchMedia
  }
})

test('P2 regression: empty filter arrays stay distinct from unrestricted queries across picker-to-results workflow', async t => {
  assert.equal(unitListPath({}), '/api/v1/members/catalog')
  assert.equal(unitListPath({ filters: { kind: [] } }), '/api/v1/members/catalog?kind=')
  assert.equal(unitListPath({ filters: { who: [] } }), '/api/v1/members/catalog?who=')
  assert.notEqual(unitListPath({ filters: { kind: [] } }), unitListPath({ filters: { who: [] } }))

  const requests = []
  t.mock.method(globalThis, 'fetch', async url => {
    const path = String(url)
    requests.push(path)
    if (path === '/api/v1/members/catalog/1') return Response.json(makeUnitDetail(firstCard))
    if (path === `/api/v1/members/catalog/${nico.id}`) return Response.json(makeUnitDetail(nico))
    if (path.startsWith('/api/v1/members/catalog?')) {
      const parsed = new URL(path, 'http://localhost')
      if (parsed.searchParams.get('q') === 'ID:132') {
        return Response.json({ items: [nico], total: 1, page: 1, page_size: 24, facets: {} })
      }
      return Response.json({
        items: [firstCard, nico],
        total: 2,
        page: 1,
        page_size: 24,
        facets: { kind: { 1: 2 }, who: { 9: 1, 11: 1 } },
      })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  // Direct listUnits calls with empty arrays return empty results without falling back to unrestricted catalog.
  const emptyWho = await listUnits({ filters: { who: [] }, page_size: 24 })
  assert.equal(emptyWho.total, 0)
  assert.deepEqual(emptyWho.items, [])
  const emptyKind = await listUnits({ filters: { kind: [] }, page_size: 24 })
  assert.equal(emptyKind.total, 0)
  assert.deepEqual(emptyKind.items, [])
  // Direct ID lookup still bypasses empty filters.
  const directLookup = await listUnits({ q: 'ID:132', filters: { who: [] }, page_size: 24 })
  assert.equal(directLookup.total, 1)
  assert.equal(directLookup.items[0].id, nico.id)

  const origMatchMedia = globalThis.matchMedia
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  const { createApp, createNode, textOf } = makeVDomHost()
  try {
    const index = await loadIndex()
    const host = createNode('div')
    const app = createApp(defineComponent({
      setup() {
        return () => h(MemberWorkspace, { index, language: 'zh-CN' })
      },
    }))
    app.component('RouterLink', { props: ['to'], setup: (_, { slots }) => () => h('a', slots.default?.()) })
    app.mount(host)
    await new Promise(resolve => setTimeout(resolve, 20))
    await nextTick()
    assert.equal(textOf(host.querySelector('#count')), '2 张')

    // 1. Open who picker -> 全不选 -> 应用筛选 produces 0 cards and empty-selection pill/summary.
    host.querySelector('[data-pick="who"]').props.onClick()
    await nextTick()
    const clearAllBtn = host.querySelectorAll('button').find(b => textOf(b) === '全不选')
    const applyBtn = host.querySelectorAll('button').find(b => textOf(b) === '应用筛选')
    assert.ok(clearAllBtn && applyBtn)
    clearAllBtn.props.onClick()
    await nextTick()
    applyBtn.props.onClick()
    await new Promise(resolve => setTimeout(resolve, 20))
    await nextTick()

    assert.equal(textOf(host.querySelector('#count')), '0 张')
    assert.ok(textOf(host.querySelector('[data-pick="who"]')).includes('已选 0 项'))
    assert.ok(textOf(host).includes('角色 · 已选 0 项'))
    assert.ok(textOf(host).includes('没有符合条件的卡片'))
    assert.ok(!textOf(host).includes('请在「卡片种类」中勾选其他符合条件的种类'))

    // 2. Re-open who picker -> 恢复不限 restores the matching cards.
    host.querySelector('[data-pick="who"]').props.onClick()
    await nextTick()
    const resetPickerBtn = host.querySelectorAll('button').find(b => textOf(b) === '恢复不限')
    assert.ok(resetPickerBtn)
    resetPickerBtn.props.onClick()
    await new Promise(resolve => setTimeout(resolve, 20))
    await nextTick()
    assert.equal(textOf(host.querySelector('#count')), '2 张')

    // 3. Empty kind selection (e.g. via kind checkboxes) yields 0 cards and shows the kind alternate hint.
    const kindCheckboxes = host.querySelectorAll('[data-toggle="kind"]')
    assert.ok(kindCheckboxes.length > 0)
    for (const box of kindCheckboxes) {
      if (box.props.checked) {
        box.props.onChange({ target: { checked: false } })
        await nextTick()
      }
    }
    await new Promise(resolve => setTimeout(resolve, 20))
    await nextTick()
    assert.equal(textOf(host.querySelector('#count')), '0 张')
    assert.ok(textOf(host).includes('卡片种类 · 已选 0 项'))
    assert.ok(textOf(host).includes('请在「卡片种类」中勾选其他符合条件的种类'))
    app.unmount()
  } finally {
    globalThis.matchMedia = origMatchMedia
  }
})

test('P2 regression: detail loading preserves and merges custom previews into event picker and review portraits', async t => {
  const baseUr = fixture.cards.find(c => c.id === 72)
  const customId = 1000001
  const customCardBare = {
    ...structuredClone(baseUr),
    id: customId,
    no: customId,
    who: 0,
    name: '原创星',
    title: '自定义',
    en: null,
    rank: 1,
    art: [customId, customId],
    tag: [],
    album: [],
    team: '',
    sub: '',
    subSource: '无适用小队',
    subReason: '',
    subTeam: '',
    year: '',
  }
  const summaryPreviews = {
    main: `/api/v1/previews/units/custom/${customId}/assets/main.png`,
    main_rendered: `/api/v1/previews/units/custom/${customId}/assets/main-crop.png`,
  }
  const detailPreviews = {
    main: `/api/v1/previews/units/custom/${customId}/assets/main.png`,
    main_rendered: `/api/v1/previews/units/custom/${customId}/assets/main-crop.png`,
    awakened: `/api/v1/previews/units/custom/${customId}/assets/awakened.png`,
    awakened_rendered: `/api/v1/previews/units/custom/${customId}/assets/awakened-crop.png`,
    pairs: [],
  }
  const customSummary = {
    ...customCardBare,
    previews: summaryPreviews,
    paired: false,
  }

  t.mock.method(globalThis, 'fetch', async url => {
    const path = String(url)
    if (path === '/api/v1/members/catalog/1') return Response.json(makeUnitDetail(firstCard))
    if (path === `/api/v1/members/catalog/${customId}`) {
      // Server detail places previews on detail.previews rather than detail.card.
      return Response.json(makeUnitDetail(structuredClone(customCardBare), {
        original: null,
        previews: detailPreviews,
      }))
    }
    if (path.startsWith('/api/v1/members/catalog?')) {
      return Response.json({
        items: [structuredClone(customSummary)],
        total: 1,
        page: 1,
        page_size: 24,
        facets: { kind: { 1: 1 } },
      })
    }
    if (path.startsWith('/api/v1/items?')) {
      return Response.json({ items: [], total: 0, page: 1, page_size: 96 })
    }
    if (path.startsWith('/api/v1/songs?')) {
      return Response.json({ items: [], total: 0, page: 1, page_size: 100 })
    }
    if (path === '/api/v1/assets/sync-status') {
      return Response.json({
        catalog_configured: true,
        github_configured: true,
        github_repo: 'owner/static',
        github_branch: 'main',
        active_revision: '22222222bbbb',
        active_built_at: null,
        active_track_count: 0,
        github_head_sha: '22222222bbbb',
        github_head_message: null,
        in_sync: true,
        pending_deployment: false,
        modules: { events: { active_revision: '22222222bbbb', github_head_sha: '22222222bbbb', in_sync: true, pending_deployment: false } },
        latest_workflow: null,
        error: null,
      })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  // 1. Direct loadDetail on a fresh index populates detail.previews onto the remembered card.
  const directIndex = await loadIndex()
  await loadDetail(directIndex, customId)
  const directCard = directIndex.byId.get(customId)
  assert.equal(
    cardPreview(directCard, 'main_rendered', 'thumb'),
    `/api/v1/previews/units/custom/${customId}/assets/main-crop.png?variant=thumb`,
  )
  assert.equal(
    cardPreview(directCard, 'awakened_rendered', 'medium'),
    `/api/v1/previews/units/custom/${customId}/assets/awakened-crop.png?variant=medium`,
  )

  // 2. Detail-to-event-picker flow keeps custom previews intact for EventsView review portraits.
  const origMatchMedia = globalThis.matchMedia
  const origDoc = globalThis.document
  const origWin = globalThis.window
  const origIndexedDB = globalThis.indexedDB
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })

  const listeners = new Map()
  const makeNode = (id = '') => ({
    id,
    hidden: false,
    inert: false,
    innerHTML: '',
    textContent: '',
    classList: { toggle() {}, remove() {}, add() {} },
    setAttribute() {},
    removeAttribute() {},
    append() {},
    replaceChildren() {},
    querySelector() { return null },
    querySelectorAll() { return [] },
    getBoundingClientRect() { return { top: 0 } },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    },
  })
  const createdDivs = []
  globalThis.document = {
    createElement(tag) {
      const n = makeNode(tag)
      if (tag === 'div') createdDivs.push(n)
      return n
    },
  }
  globalThis.window = { confirm: () => true }
  globalThis.indexedDB = { open() { return { set onerror(fn) { fn() } } } }

  const { createApp, createNode, textOf } = makeVDomHost()
  try {
    const pickerIndex = await loadIndex()
    const pickedIds = []
    const host = createNode('div')
    const app = createApp(defineComponent({
      setup() {
        return () => h(MemberWorkspace, {
          index: pickerIndex,
          language: 'zh-CN',
          eventFocus: [],
          onPick: id => pickedIds.push(id),
        })
      },
    }))
    app.component('RouterLink', { props: ['to'], setup: (_, { slots }) => () => h('a', slots.default?.()) })
    app.mount(host)
    await new Promise(resolve => setTimeout(resolve, 25))
    await nextTick()

    assert.ok(pickerIndex.details.has(customId))
    const cachedCard = pickerIndex.byId.get(customId)
    assert.deepEqual(cachedCard.previews, detailPreviews)
    assert.equal(
      cardPreview(cachedCard, 'main_rendered', 'thumb'),
      `/api/v1/previews/units/custom/${customId}/assets/main-crop.png?variant=thumb`,
    )

    const pickBtn = host.querySelector('#detail')?.querySelectorAll('button').find(b => textOf(b).includes('选为焦点卡'))
    assert.ok(pickBtn)
    pickBtn.props.onClick()
    assert.deepEqual(pickedIds, [customId])

    const toEventCard = card => ({
      id: card.id,
      no: card.no,
      who: card.who,
      zhName: pickerIndex.texts[0].name(card),
      zhTitle: pickerIndex.texts[0].title(card),
      rarity: card.rarity,
      color: card.color,
      team: card.team,
      name: card.name,
      title: card.title,
      sub: card.sub,
      kind: card.kind,
      avatar: cardPreview(card, card.id >= 1000001 ? 'main_rendered' : 'avatar_normal', 'thumb') ?? '',
    })

    // Render event review step via mountEditor with the post-detail cached card and verify portrait src.
    const eventId = 'c'.repeat(32)
    const root = makeNode('npps-events')
    const editorPick = mountEditor(
      root,
      {
        base_commit_sha: '22222222bbbb',
        target: { repo: 'owner/static', branch: 'main', path: 'events/config.json' },
        document: {
          schema_version: 1,
          base_client_version: '59.4',
          templates: {
            'jp-0-0': { id: 'jp-0-0', k: 0, v: 2, variant: 0, name: '1 张 SR', note: 'Edited', people: '' },
          },
          events: { [eventId]: { id: eventId, name: 'Custom Focus Event', k: 0, revision: 1 } },
        },
        jpRewards: { '0-0': { num: 1, name: 'Test', start: '2013-05-03', pt: [[100, 0, 100]], rank: [[1, 100, 1, 1]] } },
        prizes: ['金币', '友情点', 'Loveca', '招募券', '贴纸'],
        modules: {},
        write_configured: true,
      },
      {
        peopleCount: 286,
        async ensureCards(ids) {
          await ensureCards(pickerIndex, ids)
          return ids.map(id => pickerIndex.byId.get(id)).filter(Boolean).map(toEventCard)
        },
        getCard(id) {
          const card = pickerIndex.byId.get(id)
          return card ? toEventCard(card) : undefined
        },
        previewUrl,
      },
      {},
      eventsApi,
      songsApi.previewAssetUrl,
      () => {},
    )
    const click = listeners.get('click')[0]
    await click({ target: { closest: () => ({ dataset: { act: 'hub-deploy' } }) } })
    await click({ target: { closest: () => ({ dataset: { act: 'tab3' } }) } })
    await click({ target: { closest: () => ({ dataset: { act: 'cards-toggle' } }) } })
    editorPick(pickedIds[0])
    await click({ target: { closest: () => ({ dataset: { act: 'tab6' } }) } })
    const renderedEditorHtml = createdDivs.map(d => d.innerHTML).join('\n')
    assert.match(
      renderedEditorHtml,
      new RegExp(`class="reviewAvatar"[^>]*src="/api/v1/previews/units/custom/${customId}/assets/main-crop\\.png\\?variant=thumb"`),
    )
    app.unmount()
  } finally {
    globalThis.matchMedia = origMatchMedia
    globalThis.document = origDoc
    globalThis.window = origWin
    globalThis.indexedDB = origIndexedDB
  }
})

test('P2 regression: concurrent loadDetail calls hydrate independent indexes without losing cards, details, or tables', async t => {
  const pairedNico = {
    ...structuredClone(nico),
    previews: {
      avatar_normal: `/api/v1/previews/units/official/${nico.id}/avatar_normal.png`,
      avatar_rank_max: `/api/v1/previews/units/official/${nico.id}/avatar_rank_max.png`,
      normal: `/api/v1/previews/units/official/${nico.id}/normal.png`,
      rank_max: `/api/v1/previews/units/official/${nico.id}/rank_max.png`,
      pairs: [`/api/v1/previews/units/official/${nico.id}/pair.png`],
    },
  }
  const partnerCard = fixture.cards.find(c => c.id !== nico.id && c.id !== firstCard.id)
  let detailCalls = 0
  let releaseBarrier
  const barrier = new Promise(resolve => { releaseBarrier = resolve })

  t.mock.method(globalThis, 'fetch', async url => {
    const path = String(url)
    if (path === '/api/v1/members/catalog/1') return Response.json(makeUnitDetail(firstCard))
    if (path === `/api/v1/members/catalog/${nico.id}`) {
      detailCalls++
      await barrier
      return Response.json(makeUnitDetail(pairedNico, {
        pairs: [{ ids: [nico.id, partnerCard.id], path: 'pair.png' }],
      }))
    }
    if (path.startsWith('/api/v1/members/catalog?')) {
      const parsed = new URL(path, 'http://localhost')
      if (parsed.searchParams.get('q') === 'ID:' + partnerCard.id) {
        return Response.json({ items: [partnerCard], total: 1, page: 1, page_size: 24, facets: {} })
      }
      return Response.json({
        items: [firstCard],
        total: 1,
        page: 1,
        page_size: 24,
        facets: { kind: { 1: 1 } },
      })
    }
    throw new Error('Unexpected fetch: ' + path)
  })

  const index1 = await loadIndex()
  const index2 = await loadIndex()
  detailCalls = 0

  // Launch concurrent loadDetail across two distinct indexes AND a duplicate call on index1.
  const p1a = loadDetail(index1, nico.id)
  const p1b = loadDetail(index1, nico.id)
  const p2 = loadDetail(index2, nico.id)
  await new Promise(resolve => setTimeout(resolve, 10))
  releaseBarrier()

  const [d1a, d1b, d2] = await Promise.all([p1a, p1b, p2])
  assert.equal(d1a.card.id, nico.id)
  assert.equal(d1b.card.id, nico.id)
  assert.equal(d2.card.id, nico.id)
  // Same-index concurrent calls share one request; distinct indexes hydrate independently.
  assert.equal(detailCalls, 2)

  for (const idx of [index1, index2]) {
    assert.ok(idx.details.get(nico.id))
    assert.ok(idx.byId.get(nico.id))
    assert.ok(idx.byId.get(partnerCard.id))
    assert.ok(idx.data.cards.some(c => c.id === nico.id))
    assert.deepEqual(idx.data.growth[nico.pattern], fixture.growth[nico.pattern])
    assert.deepEqual(idx.data.skillLevels[nico.sid], fixture.skillLevels[nico.sid])
    assert.ok(idx.data.limitGrowth[1]?.length > 0)
    assert.equal(idx.data.baselines.get(nico.id)?.id, nico.id)
    assert.ok(idx.pairs.get(nico.id)?.length === 1)
  }
})
