import { cardLevelCap, colors, rarities, type Card, type Catalog } from './catalog'
import { cellEdits, defaultGrowth, type GrowthDraft } from './growth'
import type { Changes } from './editor'
import type { Frame } from './customCrop'
import taxonomy from './taxonomy.json'

export type Slot = 'main' | 'awakened'
export interface CustomMember {
  name: string
  title: string
  kind: number
  rarity: string
  color: string
  awakenedOnly: boolean
  art: Partial<Record<Slot, string>>
  frames: Partial<Record<Slot, Frame>>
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
const frameColors: Record<string, number> = { Smile: 1, Pure: 2, Cool: 3, All: 9 }

// N and R use attribute ribbons. Higher rarities share a ribbon across attributes.
// The client's star sheets use two stars per tier, drawn as overlapping pairs.
export function cardLayers(rarity: string, color: string, awake: boolean) {
  const ribbon = rarity === 'N' || rarity === 'R' ? frameColors[color] : 4
  const stars = String(starCount(rarity) * 2).padStart(3, '0')
  const names = ['r_' + color.toLowerCase() + '_' + rarity, 's_' + stars, 'f_' + rarity + '_' + ribbon]
  if (awake) names.unshift('ev_01')
  return names
}

export const imagePrefix = 'data:image/png;base64,'
export const activeSlot = (member: CustomMember, awake: boolean): Slot =>
  awake && !member.awakenedOnly && member.art.awakened ? 'awakened' : 'main'

const staticProfiles = taxonomy.profiles as Record<string, {
  awakenedOnly: boolean; locked: boolean; rarities: string[]
  colors: Record<string, string[]>; skill: boolean; leader: boolean
}>
const staticBases = taxonomy.bases as Record<string, number>

// Initial rank is independent of the number of distinct artwork IDs.
export function kindProfile(data: Catalog, kind: number) {
  const staticProfile = staticProfiles[String(kind)]
  if (staticProfile) {
    return {
      awakenedOnly: staticProfile.awakenedOnly,
      locked: staticProfile.locked,
      rarities: [...staticProfile.rarities],
      colors: (rarity: string) => [...(staticProfile.colors[rarity] ?? [])],
      skill: staticProfile.skill,
      leader: staticProfile.leader,
    }
  }
  const cards = data.cards.filter(c => c.kind === kind)
  if (!cards.length) throw new Error('Unknown card kind')
  const awakened = cards.filter(c => c.rank === 2).length
  return {
    awakenedOnly: awakened > cards.length / 2,
    locked: awakened === 0 || awakened === cards.length,
    rarities: rarities.filter(r => cards.some(c => c.rarity === r)),
    colors: (rarity: string) => colors.filter(color => cards.some(c => c.rarity === rarity && c.color === color)),
    skill: cards.some(c => c.sid),
    leader: cards.some(c => c.lead),
  }
}

// The same deterministic order is exported to units/custom-rules.json.
export function growthBase(data: Catalog, rarity: string, color: string, kind = 1) {
  const baseId = staticBases[`${kind}|${rarity}|${color}`]
  if (baseId) {
    const baseline = data.baselines?.get(baseId)
    if (baseline) return baseline
    const loaded = data.cards.find(c => c.id === baseId)
    if (loaded) return loaded
  }
  const card = data.cards.find(c => c.rarity === rarity && c.color === color && c.kind === kind && (kind !== 1 || c.rank === 1))
  if (!card) throw new Error('Unknown growth base')
  return card
}

export function defaults(data: Catalog, base: Card) {
  return defaultGrowth(base.stats.map(row => row[0]), cardLevelCap(base, data))
}

export function newMember(data: Catalog, kind = 1, rarity = 'UR', color = 'Smile'): CustomMember {
  const profile = kindProfile(data, kind)
  if (!profile.rarities.includes(rarity)) rarity = 'UR'
  const available = profile.colors(rarity)
  if (!available.includes(color)) color = available[0]
  const base = growthBase(data, rarity, color, kind)
  const [tag, attr, rate] = base.extra[0] ?? [0, colors.indexOf(color) + 1, 0]
  const changes: Changes = {}
  if (base.rate) changes.rate = base.rate
  if (rate) changes['extra.0'] = rate
  return {
    name: '', title: '', kind, rarity, color, awakenedOnly: profile.awakenedOnly, art: {}, frames: {},
    baseId: base.id, growth: defaults(data, base), sid: base.sid ?? 0, skillName: '', lead: base.lead,
    bonusTag: tag, bonusColor: attr > 3 ? 1 : attr, changes,
  }
}

// Prepare a copy first. The caller can cancel before either edits or artwork are discarded.
export function planPreset(data: Catalog, form: CustomMember, edits: Record<string, string>,
  kind: number, rarity: string, color: string) {
  const before = newMember(data, form.kind, form.rarity, form.color)
  const next = newMember(data, kind, rarity, color)
  const profile = kindProfile(data, kind)
  const values: Record<string, string> = {}
  next.name = form.name
  next.title = form.title
  next.art = { ...form.art }
  next.frames = { ...form.frames }
  if (form.kind === kind && !profile.locked) next.awakenedOnly = form.awakenedOnly
  const single = next.awakenedOnly || profile.locked
  const dropArt = single && !!form.art.main && !!form.art.awakened
  const oldCap = before.growth.levels[before.growth.levels.length - 1]
  const cap = next.growth.levels[next.growth.levels.length - 1]
  const resetStats = form.kind !== kind && (oldCap === 1 || cap === 1)
  const cells = cellEdits(form.growth)
  let dropValues = resetStats && (cells.length > 0 || form.growth.levels.join() !== before.growth.levels.join())
  if (!resetStats) {
    const anchors = form.growth.levels.filter(n => n <= cap && (!before.growth.levels.includes(n)
      || cells.some(c => c.mode === 'custom' && c.lv === n)))
    next.growth.levels = [...new Set([...next.growth.levels, ...anchors])].sort((a,b) => a-b)
    next.growth.mode = form.growth.mode
    if (cap > 100) next.growth.curve = form.growth.curve
    for (const cell of cells) {
      if (cell.lv <= cap) next.growth.edits[cell.key] = form.growth.edits[cell.key]
      else dropValues = true
    }
  }
  const skillEdited = form.sid !== before.sid || !!form.skillName || Object.keys(edits).some(k => k.startsWith('skill.'))
  const leaderEdited = form.lead !== before.lead || form.bonusTag !== before.bonusTag
    || form.bonusColor !== before.bonusColor || ['rate','extra.0'].some(k => Number(edits[k] ?? 0) !== (before.changes[k] ?? 0))
  const keepSkill = skillEdited && profile.skill && (kind === 4) === (form.kind === 4) && next.rarity !== 'N'
  const keepLeader = leaderEdited && profile.leader && next.rarity !== 'N'
  if (keepSkill) {
    next.sid = form.sid
    next.skillName = form.skillName
  }
  if (keepLeader) {
    next.lead = form.lead
    next.bonusTag = form.bonusTag
    next.bonusColor = form.bonusColor
  } else {
    for (const [key, n] of Object.entries(next.changes)) values[key] = String(n)
  }
  for (const [key, raw] of Object.entries(edits)) {
    if (key.startsWith('stat.')) {
      if (!resetStats) values[key] = raw
      else dropValues = true
    } else if (key.startsWith('skill.') ? keepSkill : keepLeader) values[key] = raw
  }
  dropValues ||= (skillEdited && !keepSkill) || (leaderEdited && !keepLeader)
  return { next, values, single, dropArt, dropValues }
}

export function customCard(base: Card, form: CustomMember): Card {
  // Skills are resolved independently so the borrowed template can never become a sync target.
  return {
    ...base, id: 0, no: 0, who: 0, name: form.name, title: form.title, rank: form.awakenedOnly ? 2 : 1,
    stats: form.awakenedOnly && base.stats.length > 1 ? [base.stats[0], base.stats[base.stats.length - 1]] : base.stats,
    sid: null, skill: '', trigger: 0, effect: -1, skillCap: 0, lid: null, lead: form.lead, rate: 0,
    extra: form.lead && form.bonusTag ? [[form.bonusTag, form.bonusColor, 0]] : [],
    icon: '', art: [0, 0], tag: [], album: [], team: '', sub: '', year: '', en: null,
  }
}

export function keepAwakenedArt(form: CustomMember, image: string) {
  const frame = form.frames.awakened
  form.art = { main: image }
  form.frames = frame ? { main: { ...frame } } : {}
  // A crop digest, like the source digest, belongs to its original slot.
  if (form.frames.main?.mode === 'crop') delete form.frames.main.rendered
}

export function payload(form: CustomMember, changes: Changes): CustomMember {
  const art = { ...form.art }
  const frames: CustomMember['frames'] = {}
  if (form.awakenedOnly) delete art.awakened
  for (const slot of ['main', 'awakened'] as const) {
    const image = art[slot]
    const frame = form.frames[slot]
    if (image && frame) frames[slot] = { ...frame }
    if (image?.startsWith(imagePrefix)) art[slot] = image.slice(imagePrefix.length)
  }
  return {
    ...form, name: form.name.trim(), title: form.title.trim(), art, frames, changes,
    skillName: form.sid ? form.skillName.trim() : '', bonusTag: form.lead ? form.bonusTag : 0,
  }
}
