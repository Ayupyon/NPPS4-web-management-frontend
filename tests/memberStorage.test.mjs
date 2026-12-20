import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom',
})
const { loadOverride, memberDestination, readOverrideSnapshot, saveOverride } = await vite.ssrLoadModule('/src/api/members.ts')
const { artwork, loadCustom, loadCustomMember, saveCustom } = await vite.ssrLoadModule('/src/api/customMembers.ts')
await vite.close()

const version = { schema_version: 1, base_client_version: '59.4' }
const base = '123456789abcdef'
const target = { repo: 'owner/catalog', branch: 'preview/members', path: 'units/custom.json' }
const member = { name: 'QA', art: { main: 'a'.repeat(64) } }

test('both editors display the server destination and send only versioned mutations', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    assert.equal(options.credentials, 'include')
    const custom = path.includes('/custom')
    const request = options.body && JSON.parse(options.body)
    calls.push([path, options.method, request])
    if (request) assert.equal(options.headers['X-Requested-With'], 'XMLHttpRequest')
    if (!custom) {
      if (options.method === 'GET') {
        return Response.json({
          base_commit_sha: base,
          document: { unitId: 132, changes: { rate: 12 } },
          original: { card: { id: 132 }, native: { unit_id: 132 } },
          original_peer_ids: [132, 134],
          target: { ...target, path: 'units/overrides/132/override.json' },
        })
      }
      return Response.json({
        base_commit_sha: base,
        document: { ...version, overrides: { 132: request.document } },
        target: { ...target, path: 'units/overrides/132/override.json' },
      })
    }
    if (options.method === 'GET' && path === '/api/v1/members/custom/1000001') {
      return Response.json({
        base_commit_sha: base,
        document: member,
        target: { ...target, path: 'units/custom/1000001/unit.json' },
      })
    }
    return Response.json({
      base_commit_sha: base, document: { ...version, members: { 1000001: member } }, id: 1000001,
      target: path === '/api/v1/members/custom/1000001'
        ? { ...target, path: 'units/custom/1000001/unit.json' }
        : target,
    })
  })
  const override = await loadOverride(132)
  const custom = await loadCustom()
  const customOne = await loadCustomMember(1000001)
  assert.equal(memberDestination(override), 'owner/catalog · preview/members · units/overrides/132/override.json · 12345678')
  assert.equal(memberDestination(custom), 'owner/catalog · preview/members · units/custom.json · 12345678')
  assert.equal(memberDestination(customOne), 'owner/catalog · preview/members · units/custom/1000001/unit.json · 12345678')
  assert.deepEqual(override.record, { unitId: 132, changes: { rate: 12 } })
  assert.deepEqual(override.original_peer_ids, [132, 134])
  const entry = { unitId:132, changes:{ rate:13 } }
  await saveOverride(override.base_commit_sha, entry, [132])
  const created = await saveCustom(custom.base_commit_sha, undefined, member)
  await saveCustom(created.base_commit_sha, created.id, member)
  const body = { base_commit_sha:base, document:member }
  assert.deepEqual(calls, [
    ['/api/v1/members/132/overrides', 'GET', undefined],
    ['/api/v1/members/custom', 'GET', undefined],
    ['/api/v1/members/custom/1000001', 'GET', undefined],
    ['/api/v1/members/132/overrides', 'PUT', { base_commit_sha:base, document:entry, sync_unit_ids:[132] }],
    ['/api/v1/members/custom', 'POST', body],
    ['/api/v1/members/custom/1000001', 'PUT', body],
  ])
  assert.equal(artwork(1000001,'main',base,true), '/api/v1/members/custom/1000001/art/main?ref=' + base + '&cropped=true')
})

test('read-only or unconfigured override snapshot rejects writable mutation flow', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    base_commit_sha: null,
    target: null,
    document: {},
    original: { card: { id: 132 } },
    original_peer_ids: [132, 134],
  }))
  const readonly = await readOverrideSnapshot(132)
  assert.equal(readonly.base_commit_sha, null)
  assert.deepEqual(readonly.original_peer_ids, [132, 134])
  await assert.rejects(loadOverride(132), /静态仓库/)
})

test('invalid original_peer_ids payload is rejected', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    base_commit_sha: base,
    target: null,
    document: {},
    original_peer_ids: 'bad',
  }))
  await assert.rejects(readOverrideSnapshot(132), /Invalid 59\.4 member configuration/)
})

test('a missing or mismatched saved member cannot replace the current editor state', async t => {
  const result = { base_commit_sha: base, document: { ...version, members: {} }, id: 1000001 }
  t.mock.method(globalThis, 'fetch', async () => Response.json(result))
  await assert.rejects(saveCustom(base, undefined, member), /Invalid saved custom member/)
  result.document.members[1000001] = member
  await assert.rejects(saveCustom(base, 1000002, member), /Invalid saved custom member/)
  result.base_commit_sha = ''
  await assert.rejects(saveCustom(base, 1000001, member), /Invalid custom member catalog/)
})
