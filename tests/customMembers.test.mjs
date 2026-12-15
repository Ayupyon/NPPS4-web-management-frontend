import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom',
})
const { customCard, growthBase, newMember, activeSlot, starCount, defaults, payload, imagePrefix } =
  await vite.ssrLoadModule('/src/members/custom.ts')
const { createLibrary } = await vite.ssrLoadModule('/src/members/skillTemplates.ts')
const { buildIndex } = await vite.ssrLoadModule('/src/members/search.ts')
const { previewEdits, editableFields, evaluateEdits } = await vite.ssrLoadModule('/src/members/editor.ts')
await vite.close()
const data = JSON.parse(readFileSync(new URL('../src/members/catalog-59.4.json', import.meta.url), 'utf8'))

test('the name picker covers every role ID and groups all versions by character', () => {
  const index = buildIndex(data)
  const allIds = Object.keys(data.people)
  assert.equal(allIds.length, 286)
  assert.deepEqual(index.options.who.map(o => o.id), allIds)
  const grouped = index.groups.flatMap(g => g.members.flatMap(m => m.ids))
  assert.deepEqual(grouped.sort((a,b) => +a - +b), allIds)
  const muse = index.groups.find(g => g.name === "μ's")
  assert.equal(muse.members.length, 9)
  assert.ok(muse.members.some(m => m.search.includes('小鸟')))
  for (const text of index.texts) {
    assert.ok(allIds.every(id => text.person(+id).trim().length > 0))
  }
})

test('all 15 combinations select a normal growth base with the appropriate level cap', () => {
  for (const [i, rarity] of ['N','R','SR','SSR','UR'].entries()) {
    assert.equal(starCount(rarity), i + 1)
    for (const color of ['Smile','Pure','Cool']) {
      const base = growthBase(data,rarity,color)
      assert.equal(base.rank,1)
      assert.equal(defaults(data,base).levels.at(-1), [40,60,80,90,500][i])
    }
  }
  assert.throws(() => growthBase(data,'UR','All'))
})

test('a skill template and leader use isolated values without original identity or sync', () => {
  const form = { ...newMember(data), lead:112, bonusTag:4, bonusColor:2, sid:29 }
  const base = growthBase(data,form.rarity,form.color)
  const baseline = structuredClone(base)
  const before = structuredClone(data.skillLevels[form.sid])
  const unit = customCard(base, form)
  assert.equal(unit.id,0)
  assert.equal(unit.sid,null)
  const { card } = createLibrary(data).resolve(unit,form.sid)
  const result = evaluateEdits(editableFields(card,data), {'stat.0':'9','skill.8.2':'88', rate:'12','extra.0':'5'})
  assert.equal(result.invalid.size,0)
  const preview = previewEdits(card,data,result.changes)
  assert.equal(preview.card.rate,12)
  assert.deepEqual(preview.card.extra,[[4,2,5]])
  assert.equal(preview.card.stats.at(-1)[1],9)
  assert.equal(preview.data.skillLevels[29][7][2],88)
  assert.deepEqual(data.skillLevels[29],before)
  assert.deepEqual(base,baseline)
})

test('plain images and remote digests remain distinct from visual badges and other states', () => {
  const form = newMember(data)
  form.art.main = imagePrefix + 'YWJj'
  assert.equal(activeSlot(form,true),'main')
  form.art.awakened = 'a'.repeat(64)
  assert.equal(activeSlot(form,true),'awakened')
  assert.equal(activeSlot(form,false),'main')
  assert.deepEqual(payload(form,{}).art,{ main:'YWJj', awakened:'a'.repeat(64) })
  form.awakenedOnly = true
  assert.deepEqual(payload(form,{}).art,{ main:'YWJj' })
  assert.equal(form.art.main,imagePrefix + 'YWJj')
})
