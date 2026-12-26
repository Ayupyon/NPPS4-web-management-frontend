import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { leaderText, skillAt, statsAt } from '../src/members/catalog.ts'
import {
  draftKey, editableFields, evaluateEdits, parseValue, previewEdits, readDraft, writeDraft,
} from '../src/members/editor.ts'

const data = JSON.parse(readFileSync(new URL('./fixtures/memberCatalogFixture.json', import.meta.url), 'utf8'))
const nico = data.cards.find(c => c.no === 127)
const fields = editableFields(nico, data)
const field = key => fields.find(f => f.key === key)

test('each 59.4 card has a valid, unique set of fields for its actual skills', () => {
  for (const card of data.cards) {
    const list = editableFields(card, data)
    assert.equal(new Set(list.map(f => f.key)).size, list.length)
    assert.equal(list.filter(f => f.group === 'stats').length, 4)
    assert.equal(list.some(f => f.group === 'skill'), !!card.sid && card.effect !== 0)
    assert.ok(!list.some(f => f.group === 'skill' && f.key.endsWith('.5')))
    assert.equal(list.some(f => f.group === 'leader'), !!card.lead)
    for (const f of list) assert.equal(parseValue(f, String(f.base)), f.base)
  }
})

test('threshold fields have the matching unit at every skill level except chains and non-triggered skills', () => {
  const expected = { 0: null, 1: '秒', 3: 'NOTE', 4: 'COMBO', 5: '分', 6: 'PERFECT', 12: '星星 PERFECT', 100: null }
  for (const card of data.cards) {
    assert.ok(card.trigger in expected)
    const unit = expected[card.trigger]
    const thresholds = editableFields(card, data).filter(f => f.label === '发动阈值')
    assert.equal(thresholds.length, unit ? data.skillLevels[card.sid].length : 0)
    for (const f of thresholds) assert.equal(f.unit, unit)
  }
})

test('retired EXP overrides cannot affect previews or hide supported edits in old drafts', () => {
  const changes = { 'skill.1.5': 998, 'skill.16.5': 999, 'skill.1.0': 30, 'stat.2': 5350 }
  const store = { getItem: () => JSON.stringify({ unitId: nico.id, changes }) }
  const record = readDraft(store, nico.id, fields)
  assert.deepEqual(record.changes, { 'skill.1.0': 30, 'stat.2': 5350 })
  assert.deepEqual(evaluateEdits(fields, { 'skill.1.5': '123' }).changes, {})
  const view = previewEdits(nico, data, changes)
  for (const level of [1, 16]) {
    assert.equal(skillAt(view.card, view.data, level)[5], skillAt(nico, data, level)[5])
  }
  assert.equal(skillAt(view.card, view.data, 1)[0], 30)
})

test('edits shift ordinary levels and both limit curves without touching the selected unit', () => {
  const source = structuredClone(nico)
  const { card, data: view } = previewEdits(nico, data, { 'stat.2': 5350, 'stat.0': 6 })
  assert.deepEqual(statsAt(card, view, 1), [5, 2850, 3860, 2710])
  assert.deepEqual(statsAt(card, view, 80), [5, 4040, 5050, 3900])
  assert.deepEqual(statsAt(card, view, 100), [6, 4340, 5350, 4200])
  assert.deepEqual(statsAt(card, view, 500), [6, 16790, 17800, 16650])
  assert.deepEqual(statsAt(card, view, 500, 2), [6, 12740, 13750, 12600])
  assert.deepEqual(nico, source)
})

test('skill rows and leader percentages are isolated and retain the original targets', () => {
  const { card, data: view } = previewEdits(nico, data, {
    'skill.16.1': 75, 'skill.16.3': 21.5, rate: 12, 'extra.0': 6,
  })
  assert.deepEqual(skillAt(card, view, 16), [25, 75, 0, 21.5, null, 22000])
  assert.deepEqual(skillAt(card, view, 1), skillAt(nico, data, 1))
  assert.deepEqual(skillAt(nico, data, 16), [25, 71, 0, 19.2, null, 22000])
  assert.deepEqual(card.extra, [[4, 2, 6]])
  assert.deepEqual(nico.extra, [[4, 2, 3]])
  assert.match(leaderText(card, view, 'zh-CN'), /12%.+6%/)
  assert.match(leaderText(nico, data, 'zh-CN'), /9%.+3%/)
})

test('invalid or unchanged edits cannot become draft changes', () => {
  const pure = field('stat.2')
  assert.equal(parseValue(pure, String(pure.min - 1)), null)
  assert.equal(parseValue(pure, String(pure.min)), pure.min)
  for (const raw of ['1e3', '99.1', '-1', '101', '', 'NaN', ' ']) assert.equal(parseValue(field('skill.1.1'), raw), null)
  assert.equal(parseValue(field('skill.1.1'), '0'), 0)
  assert.equal(parseValue(field('skill.1.1'), '100'), 100)
  assert.equal(parseValue(field('skill.1.3'), '1.250'), 1.25)
  assert.equal(parseValue(field('skill.1.3'), '1.2501'), null)
  const result = evaluateEdits(fields, { 'stat.2': '5250', 'skill.16.1': '101', rate: '12', 'skill.17.1': '1' })
  assert.deepEqual(result.changes, { rate: 12 })
  assert.deepEqual([...result.invalid], ['skill.16.1'])
})

test('local storage is unit-specific, rejects corrupt changes and removes empty drafts', () => {
  const entries = new Map()
  const store = {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
  }
  const edits = { 'stat.2': 5350, 'skill.1.1': 0 }
  writeDraft(store, nico.id, edits)
  assert.deepEqual(readDraft(store, nico.id, fields).changes, edits)
  assert.deepEqual(readDraft(store, 127, fields).changes, {})
  writeDraft(store, nico.id, {})
  assert.equal(entries.size, 0)
  for (const invalid of ['{', '{"unitId":9,"changes":{}}', '{"unitId":132,"changes":{"rate":-1}}',
    '{"unitId":132,"changes":{"other":1}}', '{"unitId":132,"changes":{"skill.1.1":101}}']) {
    store.setItem(draftKey(nico.id), invalid)
    assert.throws(() => readDraft(store, nico.id, fields))
  }
  assert.throws(() => writeDraft({ setItem() { throw new Error('Quota exceeded') } }, nico.id, edits), /Quota/)
})
