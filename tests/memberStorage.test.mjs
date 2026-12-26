import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom' })
const { loadOverride, readOverrideSnapshot, saveOverride } = await vite.ssrLoadModule('/src/api/members.ts')
const { artwork, loadCustom, loadCustomMember, saveCustom, deleteCustom } = await vite.ssrLoadModule('/src/api/customMembers.ts')
const { staleRevision } = await vite.ssrLoadModule('/src/api/overlays.ts')
await vite.close()

const version = { schema_version: 1, base_client_version: '59.4' }
const member = { name: 'QA', art: { main: 'a'.repeat(64) } }

test('member operations preserve revision zero, CSRF and source artwork URLs', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    assert.equal(options.credentials, 'include')
    const body = options.body && JSON.parse(options.body)
    calls.push([path, options.method, body])
    if (options.method !== 'GET') assert.equal(options.headers['X-Requested-With'], 'XMLHttpRequest')
    if (path === '/api/v1/members/132/overrides') {
      if (options.method === 'GET') return Response.json({ revision: 0,
        document: { unitId: 132, changes: { rate: 12 } }, original: { card: { id: 132 } }, original_peer_ids: [132, 134] })
      return Response.json({ revision: 1, document: { ...version, overrides: { 132: body.document } } })
    }
    if (options.method === 'DELETE') return Response.json({ revision: 2, deleted: true, id: 1000001 })
    if (options.method === 'GET') return path.endsWith('/1000001')
      ? Response.json({ revision: 0, document: member })
      : Response.json({ revision: 0, document: { ...version, members: { 1000001: member } } })
    return Response.json({ revision: 1, document: member, id: 1000001 })
  })
  const override = await loadOverride(132)
  const custom = await loadCustom()
  const one = await loadCustomMember(1000001)
  assert.equal(override.revision, 0)
  assert.equal(custom.revision, 0)
  assert.equal(one.revision, 0)
  assert.deepEqual(override.original_peer_ids, [132, 134])
  const entry = { unitId: 132, changes: { rate: 13 } }
  await saveOverride(0, entry, [132, 134])
  const created = await saveCustom(0, undefined, member)
  await saveCustom(created.revision, created.id, member)
  await deleteCustom(1000001, 0)
  assert.deepEqual(calls.slice(3), [
    ['/api/v1/members/132/overrides', 'PUT', { expected_revision: 0, document: entry, sync_unit_ids: [132, 134] }],
    ['/api/v1/members/custom', 'POST', { expected_revision: 0, document: member }],
    ['/api/v1/members/custom/1000001', 'PUT', { expected_revision: 1, document: member }],
    ['/api/v1/members/custom/1000001?expected_revision=0', 'DELETE', undefined],
  ])
  assert.equal(artwork(1000001, 'main'), '/api/v1/members/custom/1000001/art/main')
  assert.equal(artwork(1000001, 'main', true), '/api/v1/members/custom/1000001/art/main?cropped=true')
})

test('invalid revisions and original peer groups fail closed', async t => {
  let revision = -1, peers = [132, 134]
  t.mock.method(globalThis, 'fetch', async () => Response.json({ revision, document: {}, original_peer_ids: peers }))
  await assert.rejects(readOverrideSnapshot(132), /有效版本/)
  revision = 0; peers = 'bad'
  await assert.rejects(readOverrideSnapshot(132), /Invalid 59\.4 member configuration/)
})

test('saved member response is checked before replacing editor state', async t => {
  const result = { revision: 0, document: {}, id: 1000001 }
  t.mock.method(globalThis, 'fetch', async () => Response.json(result))
  await assert.rejects(saveCustom(0, undefined, member), /Invalid saved custom member/)
  result.document = member
  await assert.rejects(saveCustom(0, 1000002, member), /Invalid saved custom member/)
  result.revision = -1
  await assert.rejects(saveCustom(0, 1000001, member), /有效版本/)
})

test('stale revision conflicts differ from owned or referenced member conflicts', async t => {
  let body = { detail: 'Staged revision has changed', current_revision: 3 }
  t.mock.method(globalThis, 'fetch', async () => Response.json(body, { status: 409 }))
  await assert.rejects(deleteCustom(1000001, 0), error => staleRevision(error) === 3)
  body = { detail: 'Custom member is owned or referenced by events', owner_count: 2, unit_count: 4, event_references: ['event-a'] }
  await assert.rejects(deleteCustom(1000001, 0), error => {
    assert.equal(staleRevision(error), null)
    assert.deepEqual(error.body, body)
    return true
  })
})
