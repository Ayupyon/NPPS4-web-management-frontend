import { cardLevelCap, rarities, type Card, type Catalog } from './catalog'
import { defaultGrowth, type GrowthDraft } from './growth'
import type { Changes } from './editor'

export type Slot = 'main' | 'awakened'
export interface CustomMember {
  name: string
  title: string
  rarity: string
  color: string
  awakenedOnly: boolean
  art: Partial<Record<Slot, string>>
  baseId: number
  growth: GrowthDraft
  sid: number
  skillName: string
  lead: number
  bonusTag: number
  bonusColor: number
  changes: Changes
}

export const starCount = (rarity: string) => rarities.indexOf(rarity) + 1
export const imagePrefix = 'data:image/png;base64,'
export const activeSlot = (member: CustomMember, awake: boolean): Slot =>
  awake && !member.awakenedOnly && member.art.awakened ? 'awakened' : 'main'

// The same deterministic order is exported to units/custom-rules.json.
export function growthBase(data: Catalog, rarity: string, color: string) {
  const card = data.cards.find(c => c.rarity === rarity && c.color === color && c.kind === 1 && c.rank === 1)
  if (!card) throw new Error('Unknown growth base')
  return card
}

export function defaults(data: Catalog, base: Card) {
  return defaultGrowth(base.stats.map(row => row[0]), cardLevelCap(base, data))
}

export function newMember(data: Catalog): CustomMember {
  const base = growthBase(data, 'UR', 'Smile')
  return {
    name: '', title: '', rarity: base.rarity, color: base.color, awakenedOnly: false, art: {},
    baseId: base.id, growth: defaults(data, base), sid: 0, skillName: '', lead: 0,
    bonusTag: 0, bonusColor: 1, changes: {},
  }
}

export function customCard(base: Card, form: CustomMember): Card {
  // Templates supply offsets and baseline stats only. Never reuse a catalog identity or skill group.
  return {
    ...base, id: 0, no: 0, who: 0, name: form.name, title: form.title, rank: form.awakenedOnly ? 2 : 1,
    sid: null, skill: '', trigger: 0, effect: -1, skillCap: 0, lid: null, lead: form.lead, rate: 0,
    extra: form.lead && form.bonusTag ? [[form.bonusTag, form.bonusColor, 0]] : [],
    icon: '', art: [0, 0], tag: [], album: [], team: '', sub: '', year: '', en: null,
  }
}

export function payload(form: CustomMember, changes: Changes): CustomMember {
  const art = { ...form.art }
  if (form.awakenedOnly) delete art.awakened
  for (const slot of ['main', 'awakened'] as const) {
    const image = art[slot]
    if (image?.startsWith(imagePrefix)) art[slot] = image.slice(imagePrefix.length)
  }
  return {
    ...form, name: form.name.trim(), title: form.title.trim(), art, changes,
    skillName: form.sid ? form.skillName.trim() : '', bonusTag: form.lead ? form.bonusTag : 0,
  }
}
