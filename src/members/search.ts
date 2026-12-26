import { markRaw, reactive } from 'vue'
import { listUnits, unitDetail, type FacetCounts, type UnitDetail, type UnitPage, type UnitQuery } from '../api/catalog'
import { aliases } from './aliases'
import {
  colors, kindOrder, kinds, labels, languages, normalize, pairAliases,
  rarities, searchablePickers, specialGroupByTag, teams,
} from './catalog'
import type { Card, Catalog, Facet, PairArt } from './catalog'
import taxonomy from './taxonomy.json'
import { textFor, type MemberText } from './text'

export interface MemberOption { id: string; search: string; count: number }
export interface Role { card: Card; ids: string[]; search: string; count: number; group: string }
export interface MemberGroup { name: string; members: Role[] }

// Names, tags and sets for client 59.4 are fixed. Translations and tables come from the Admin API.
type Taxonomy = typeof taxonomy
const roleCards = taxonomy.roles as unknown as Record<string, Taxonomy['roles'][keyof Taxonomy['roles']]>

// Merge only complementary halves within the same group and Japanese base name.
function albumGroups(series: Catalog['series']) {
  const halves = new Map<string, string[]>()
  for (const [id, [name, group]] of Object.entries(series)) {
    const base = name.replace(/\s*(前半|後半)$/, '').trim()
    if (name === base) continue
    const key = group + '|' + base
    const ids = halves.get(key) ?? []
    ids.push(id)
    halves.set(key, ids)
  }
  const whole = new Map<string, string>()
  for (const ids of halves.values()) {
    if (ids.length === 2 && ['前半', '後半'].every(half => ids.some(id => series[+id][0].endsWith(half)))) {
      ids.forEach(id => whole.set(id, 's' + ids[0]))
    }
  }
  return whole
}

export interface Dictionary {
  zh: Catalog['zh']
  en: Catalog['en']
  centers: Catalog['centers']
}

export function createIndex(dictionary: Dictionary, facets: FacetCounts) {
  const data: Catalog = markRaw({
    cards: [], people: taxonomy.people as unknown as Catalog['people'], tags: taxonomy.tags,
    series: taxonomy.series as unknown as Catalog['series'], duos: [],
    growth: {}, limitGrowth: {}, skillLevels: {}, baselines: new Map(), ...dictionary,
  })
  const texts: MemberText[] = markRaw(languages.map(lang => textFor(data, lang)))
  const aliasesByName = new Map(
    Object.entries(aliases).flatMap(([id, value]) => data.people[+id] ? [[data.people[+id][0], value]] : []),
  )
  const whole = albumGroups(data.series)
  const keys = Object.keys(labels) as Facet[]
  const ordering: Partial<Record<Facet, string[]>> = {
    rarity: rarities, color: colors, team: teams, kind: kindOrder, year: ['1年生','2年生','3年生','无年级'],
    subSource: ['原始标签','补充分类','无适用小队'],
    sub: ['Printemps','lily white','BiBi','CYaRon！','AZALEA','Guilty Kiss','DiverDiva','A・ZU・NA','QU4RTZ',
      'R3BIRTH','CatChu!','KALEIDOSCORE','5yncri5e!','无小队标签'],
    album: ['0', ...Object.keys(data.series).flatMap(id => whole.get(id) === 's' + id ? ['s' + id, id] : [id])],
    who: Object.keys(roleCards).sort((a, b) => +a - +b),
  }
  const options = {} as Record<Facet, MemberOption[]>
  for (const key of keys) {
    const counted = Object.keys(facets[key] ?? {})
    const ids = ordering[key] || counted.sort((a, b) => Number(a) - Number(b))
    const choices = key === 'tag' ? [...specialGroupByTag.keys()] : [...new Set([...ids, ...counted])]
    options[key] = choices.map(id => {
      const terms = searchablePickers.has(key) ? [id, ...texts.map(l => l.option(key, id))] : []
      if (key === 'tag') {
        const alias = pairAliases[+id]
        terms.push(...texts.map(l => l.t(specialGroupByTag.get(id)!)))
        if (alias) terms.push(String(alias), ...texts.map(l => l.tag(alias)))
      }
      if (key === 'who') {
        const person = data.people[+id]
        if (person) terms.push(aliasesByName.get(person[0]) || '', person[2])
      }
      return { id, search: normalize(terms.join('|')), count: facets[key]?.[id] ?? 0 }
    })
  }
  const groups: MemberGroup[] = [...teams.slice(0, 4), 'A-RISE', 'Saint Snow', 'Sunny Passion', '转入生', '整团卡', kinds[4], kinds[7], '其他']
    .map(name => ({ name, members: [] }))
  const roles = new Map<string, Role>()
  for (const opt of options.who) {
    const entry = roleCards[opt.id]
    const card = (entry?.card ?? {
      id: 1000001, no: 0, who: Number(opt.id), name: '', color: 'Smile', kind: 1, rarity: 'UR', team: '其他',
    }) as unknown as Card
    const groupName = entry?.group ?? '其他'
    const group = groups.find(g => g.name === groupName)!
    let role = entry ? group.members.find(m => m.card.name === card.name) : undefined
    if (!role) {
      const terms = texts.flatMap(l => [l.t(group.name), l.name(card), opt.id])
      const person = data.people[card.who]
      if (person) terms.push(aliasesByName.get(card.name) || '', person[2])
      role = { card, group: group.name, ids: [], search: normalize(terms.join('|')), count: 0 }
      group.members.push(role)
    }
    role.ids.push(opt.id)
    role.count += opt.count
    roles.set(opt.id, role)
  }
  return reactive({
    data, texts, options, groups, roles,
    byId: new Map<number, Card>(), byNo: new Map<number, Card>(), pairs: new Map<number, PairArt[]>(),
    details: new Map<number, UnitDetail>(),
  })
}

export type MemberIndex = ReturnType<typeof createIndex>

/** Keep summaries current. A list response always carries the effective card, so it replaces a cached copy. */
export function remember(index: MemberIndex, cards: Card[]) {
  for (const card of cards) {
    const known = index.byId.get(card.id)
    index.byId.set(card.id, card)
    index.byNo.set(card.no, card)
    const list = index.data.cards
    if (known) list[list.indexOf(known)] = card
    else list.push(card)
  }
}

/** Update facet option counts from a global (unfiltered) response. */
export function applyCounts(index: MemberIndex, facets: FacetCounts) {
  for (const [key, options] of Object.entries(index.options) as [Facet, MemberOption[]][]) {
    for (const option of options) option.count = facets[key]?.[option.id] ?? 0
  }
  for (const role of index.roles.values()) role.count = 0
  for (const option of index.options.who) {
    const role = index.roles.get(option.id)
    if (role) role.count += option.count
  }
}

export async function loadIndex(signal?: AbortSignal) {
  const [all, detail] = await Promise.all([
    listUnits({ filters: { kind: kindOrder }, page_size: 24 }, signal),
    unitDetail(1, signal).catch(async error => {
      if (signal?.aborted) throw error
      const first = await listUnits({ page_size: 24 }, signal)
      return unitDetail(first.items[0]?.id ?? 1, signal)
    }),
  ])
  const translations = detail.translations as unknown as Pick<Catalog, 'zh' | 'en'>
  const index = createIndex({ zh: translations.zh, en: translations.en, centers: detail.centers as unknown as Catalog['centers'] }, all.facets)
  remember(index, all.items)
  fillTables(index, detail)
  return index
}

/** Register growth, limit curves and skill levels that a detail response carries. */
export function fillTables(index: MemberIndex, detail: UnitDetail) {
  const { data } = index
  const baseline = detail.original
  if (detail.growth) {
    data.growth[detail.card.pattern] = detail.growth
  }
  if (baseline?.growth) {
    data.growth[baseline.card.pattern] = baseline.growth
  }
  for (const [curve, rows] of Object.entries(detail.limit_growth ?? {})) data.limitGrowth[+curve] = rows
  if (detail.skill_levels && detail.card.sid) {
    data.skillLevels[detail.card.sid] = detail.skill_levels
  }
  if (baseline?.skill_levels && baseline.card.sid) {
    data.skillLevels[baseline.card.sid] = baseline.skill_levels
  }
  for (const views of detail.pairs.length ? [detail.pairs] : []) {
    for (const id of views[0].ids) index.pairs.set(id, views)
  }
}

export type { UnitPage, UnitQuery }
