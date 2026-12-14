import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { draftKey, prepareSkillSync, skillScope, writeDraft } from '../src/members/editor.ts'

const data = JSON.parse(readFileSync(new URL('../src/members/catalog-59.4.json', import.meta.url), 'utf8'))
const byNo = no => data.cards.find(c => c.no === no)
const numbers = no => skillScope(byNo(no), data).cards.map(c => c.no)
function storage() {
  const map = new Map()
  return {
    map, getItem: key => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: key => map.delete(key),
    record: no => JSON.parse(map.get(draftKey(byNo(no).id)) ?? 'null'),
  }
}

test('separate promo from non-promo cards in both directions, even for the same ID and rarity', () => {
  assert.deepEqual(numbers(29), [29, 31, 33, 48, 52, 53, 1088, 1090, 1092])
  assert.equal(numbers(28).length, 28)
  assert.equal(numbers(299).length, 8)
  assert.ok(!numbers(28).includes(299))
  assert.ok(!numbers(299).includes(28))
  assert.ok(!numbers(1588).includes(2328))
  assert.ok(!numbers(2328).includes(1588))
  for (const no of [207, 216, 225, 347, 541]) {
    assert.equal(skillScope(byNo(no), data).shared, true)
    assert.deepEqual(numbers(no), [no])
    assert.throws(() => prepareSkillSync(storage(), byNo(no), data, {}, { 'skill.1.1': 55 }))
  }
  for (const no of [127, 383, 1]) assert.equal(skillScope(byNo(no), data).shared, false)
  assert.equal(data.cards.filter(c => skillScope(c, data).cards.length > 1).length, 582)
})

test('every source updates only its own skill ID, rarity and promo status, leaving other drafts intact', () => {
  const before = storage()
  const groups = new Map()
  const initial = { 'skill.1.1': 64 }
  for (const c of data.cards) {
    if (!c.sid || !c.trigger) continue
    const key = c.sid + '/' + c.rarity + '/' + (c.kind === 3 ? 'promo' : 'regular')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(c)
    writeDraft(before, c.id, initial)
  }
  const matching = [...groups.values()].filter(group => group.length > 1)
  assert.equal(matching.length, 49)
  assert.equal(matching.flat().length, 582)
  const store = storage()
  for (const [key, value] of before.map) store.setItem(key, value)
  for (const group of matching) {
    const ids = new Set(group.map(c => c.id))
    for (const c of group) {
      const writes = new Set()
      store.setItem = (key, value) => { writes.add(key); store.map.set(key, value) }
      const plan = prepareSkillSync(store, c, data, initial, { 'skill.1.1': 65 })
      assert.deepEqual(new Set(plan.cards.map(target => target.id)), ids)
      plan.apply()
      assert.deepEqual(writes, new Set(group.map(target => draftKey(target.id))))
      for (const key of writes) {
        assert.equal(JSON.parse(store.getItem(key)).changes['skill.1.1'], 65)
        store.map.set(key, before.getItem(key))
      }
    }
  }
  assert.deepEqual(store.map, before.map)
})

test('prepare is read-only and sync preserves other skill levels, base, growth and leader edits', () => {
  const store = storage()
  const source = byNo(110), other = byNo(112)
  const original = { 'skill.1.1': 42, 'skill.2.1': 44, 'skill.3.1': 48 }
  const next = { 'skill.1.1': 47, 'skill.2.1': 44, 'stat.0': 10 }
  const growth = { mode: 'manual', levels: [1, 60, 80], edits: { 'manual.7.1': '5000' }, curve: 1 }
  writeDraft(store, source.id, original)
  writeDraft(store, other.id, { 'skill.1.1': 33, 'skill.2.1': 50, 'skill.3.1': 49, rate: 12, 'stat.0': 7 }, growth)
  const before = new Map(store.map)
  const plan = prepareSkillSync(store, source, data, original, next)
  assert.deepEqual(store.map, before)
  assert.deepEqual(plan.fields.map(f => f.key), ['skill.1.1', 'skill.3.1'])
  assert.deepEqual([...plan.overwrites], [other.id])
  plan.apply()
  assert.deepEqual(store.record(110).changes, next)
  assert.deepEqual(store.record(112), {
    unitId: other.id, growth, changes: { 'skill.1.1': 47, 'skill.2.1': 50, rate: 12, 'stat.0': 7 },
  })
  assert.equal(store.record(29), null)
  assert.equal(store.map.size, 10)
  assert.throws(() => prepareSkillSync(store, source, data, next, { ...next, 'stat.0': 11 }))
})

test('a malformed or concurrently edited peer blocks sync before any writes', () => {
  const store = storage()
  const create = () => prepareSkillSync(store, byNo(29), data, {}, { 'skill.1.0': 12 })
  const plan = create()
  writeDraft(store, byNo(33).id, { 'skill.1.1': 75 })
  assert.throws(() => plan.apply())
  assert.equal(store.map.size, 1)
  store.setItem(draftKey(byNo(31).id), 'invalid')
  assert.throws(create)
  assert.equal(store.record(29), null)
})

test('a failed group save restores previously written drafts and preserves the master', () => {
  const store = storage()
  writeDraft(store, byNo(31).id, { 'skill.1.0': 14 })
  const before = new Map(store.map)
  const set = store.setItem
  store.setItem = (key, value) => {
    if (key === draftKey(byNo(48).id)) throw new Error('Quota')
    set(key, value)
  }
  const plan = prepareSkillSync(store, byNo(29), data, {}, { 'skill.1.0': 12 })
  assert.throws(() => plan.apply(), /Quota/)
  assert.deepEqual(store.map, before)
  assert.equal(data.skillLevels[1][0][0], 10)
})
