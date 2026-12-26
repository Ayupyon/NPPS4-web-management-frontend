import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom' })
const overlay = await vite.ssrLoadModule('/src/api/overlays.ts')
const items = await vite.ssrLoadModule('/src/api/items.ts')
const songs = await vite.ssrLoadModule('/src/api/songs.ts')
const events = await vite.ssrLoadModule('/src/api/events.ts')
const { useOverlayStore } = await vite.ssrLoadModule('/src/stores/overlays.ts')
const { createPinia } = await vite.ssrLoadModule('pinia')
await vite.close()

const status = (revision = 0) => ({ revision, applied_revision: 0, pending_apply: false, dirty_domains: [],
  gameplay_dirty: false, diff_summary: {}, snapshots: [], base_release_tag: null, apply_status: null })
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }

test('status counts each mixed-domain change and does not infer pending from revision equality', () => {
  const value = { ...status(9), applied_revision: 3, pending_apply: false, diff_summary: {
    units: { added: [{ kind: 'custom', entry_key: '1', gameplay_affecting: true }], updated: [], deleted: [] },
    events: { added: [], updated: [{ kind: 'event', entry_key: 'x', gameplay_affecting: false }],
      deleted: [{ kind: 'publication', entry_key: 'x', gameplay_affecting: true }] },
  } }
  assert.equal(overlay.countChanges(value), 3)
  assert.equal(value.pending_apply, false)
  assert.equal(overlay.countChanges(status()), 0)
  assert.equal(overlay.requireRevision(0), 0)
  for (const value of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, null]) assert.throws(() => overlay.requireRevision(value))
})

test('status ignores late responses and clears data on logout', async t => {
  const a = deferred(), b = deferred(), c = deferred(); let index = 0
  t.mock.method(globalThis, 'fetch', () => [a.promise, b.promise, c.promise][index++])
  const store = useOverlayStore(createPinia())
  const first = store.refresh(), second = store.refresh()
  b.resolve(Response.json(status(4))); await second
  a.resolve(Response.json(status(1))); await first
  assert.equal(store.status.revision, 4)
  const third = store.refresh(); store.clear()
  c.resolve(Response.json(status(5))); await third
  assert.equal(store.status, null)
})

test('apply, discard and rollback send reviewed revisions with CSRF, including zero', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    calls.push([path, options.method, JSON.parse(options.body)])
    assert.equal(options.credentials, 'include')
    assert.equal(options.headers['X-Requested-With'], 'XMLHttpRequest')
    return Response.json({ revision: 1 })
  })
  await overlay.overlayAction('apply', 0)
  await overlay.overlayAction('discard', 2)
  await overlay.overlayAction('rollback', 3, 12)
  assert.deepEqual(calls, [
    ['/api/v1/overlays/apply', 'POST', { expected_revision: 0 }],
    ['/api/v1/overlays/discard', 'POST', { expected_revision: 2 }],
    ['/api/v1/overlays/rollback', 'POST', { expected_revision: 3, snapshot_id: 12 }],
  ])
})

test('stale and failed operations remain failures and are never replayed', async t => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    return calls === 1 ? Response.json({ detail: 'changed', current_revision: 0 }, { status: 409 })
      : Response.json({ detail: 'Activation rolled back: health check failed' }, { status: 503 })
  })
  await assert.rejects(overlay.overlayAction('discard', 1), e => overlay.staleRevision(e) === 0)
  await assert.rejects(overlay.overlayAction('apply', 0), /health check failed/)
  assert.equal(calls, 2)
})

test('authenticated backup uses server filename', async t => {
  const originalDocument = globalThis.document
  let link, clicked = false
  globalThis.document = { body: { appendChild(a) { link = a } }, createElement() {
    return { click() { clicked = true }, remove() {} }
  } }
  t.after(() => { globalThis.document = originalDocument })
  t.mock.method(URL, 'createObjectURL', () => 'blob:backup')
  t.mock.method(URL, 'revokeObjectURL', () => {})
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    assert.equal(path, '/api/v1/overlays/export'); assert.equal(options.credentials, 'include')
    return new Response(new Blob(['sqlite']), { headers: { 'Content-Disposition': 'attachment; filename="overlays-rev-7.sqlite"' } })
  })
  await overlay.exportOverlay()
  assert.equal(clicked, true); assert.equal(link.download, 'overlays-rev-7.sqlite')
})

test('backup reports the server diagnostic when export fails', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ detail: 'backup unavailable' }, { status: 503 }))
  await assert.rejects(overlay.exportOverlay(), /backup unavailable/)
})

test('catalog and event mutations use their reviewed revision and DELETE query', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    calls.push([path, options.method, options.body && JSON.parse(options.body)])
    assert.equal(options.headers['X-Requested-With'], 'XMLHttpRequest')
    return Response.json({ revision: 1, warnings: [] })
  })
  await items.archiveItem('general', 4, { archived: true, expected_revision: 0 })
  await items.deleteItem('general', 9, { force: true, expected_revision: 0 })
  await songs.patchSongStatus(8, { enabled: false, archived: true, expected_revision: 0 })
  await songs.deleteSong(8, 0)
  await songs.updateRotations({ expected_revision: 0, rotations: [] })
  await events.saveTemplate(0, { id: 't' })
  await events.saveEvent(0, 'event', { name: 'n' }, [null, 'abc'])
  await events.eventAction('event', 'preview', 0)
  assert.deepEqual(calls, [
    ['/api/v1/items/general/4/archive', 'PATCH', { archived: true, expected_revision: 0 }],
    ['/api/v1/items/general/9?force=true&expected_revision=0', 'DELETE', undefined],
    ['/api/v1/songs/8/status', 'PATCH', { enabled: false, archived: true, expected_revision: 0 }],
    ['/api/v1/songs/8?expected_revision=0', 'DELETE', undefined],
    ['/api/v1/songs/rotations', 'PUT', { expected_revision: 0, rotations: [] }],
    ['/api/v1/events/templates', 'PUT', { template: { id: 't' }, expected_revision: 0 }],
    ['/api/v1/events', 'PUT', { id: 'event', event: { name: 'n' }, images: [null, 'abc'], expected_revision: 0 }],
    ['/api/v1/events/event/preview', 'POST', { expected_revision: 0 }],
  ])
})
