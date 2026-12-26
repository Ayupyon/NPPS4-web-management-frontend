import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  cardLevelCap, defaultFilters, directKey, kindOrder, labels, languages, leaderText, matches, normalize,
  pageNumbers, pairAliases, searchablePickers, skillAt, sortCards, specialGroupByTag, specialGroups, statsAt, words,
} from '../src/members/catalog.ts'

const data = JSON.parse(readFileSync(new URL('./fixtures/memberCatalogFixture.json', import.meta.url), 'utf8'))
const cards = data.cards
const byNo = new Map(cards.map(c => [c.no, c]))
const byId = new Map(cards.map(c => [c.id, c]))
const nico = byNo.get(127)

test('59.4 preserves both numbering systems, the four default kinds and subgroup provenance', () => {
  assert.equal(byNo.size, cards.length)
  assert.equal(byId.size, cards.length)
  assert.equal(byNo.get(3881).id, 3989)
  assert.ok(cards.some(c => defaultFilters().kind.includes(String(c.kind))))
  for (const source of ['原始标签', '补充分类', '无适用小队']) {
    assert.ok(cards.some(c => c.subSource === source))
  }
  assert.equal(data.zh.titles[nico.id], '炎夏的聚焦点☆')
  assert.equal(nico.title, '真夏の熱視線☆')
  assert.equal(nico.en, 'Summer Glances')
})

test('kind order separates the default four from special cards without a usage filter', () => {
  assert.deepEqual(kindOrder, ['1', '2', '3', '5', '4', '6', '7'])
  assert.deepEqual(kindOrder.slice(0, 4), defaultFilters().kind)
  assert.ok(!('usage' in labels))
  const special = cards.filter(c => kindOrder.slice(4).includes(String(c.kind)))
  assert.ok(special.length > 0)
  assert.deepEqual(special, cards.filter(c => c.usage === '辅助/特殊'))
})

test('grades combine with teams and only the extra leader picker has skill search', () => {
  const skills = ['trigger', 'effect', 'lead', 'bonus', 'sid', 'lid', 'rate', 'threshold']
  assert.deepEqual(skills.filter(key => searchablePickers.has(key)), ['bonus'])
  assert.ok(!searchablePickers.has('year'))
  const criteria = [['kind', defaultFilters().kind], ['team', ["μ's"]], ['year', ['3年生']]]
  const selected = cards.filter(card => matches({
    card, fields: { team: [card.team], year: [card.year || '无年级'], kind: [String(card.kind)] },
  }, criteria, []))
  assert.ok(selected.includes(nico))
  assert.ok(selected.every(c => c.team === "μ's" && c.year === '3年生'))
})

test('special groups cover all 97 groups and map pair aliases identically', () => {
  assert.equal(labels.tag, '特殊分组')
  assert.deepEqual(Object.keys(specialGroups), ['成员组合', '歌曲组合', '联动作品', '特殊身份'])
  assert.ok(!searchablePickers.has('subSource'))
  const hidden = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 14, 22, 41, 49, 60, 61, 69, 143, 1000, 1001, 1002, 2000, 3008]
  for (const id of hidden) assert.ok(!specialGroupByTag.has(String(id)))
  const idsFor = id => cards.filter(c => id ? c.tag.includes(id) : !c.tag.length).map(c => c.id)
  assert.equal(Object.values(specialGroups).flat().length, 97)
  assert.ok(idsFor(0).length > 0)
  assert.ok(idsFor(24).length > 0)
  assert.ok(idsFor(37).length > 0)
  for (const [id, alias] of Object.entries(pairAliases)) {
    assert.ok(specialGroupByTag.has(id))
    assert.ok(!specialGroupByTag.has(String(alias)))
    assert.deepEqual(idsFor(+id), idsFor(alias))
  }
})

test('numeric searches distinguish album numbers from internal IDs', () => {
  for (const q of ['127', '#127', 'No.127', 'Ｎｏ．１２７', 'ID:132', 'unit_id:132']) {
    const { internal, value } = directKey(q)
    assert.equal((internal ? byId : byNo).get(value), nico)
  }
  assert.equal(directKey('技能:58'), null)
  assert.equal(directKey('Nico 127'), null)
})

test('search combines terms across languages, exact skill IDs and OR choices within a facet', () => {
  const item = {
    card: nico, fields: { sub: ['BiBi'], color: ['Pure'] }, paired: true,
    search: normalize("μ's 矢澤にこ Nico Yazawa 8月編(水着) 前半"),
  }
  const criteria = [['sub', ['BiBi']], ['color', ['Cool', 'Pure']]]
  assert.ok(matches(item, criteria, words('muse Nico 8月篇(泳装) 合卡 技能:58 leader:40')))
  assert.ok(!matches(item, criteria, words('skill:5')))
  assert.ok(!matches(item, [['sub', ['AZALEA']]], []))
  assert.ok(!matches({ ...item, paired: false }, [], words('pair')))
  assert.ok(!matches(item, [['color', []]], []))
})

test('pagination keeps both three-page edges across 24/48/96 page sizes for 3,828 cards', () => {
  assert.deepEqual(pageNumbers(1, Math.ceil(3828 / 24)), [1, 2, 3, 0, 158, 159, 160])
  assert.deepEqual(pageNumbers(80, Math.ceil(3828 / 24)), [1, 2, 3, 0, 79, 80, 81, 0, 158, 159, 160])
  assert.deepEqual(pageNumbers(1, Math.ceil(3828 / 48)), [1, 2, 3, 0, 78, 79, 80])
  assert.deepEqual(pageNumbers(1, Math.ceil(3828 / 96)), [1, 2, 3, 0, 38, 39, 40])
  assert.deepEqual(pageNumbers(3, 5), [1, 2, 3, 4, 5])
  assert.deepEqual(pageNumbers(1, 0), [])
  const regular = cards.filter(c => defaultFilters().kind.includes(String(c.kind)))
  assert.ok(regular.sort(sortCards(0, -1))[0].no >= 3881)
})

test('paired art keeps the actual left/right order at each rank', () => {
  for (const views of data.duos) {
    for (const id of views[0].ids) assert.ok(byId.has(id))
  }
  const views = no => data.duos.find(group => group[0].ids.includes(byNo.get(no).id))
  assert.deepEqual(views(145)[0].ids, [...views(145)[1].ids].reverse())
  assert.equal(views(2220).length, 1)
  assert.equal(byNo.get(3881).rank, 2)
})

test('original leader descriptions interpolate both base and extra effects', () => {
  assert.equal(leaderText(byNo.get(203), data, 'zh-CN'), '以清纯属性的12%提高洒脱属性＋3年级生的社员进一步将洒脱提升6%')
  for (const card of cards) for (const lang of languages) {
    assert.doesNotMatch(leaderText(card, data, lang), /undefined|%s|{{/)
  }
})

test('level previews use exact master rows and reject unsupported levels', () => {
  assert.deepEqual(statsAt(nico, data, 80), [4, 4040, 4950, 3900])
  assert.deepEqual(statsAt(nico, data, 81), [5, 4050, 4960, 3910])
  assert.deepEqual(statsAt(nico, data, 126), [5, 4762, 5672, 4622])
  assert.deepEqual(statsAt(nico, data, 500), [5, 16790, 17700, 16650])
  assert.deepEqual(statsAt(nico, data, 500, 2), [5, 12740, 13650, 12600])
  assert.deepEqual(skillAt(nico, data, 16), [25, 71, 0, 19.2, null, 22000])
  for (const n of [0, 1.5, 501]) assert.equal(statsAt(nico, data, n), null)
  for (const n of [0, 1.5, 17]) assert.equal(skillAt(nico, data, n), null)
  for (const c of cards) {
    assert.equal(statsAt(c, data, cardLevelCap(c, data) + 1), null)
    assert.equal(skillAt(c, data, c.sid ? data.skillLevels[c.sid].length + 1 : 1), null)
  }
})
