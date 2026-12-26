import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { cardLevelCap, statsAt } from '../src/members/catalog.ts'
import { editableFields, previewEdits, readDraft, writeDraft } from '../src/members/editor.ts'
import { applyRange, buildGrowth, cellEdits, defaultGrowth, restoreGrowth } from '../src/members/growth.ts'

const data = JSON.parse(readFileSync(new URL('./fixtures/memberCatalogFixture.json', import.meta.url), 'utf8'))
const nico = data.cards.find(c => c.no === 127)
const fresh = card => defaultGrowth(card.stats.map(r => r[0]), cardLevelCap(card, data))
const rows = (card, curve = 1) => Array.from({ length: cardLevelCap(card, data) }, (_, i) => statsAt(card, data, i + 1, curve))
const master = rows(nico)
const draft = {
  mode: 'manual', curve: 1, levels: [1, 51, 80, 100, 500],
  edits: { 'custom.1.2': '4000', 'custom.51.2': '5000', 'manual.26.2': '4600' },
}
const evaluate = (base, d) => buildGrowth(base, d.levels, cellEdits(d))

test('untouched modes preserve exact growth through each cap and both limit curves', () => {
  for (const no of [1, 127, 379]) {
    const card = data.cards.find(c => c.no === no)
    const defaults = fresh(card)
    assert.equal(defaults.levels.at(-1), ({ 1: 40, 127: 500, 379: 1 })[no])
    for (const curve of no === 127 ? [1, 2] : [1]) {
      const base = rows(card, curve)
      const result = evaluate(base, defaults)
      assert.deepEqual(result.custom, base)
      assert.deepEqual(result.manual, base)
      if (no === 127) assert.equal(result.manual[499][2], curve === 1 ? 17700 : 13650)
    }
  }
})

test('interpolate only adjacent segments and the edited stat, then override one level', () => {
  const { original, custom, manual } = evaluate(master, draft)
  assert.equal(original[25][2], 4135)
  assert.equal(custom[25][2], 4500)
  assert.equal(custom[26][2], 4520)
  assert.equal(custom[51][2], 4998)
  assert.deepEqual(custom.slice(79), master.slice(79))
  for (let i = 0; i < master.length; i++) {
    for (const col of [0, 1, 3]) assert.equal(custom[i][col], master[i][col])
    if (i !== 25) assert.deepEqual(manual[i], custom[i])
  }
  assert.equal(manual[25][2], 4600)
  assert.deepEqual(master, rows(nico))
  const shifted = previewEdits(nico, data, { 'stat.1': 4440, 'stat.2': 5350 })
  const next = evaluate(rows(shifted.card, 2), draft)
  assert.equal(next.custom[25][1], master[25][1] + 100)
  assert.equal(next.manual[25][2], 4600)
  assert.equal(next.manual[499][2], 13750)
})

test('range operations compose on the current values and reset to the inherited curve', () => {
  const { manual, custom } = evaluate(master, draft)
  const apply = (op, amount) => applyRange(draft.edits, manual, custom, 2, 25, 27, op, amount)
  assert.deepEqual(apply('add', 100), {
    ...draft.edits, 'manual.25.2': '4580', 'manual.26.2': '4700', 'manual.27.2': '4620',
  })
  assert.equal(apply('percent', 110)['manual.26.2'], '5060')
  const reset = { 'custom.1.2': '4000', 'custom.51.2': '5000' }
  assert.deepEqual(apply('linear'), reset)
  assert.deepEqual(apply('reset'), reset)
  assert.equal(apply('add', -4490), null)
  assert.equal(apply('percent', 0), null)
  assert.equal(apply('add', NaN), null)
  for (const [start, end] of [[0, 1], [2, 1], [3.5, 5], [1, 501], [5, 5]]) {
    assert.equal(applyRange(draft.edits, manual, custom, 2, start, end, 'linear', 0), null)
  }
  assert.equal(applyRange({}, manual, custom, 2, 25, 27, 'add', -4520), null)
  assert.equal(draft.edits['manual.26.2'], '4600')
})

test('save and restore every mode and support drafts without growth settings', () => {
  const store = { setItem: (_, s) => { store.raw = s }, getItem: () => store.raw, removeItem: () => { store.raw = null } }
  const fields = editableFields(nico, data)
  writeDraft(store, nico.id, { 'stat.2': 5325 })
  assert.deepEqual(restoreGrowth(readDraft(store, nico.id, fields).growth, fresh(nico)), fresh(nico))
  for (const mode of ['original', 'custom', 'manual']) {
    const snapshot = { ...draft, mode, curve: 2 }
    writeDraft(store, nico.id, {}, snapshot)
    assert.deepEqual(restoreGrowth(readDraft(store, nico.id, fields).growth, fresh(nico)), snapshot)
  }
  writeDraft(store, nico.id, {})
  assert.equal(store.raw, null)
})

test('reject malformed drafts, invalid cells and out-of-bounds levels', () => {
  for (const patch of [
    { mode: 'constructor' }, { curve: 3 }, { levels: [1, 3, 3, 500] }, { levels: [0, 500] },
    { levels: [1, 100] }, { edits: { 'manual.501.0': '1' } }, { edits: { 'custom.26.2': '32' } },
    { edits: { 'manual.1.4': '1' } }, { edits: { 'manual.1.3': 22 } },
  ]) assert.throws(() => restoreGrowth({ ...draft, ...patch }, fresh(nico)))
  for (const value of ['', '0', '-1', '2.5', '1e2', '2147483648']) {
    const bad = { ...draft, edits: { 'manual.26.2': value } }
    assert.equal(cellEdits(bad)[0].value, null)
    assert.throws(() => restoreGrowth(bad, fresh(nico)))
    assert.deepEqual(evaluate(master, bad).manual[25], master[25])
  }
  const fixed = defaultGrowth([1], 1)
  assert.throws(() => restoreGrowth({ ...fixed, edits: { 'manual.1.0': '3' } }, fixed))
})
