import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom',
})
const { loadOverrides, memberDestination, saveOverride } = await vite.ssrLoadModule('/src/api/members.ts')
const { artwork, loadCustom, saveCustom } = await vite.ssrLoadModule('/src/api/customMembers.ts')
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
    const doc = custom ? { members: { 1000001: member } } : { overrides: {} }
    return Response.json({
      base_commit_sha: base, document: { ...version, ...doc }, id: 1000001,
      target: custom ? target : { ...target, path:'units/overrides.json' },
    })
  })
  const overrides = await loadOverrides()
  const custom = await loadCustom()
  assert.equal(memberDestination(overrides), 'owner/catalog · preview/members · units/overrides.json · 12345678')
  assert.equal(memberDestination(custom), 'owner/catalog · preview/members · units/custom.json · 12345678')
  const entry = { unitId:132, changes:{ rate:13 } }
  await saveOverride(overrides.base_commit_sha, entry, [132])
  const created = await saveCustom(custom.base_commit_sha, undefined, member)
  await saveCustom(created.base_commit_sha, created.id, member)
  const body = { base_commit_sha:base, document:member }
  assert.deepEqual(calls, [
    ['/api/v1/members/overrides', 'GET', undefined],
    ['/api/v1/members/custom', 'GET', undefined],
    ['/api/v1/members/132/overrides', 'PUT', { base_commit_sha:base, document:entry, sync_unit_ids:[132] }],
    ['/api/v1/members/custom', 'POST', body],
    ['/api/v1/members/custom/1000001', 'PUT', body],
  ])
  assert.equal(artwork(1000001,'main',base,true), '/api/v1/members/custom/1000001/art/main?ref=' + base + '&cropped=true')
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
