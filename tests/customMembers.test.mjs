import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom',
})
const { customCard, growthBase, newMember, activeSlot, starCount, defaults, payload, imagePrefix, kindProfile, planPreset } =
  await vite.ssrLoadModule('/src/members/custom.ts')
const { createLibrary } = await vite.ssrLoadModule('/src/members/skillTemplates.ts')
const { keepAwakenedArt, cardLayers } = await vite.ssrLoadModule('/src/members/custom.ts')
const { centered, pan, sourceRect } = await vite.ssrLoadModule('/src/members/customCrop.ts')
const { buildIndex } = await vite.ssrLoadModule('/src/members/search.ts')
const { previewEdits, editableFields, evaluateEdits } = await vite.ssrLoadModule('/src/members/editor.ts')
await vite.close()
const data = JSON.parse(readFileSync(new URL('../src/members/catalog-59.4.json', import.meta.url), 'utf8'))

test('native overlays have matching size, rarity and attribute with or without artwork', () => {
  const assets = new Set()
  for (const rarity of ['N','R','SR','SSR','UR']) {
    for (const color of ['Smile','Pure','Cool','All']) {
      const basic = cardLayers(rarity,color,false)
      assert.equal(basic[0], 'r_' + color.toLowerCase() + '_' + rarity)
      assert.deepEqual(cardLayers(rarity,color,true), ['ev_01',...basic])
      for (const name of cardLayers(rarity,color,true)) assets.add(name)
    }
  }
  assert.equal(assets.size,37)
  for (const name of assets) {
    const png = readFileSync(new URL('../src/members/card-frames/' + name + '.png', import.meta.url))
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)], [512,720])
  }
})

test('free crop covers the card with bounded, resolution-independent pans', () => {
  const crop = centered()
  assert.deepEqual(sourceRect(1024,720,crop), { x:256, y:0, width:512, height:720 })
  assert.deepEqual(sourceRect(512,1440,crop), { x:0, y:360, width:512, height:720 })
  assert.deepEqual(pan(crop,1024,720,1,-1), { ...crop, x:0 })
  assert.deepEqual(pan(crop,512,1440,1,-2), { ...crop, y:1 })
  const moved = pan({ ...crop, zoom:200 },512,720,-.25,.5)
  assert.deepEqual(sourceRect(512,720,moved), { x:192, y:0, width:256, height:360 })
  for (const [w,h] of [[1,1],[16384,1],[1,16384],[3167,300],[3024,4032],[12000,6000]]) {
    for (const zoom of [100,137,500]) {
      const frame = pan({ ...crop, zoom },w,h,200,-200)
      const rect = sourceRect(w,h,frame)
      assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= w && rect.y + rect.height <= h)
      assert.ok(Math.abs(rect.width / rect.height - 512 / 720) < 1e-10)
    }
  }
})

test('frames follow the correct source and publishing does not overwrite draft framing', () => {
  const form = newMember(data)
  const frame = { ...centered(), x:0.2, zoom:150, rendered:'a'.repeat(64) }
  form.art = { main:'a'.repeat(64), awakened:'b'.repeat(64) }
  form.frames = { main:{ mode:'fixed' }, awakened:frame }
  const next = planPreset(data,form,{},5,'UR','Smile').next
  keepAwakenedArt(next,imagePrefix+'YWJj')
  assert.deepEqual(next.frames, { main:{ ...centered(), x:.2, zoom:150 } })
  assert.equal(next.art.main,imagePrefix+'YWJj')
  assert.equal(form.frames.awakened.rendered,'a'.repeat(64))
  const result = payload(next,{})
  result.frames.main.rendered = 'rendered'
  assert.equal(next.frames.main.rendered,undefined)
  form.awakenedOnly = true
  assert.deepEqual(payload(form,{}).frames, { main:{ mode:'fixed' } })
})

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

test('all kind presets follow 59.4 rank distributions and the matching template', () => {
  const library = createLibrary(data)
  let combinations = 0
  for (const [kind, count, awake, locked, initial] of [
    [1,1599,134,false,false], [2,611,112,false,false], [3,700,648,false,true], [5,918,918,true,true],
    [4,83,0,true,false], [6,18,18,true,true], [7,74,0,true,false],
  ]) {
    const cards = data.cards.filter(c => c.kind === kind)
    const profile = kindProfile(data,kind)
    assert.equal(cards.length,count)
    assert.equal(cards.filter(c => c.rank === 2).length,awake)
    assert.equal(profile.locked,locked)
    assert.equal(profile.awakenedOnly,initial)
    for (const rarity of profile.rarities) for (const color of profile.colors(rarity)) {
      combinations++
      const f = newMember(data,kind,rarity,color)
      const base = growthBase(data,rarity,color,kind)
      assert.equal(f.baseId,base.id)
      const card = customCard(base,f)
      assert.equal(card.kind,kind)
      assert.equal(card.rank,initial ? 2 : 1)
      const unit = library.resolve(card, f.sid).card
      const preview = previewEdits(unit,data,f.changes)
      assert.equal(preview.card.lead,base.lead)
      assert.equal(preview.card.rate,base.rate)
      assert.deepEqual(preview.card.extra,base.extra)
      assert.equal(preview.card.sid,base.sid)
      assert.equal(f.growth.levels.at(-1) === 1,[4,6,7].includes(kind))
    }
  }
  assert.equal(combinations,67)
  assert.equal(newMember(data,5,'R','All').rarity,'UR')
  assert.equal(newMember(data,7,'R','All').color,'Smile')
  assert.equal(newMember(data,4,'UR','All').sid,500)
})

test('switching kinds protects source artwork, growth and incompatible skill edits until confirmed', () => {
  const f = newMember(data,2)
  f.art = {main:'one',awakened:'two'}
  f.name = 'Test'
  f.growth.mode = 'manual'
  f.growth.edits['manual.500.1'] = '14500'
  const values = { 'skill.1.1':'65', 'stat.0':'8',rate:'12' }
  const box = planPreset(data,f,values,5,'UR','Smile')
  assert.equal(box.next.awakenedOnly,true)
  assert.equal(box.dropArt,true)
  assert.equal(box.dropValues,false)
  assert.equal(box.next.sid,f.sid)
  assert.deepEqual(box.next.growth,f.growth)
  assert.deepEqual(box.values,values)
  const rival = planPreset(data,f,values,7,'UR','Smile')
  assert.equal(rival.next.name,'Test')
  assert.equal(rival.dropArt,true)
  assert.equal(rival.dropValues,true)
  assert.deepEqual(rival.next.growth.levels,[1])
  assert.equal(rival.next.lead,0)
  assert.equal(rival.next.sid,0)
  assert.deepEqual(rival.values,{})
  assert.deepEqual(f.art,{main:'one',awakened:'two'})
  assert.equal(f.growth.edits['manual.500.1'],'14500')
  assert.equal(f.kind,2)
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
