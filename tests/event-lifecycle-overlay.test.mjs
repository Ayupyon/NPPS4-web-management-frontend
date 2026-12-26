import assert from 'node:assert/strict'
import test from 'node:test'
import { mountEditor } from '../src/events/editor.js'

test('publication previews use the reviewed version and termination failure is re-read', async t => {
  const old = { document: globalThis.document, window: globalThis.window, location: globalThis.location, indexedDB: globalThis.indexedDB }
  t.after(() => Object.assign(globalThis, old))
  const listeners = new Map(), created = []
  const node = () => ({ hidden: false, inert: false, innerHTML: '', textContent: '',
    classList: { toggle() {}, remove() {}, add() {} }, setAttribute() {}, removeAttribute() {}, append() {}, replaceChildren() {},
    querySelector() { return { textContent: '' } }, querySelectorAll() { return [] },
    getBoundingClientRect() { return { top: 0 } }, showModal() {}, remove() {},
    addEventListener(type, fn) { listeners.set(type, fn) } })
  const root = node()
  globalThis.document = { createElement() { const n = node(); created.push(n); return n } }
  globalThis.window = { confirm: () => true }
  globalThis.location = { pathname: '/events' }
  globalThis.indexedDB = { open() { return { set onerror(fn) { fn() } } } }
  const id = 'a'.repeat(32)
  const event = { id, k: 0, name: 'Example', revision: 1, songs: [1], rows: [[0, '100', '0', 1, '1']],
    times: ['2027-01-02T16:00', '2027-01-09T15:00', '2027-01-09T15:10', '2027-01-16T15:00'] }
  const publication = { event_id: 11, revision: 1, state: 'published', open_at: 0, start_at: 0,
    end_at: 4102444800, close_at: 4102444900, saved_revision: 1 }
  let revision = 0, reads = 0, detailReads = 0, detailRevisionOverride = null
  const calls = []
  const api = {
    async deployment() { reads++; return { revision, pending_apply: !!revision, dirty_domains: ['events'],
      entries: { [id]: publication }, installed: {} } },
    async eventDetail() { detailReads++; return { revision: detailRevisionOverride ?? revision, document: event } },
    async eventAction(target, action, expected) {
      calls.push([target, action, expected])
      if (action === 'preview') return { revision: expected, previous: null, entry: publication, runtime: {}, rules: {} }
      if (action === 'publish') { revision = 1; return { revision, publication } }
      revision = 2
      throw Object.assign(new Error('stop file unavailable'), { status: 503 })
    },
  }
  mountEditor(root, { revision: 0, document: { events: { [id]: event }, templates: {} }, jpRewards: {}, prizes: [] },
    { peopleCount: 0, getCard() {}, async ensureCards() { return [] }, previewUrl() {} }, {}, api, () => '', () => {})
  await new Promise(resolve => setImmediate(resolve))
  const click = action => listeners.get('click')({ target: { closest: () => ({ dataset: { act: action } }) } })
  await click(`release-preview-${id}`)
  await click(`release-publish-${id}`)
  await click(`release-terminate-${id}`)
  assert.deepEqual(calls, [[id, 'preview', 0], [id, 'preview', 0], [id, 'publish', 0], [id, 'terminate', 1]])
  assert.ok(reads >= 3)
  assert.match(created[0].innerHTML, /紧急终止可能已保存/)
  assert.match(created[0].innerHTML, /stop file unavailable/)
  assert.equal(detailReads, 2)
  detailRevisionOverride = 1
  await click(`release-preview-${id}`)
  assert.equal(detailReads, 3)
  assert.equal(calls.length, 4)
  assert.match(created[0].innerHTML, /覆盖版本已变化/)
})

test('editing a fully loaded built-in template keeps revision zero', async t => {
  const old = { document: globalThis.document, window: globalThis.window, location: globalThis.location, indexedDB: globalThis.indexedDB }
  t.after(() => Object.assign(globalThis, old))
  const listeners = new Map(), created = []
  const node = () => ({ hidden: false, inert: false, innerHTML: '', textContent: '',
    classList: { toggle() {}, remove() {}, add() {} }, setAttribute() {}, removeAttribute() {}, append() {}, replaceChildren() {},
    querySelector(selector) { return selector === '.policyPrompt' ? null : { textContent: '' } }, querySelectorAll() { return [] },
    getBoundingClientRect() { return { top: 0 } },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn) } })
  const root = node()
  globalThis.document = { createElement() { const n = node(); created.push(n); return n } }
  globalThis.window = { confirm: () => true }
  globalThis.location = { pathname: '/events' }
  globalThis.indexedDB = { open() { return { set onerror(fn) { fn() } } } }
  const template = { id: 'jp-0-0', k: 0, v: 2, variant: 0, name: 'One SR', note: '', people: '',
    rows: [[0, '100', '0', 's1', '1']] }
  const calls = []
  const api = { async loadItems() { return [] }, async saveTemplate(revision, document) {
    calls.push({ revision, document }); return { revision: calls.length, document }
  } }
  mountEditor(root, { revision: 0, document: { events: {}, templates: { [template.id]: template } },
    jpRewards: { '0-0': { num: 1, name: 'Test', start: '2013-05-03', pt: [[100, 0, 100]], rank: [[1, 100, 1, 1]] } }, prizes: [] },
    { peopleCount: 286, getCard() {}, async ensureCards() { return [] }, previewUrl() {} }, {}, api, () => '', () => {})
  const click = async act => { for (const fn of listeners.get('click')) await fn({ target: { closest: () => ({ dataset: { act } }) } }) }
  await click('hub-profile-jp-0-0')
  for (const fn of listeners.get('input')) fn({ target: { dataset: { rule: 'name' }, value: 'Revised template' } })
  await click('hub-save')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].revision, 0)
  assert.equal(calls[0].document.name, 'Revised template')
  assert.match(created[0].innerHTML, /已保存/)
  await click('hub-copy')
  await click('hub-save')
  assert.equal(calls.length, 2)
  assert.equal(calls[1].revision, 1)
  assert.match(calls[1].document.id, /^custom-/)
})

test('template conflict review compares latest content and keeps the unsaved form', async t => {
  const old = { document: globalThis.document, window: globalThis.window, location: globalThis.location, indexedDB: globalThis.indexedDB }
  t.after(() => Object.assign(globalThis, old))
  const listeners = new Map(), created = []
  const node = () => ({ hidden: false, inert: false, innerHTML: '', textContent: '',
    classList: { toggle() {}, remove() {}, add() {} }, setAttribute() {}, removeAttribute() {}, append() {}, replaceChildren() {},
    querySelector(selector) { return selector === '.policyPrompt' ? null : { textContent: '' } }, querySelectorAll() { return [] },
    getBoundingClientRect() { return { top: 0 } },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn) } })
  const root = node()
  globalThis.document = { createElement() { const n = node(); created.push(n); return n } }
  const confirmations = []; let acceptReview = false
  globalThis.window = { confirm(text) { confirmations.push(text); return text.includes('原基准') ? acceptReview : true } }
  globalThis.location = { pathname: '/events' }
  globalThis.indexedDB = { open() { return { set onerror(fn) { fn() } } } }
  const template = { id: 'jp-0-0', k: 0, v: 2, variant: 0, name: 'Original', note: '', people: '', rows: [[0, '100', '0', 's1', '1']] }
  const latestTemplate = { ...template, v: 3, note: 'Changed elsewhere' }
  const calls = []
  const api = {
    async loadItems() { return [] },
    async loadEvents() { return { revision: 3, document: { events: {}, templates: { [template.id]: { ...latestTemplate, rows: undefined } } } } },
    async templateDetail() { return { revision: 3, document: latestTemplate } },
    async saveTemplate(revision, document) {
      calls.push({ revision, document })
      if (calls.length === 1) throw Object.assign(new Error('changed'), { status: 409, body: { current_revision: 3 } })
      return { revision: 4, document }
    },
  }
  mountEditor(root, { revision: 0, document: { events: {}, templates: { [template.id]: template } },
    jpRewards: { '0-0': { num: 1, name: 'Test', start: '2013-05-03', pt: [[100, 0, 100]], rank: [[1, 100, 1, 1]] } }, prizes: [] },
    { peopleCount: 286, getCard() {}, async ensureCards() { return [] }, previewUrl() {} }, {}, api, () => '', () => {})
  const click = async act => { for (const fn of listeners.get('click')) await fn({ target: { closest: () => ({ dataset: { act } }) } }) }
  await click('hub-profile-jp-0-0')
  for (const fn of listeners.get('input')) fn({ target: { dataset: { rule: 'name' }, value: 'My retained edit' } })
  await click('hub-save')
  assert.equal(calls[0].revision, 0)
  await click('review-revision')
  assert.match(confirmations.at(-1), /Original/)
  assert.match(confirmations.at(-1), /Changed elsewhere/)
  assert.match(created[0].innerHTML, /My retained edit/)
  acceptReview = true
  await click('review-revision')
  assert.match(created[0].innerHTML, /My retained edit/)
  await click('hub-save')
  assert.equal(calls[1].revision, 3)
  assert.equal(calls[1].document.name, 'My retained edit')
  assert.equal(calls[1].document.v, 4)
})
