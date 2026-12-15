import { aliases } from './aliases'
import {
  colors, effects, kindOrder, kinds, labels, languages, normalize, pairAliases,
  rarities, searchablePickers, specialGroupByTag, teams, triggers,
} from './catalog'
import type { Card, Catalog, Facet, IndexEntry, PairArt } from './catalog'
import { textFor } from './text'

export interface MemberOption { id: string; search: string; count: number }
export interface Role { card: Card; ids: string[]; search: string; count: number; group: string }

function groupName(c: Card) {
  if (c.team !== '其他' && c.name === c.team) return '整团卡'
  if (c.subTeam || c.team !== '其他') return c.subTeam || c.team
  if (c.tag.includes(12)) return 'A-RISE'
  if (c.tag.includes(13)) return 'Saint Snow'
  if (c.tag.includes(146)) return 'Sunny Passion'
  if (c.tag.includes(50)) return '转入生'
  return [4, 7].includes(c.kind) ? kinds[c.kind] : '其他'
}

// Merge only complementary halves within the same group and Japanese base name.
function albumGroups(data: Catalog) {
  const halves = new Map<string, string[]>()
  for (const [id, [name, group]] of Object.entries(data.series)) {
    const base = name.replace(/\s*(前半|後半)$/, '').trim()
    if (name === base) continue
    const key = group + '|' + base
    const ids = halves.get(key) ?? []
    ids.push(id)
    halves.set(key, ids)
  }
  const whole = new Map<string, string>()
  for (const ids of halves.values()) {
    if (ids.length === 2 && ['前半', '後半'].every(half => ids.some(id => data.series[+id][0].endsWith(half)))) {
      ids.forEach(id => whole.set(id, 's' + ids[0]))
    }
  }
  return whole
}

export function buildIndex(data: Catalog) {
  const texts = languages.map(lang => textFor(data, lang))
  const byNo = new Map(data.cards.map(c => [c.no, c]))
  const byId = new Map(data.cards.map(c => [c.id, c]))
  const pairs = new Map<number, PairArt[]>()
  for (const views of data.duos) for (const id of views[0].ids) pairs.set(id, views)
  const aliasesByName = new Map(Object.entries(aliases).map(([id, value]) => [data.people[+id][0], value]))
  const whole = albumGroups(data)
  const keys = Object.keys(labels) as Facet[]
  const counts = new Map<Facet, Map<string, number>>(keys.map(k => [k, new Map()]))
  const portraits = new Map<number, Card>()
  const entries = data.cards.map((c): IndexEntry => {
    if (!portraits.has(c.who) || portraits.get(c.who)!.no < c.no) portraits.set(c.who, c)
    const sets = c.album.map(String)
    const fields: IndexEntry['fields'] = {
      who: [String(c.who)], rarity: [c.rarity], color: [c.color], team: [c.team], sub: [c.sub || '无小队标签'],
      subSource: [c.subSource], year: [c.year || '无年级'], kind: [String(c.kind)],
      tag: c.tag.length ? c.tag.map(String) : ['0'], bonus: c.extra.length ? c.extra.map(e => String(e[0])) : ['0'],
      album: sets.length ? [...new Set(sets.flatMap(id => [id, whole.get(id) || id]))] : ['0'],
      trigger: [String(c.trigger)], effect: [String(c.effect)], lead: [String(c.lead)],
      sid: c.sid ? [String(c.sid)] : [], lid: c.lid ? [String(c.lid)] : [], rate: c.rate ? [String(c.rate)] : [],
      threshold: c.trigger && c.sid ? [String(data.skillLevels[c.sid][0][0])] : [],
    }
    for (const key of keys) {
      const countsForKey = counts.get(key)!
      for (const v of fields[key]) countsForKey.set(v, (countsForKey.get(v) ?? 0) + 1)
    }
    const terms = [c.name, aliasesByName.get(c.name) || '', data.people[c.who][2], c.rarity, c.color]
    for (const l of texts) {
      terms.push(l.name(c), l.title(c), l.skill(c), l.leaderName(c), l.t(c.team), l.t(c.sub), l.t(c.year),
        l.t(kinds[c.kind]), l.t(effects[c.effect]), l.t(triggers[c.trigger]), ...c.tag.map(l.tag), ...c.album.map(l.album))
    }
    return { card: c, fields, search: [...new Set(terms.filter(Boolean).map(normalize))].join('|'), paired: pairs.has(c.id) }
  })

  const ordering: Partial<Record<Facet, string[]>> = {
    rarity: rarities, color: colors, team: teams, kind: kindOrder, year: ['1年生','2年生','3年生','无年级'],
    subSource: ['原始标签','补充分类','无适用小队'],
    sub: ['Printemps','lily white','BiBi','CYaRon！','AZALEA','Guilty Kiss','DiverDiva','A・ZU・NA','QU4RTZ',
      'R3BIRTH','CatChu!','KALEIDOSCORE','5yncri5e!','无小队标签'],
    album: ['0', ...Object.keys(data.series).flatMap(id => whole.get(id) === 's' + id ? ['s' + id, id] : [id])],
  }
  const options = {} as Record<Facet, MemberOption[]>
  for (const key of keys) {
    const countsForKey = counts.get(key)!
    const ids = ordering[key] || [...countsForKey.keys()].sort((a, b) => Number(a) - Number(b))
    const choices = key === 'tag' ? [...specialGroupByTag.keys()] : [...new Set([...ids, ...countsForKey.keys()])]
    options[key] = choices.map(id => {
      const terms = searchablePickers.has(key) ? [id, ...texts.map(l => l.option(key, id))] : []
      if (key === 'tag') {
        const alias = pairAliases[+id]
        terms.push(...texts.map(l => l.t(specialGroupByTag.get(id)!)))
        if (alias) terms.push(String(alias), ...texts.map(l => l.tag(alias)))
      }
      if (key === 'who') terms.push(aliasesByName.get(data.people[+id][0]) || '', data.people[+id][2])
      return { id, search: normalize(terms.join('|')), count: countsForKey.get(id) || 0 }
    })
  }
  const groups = [...teams.slice(0, 4), 'A-RISE', 'Saint Snow', 'Sunny Passion', '转入生', '整团卡', kinds[4], kinds[7], '其他']
    .map(name => ({ name, members: [] as Role[] }))
  const roles = new Map<string, Role>()
  for (const opt of options.who) {
    const card = portraits.get(Number(opt.id))!
    const group = groups.find(g => g.name === groupName(card))!
    let role = group.members.find(m => m.card.name === card.name)
    if (!role) {
      const terms = texts.flatMap(l => [l.t(group.name), l.name(card)])
      terms.push(aliasesByName.get(card.name) || '', data.people[card.who][2])
      role = { card, group: group.name, ids: [], search: normalize(terms.join('|')), count: 0 }
      group.members.push(role)
    }
    role.ids.push(opt.id)
    role.count += opt.count
    roles.set(opt.id, role)
  }
  return { data, byNo, byId, pairs, texts, entries, options, groups, roles }
}
export type MemberIndex = ReturnType<typeof buildIndex>
