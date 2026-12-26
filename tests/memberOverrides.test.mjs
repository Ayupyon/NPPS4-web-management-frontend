import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer } from 'vite'
import { draftKey } from '../src/members/editor.ts'

// Use the same TS import resolution as the production editor, without opening a port.
const vite = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom',
})
const { createLibrary } = await vite.ssrLoadModule('/src/members/skillTemplates.ts')
await vite.close()
const data = JSON.parse(readFileSync(new URL('./fixtures/memberCatalogFixture.json', import.meta.url), 'utf8'))
const library = createLibrary(data)
const unit = id => data.cards.find(c => c.id === id)
const source = unit(50)
const key = draftKey(50)
function fixture() {
  const raw = new Map()
  return {
    raw, getItem: k => raw.get(k) ?? null, setItem: (k, value) => raw.set(k, value), removeItem: k => raw.delete(k),
  }
}

test('catalog templates cover the 27 supported combinations and leave the original table intact', () => {
  const templates = [...library.skills.values()].filter(c => library.allowed(source, c))
  assert.ok(templates.length >= 27)
  assert.equal(new Set(templates.map(c => c.effect + '/' + c.trigger)).size, 27)
  const edited = library.resolve(unit(132), 29)
  assert.equal(edited.card.sid, 58)
  assert.equal(edited.card.effect, 9)
  assert.deepEqual(edited.data.skillLevels[58], data.skillLevels[29])
  assert.equal(data.skillLevels[58][0][3], 4.5)
  assert.equal(unit(132).effect, 5)
  assert.throws(() => library.resolve(source, 489))
  assert.equal(library.resolve(source, 0).card.sid, null)
})

test('template round trip rejects unknown or incompatible parameters and clears on original', () => {
  const raw = library.encode(source, 7, { 'skill.1.2': 6 })
  assert.deepEqual(JSON.parse(raw).skillTemplate, { sid: 7, effect: 9, trigger: 1 })
  assert.equal(library.decode(source, raw).changes['skill.1.2'], 6)
  assert.equal(library.encode(source, 1, {}), null)
  assert.throws(() => library.decode(source, raw.replace('"effect":9','"effect":11')))
  assert.throws(() => library.decode(source, library.encode(source, 7, { 'skill.1.3': 12 })))
})

test('confirmation protects peers, preserves independent growth and blocks stale writes', () => {
  const store = fixture()
  const growth = { mode: 'manual', curve: 1, levels: [1, 60], edits: { 'manual.4.0': '8' } }
  const peer = draftKey(52)
  store.setItem(peer, library.encode(unit(52), 1, { 'stat.0': 7, 'skill.2.0': 11 }, growth))
  const plan = () => library.prepare(store, source, null, 7, { 'skill.1.2': 6 }, undefined, true)
  const review = plan()
  assert.equal(review.cards.length, 9)
  assert.equal(review.replace.size, 8)
  assert.deepEqual([...review.overwrites], [52])
  const saved = store.getItem(peer)
  store.removeItem(peer)
  assert.throws(() => review.apply())
  assert.equal(store.getItem(key), null)
  store.setItem(peer, saved)
  plan().apply()
  assert.equal(store.raw.size, 9)
  assert.equal(store.getItem(draftKey(117)), null)
  assert.deepEqual(library.decode(unit(52), store.getItem(peer)), {
    sid: 7, changes: { 'stat.0': 7, 'skill.1.2': 6 }, growth,
  })
})
