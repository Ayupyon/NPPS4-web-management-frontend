import type { Card, Catalog, StatRow } from './catalog'
import type { GrowthDraft } from './growth'

export type Group = 'stats' | 'skill' | 'leader'
export interface Field {
  key: string
  group: Group
  label: string
  unit?: string
  base: number
  min: number
  max?: number
  decimal?: boolean
  level?: number
}
export type Changes = Record<string, number>
export const attributes = ['HP', 'Smile', 'Pure', 'Cool']
const triggerUnits: Record<number, string> = {
  1: '秒', 3: 'NOTE', 4: 'COMBO', 5: '分', 6: 'PERFECT', 12: '星星 PERFECT',
}
export const draftKey = (id: number) => 'npps4.members.59.4.draft.' + id

// Master growth rows are offsets from the highest ordinary level. Editing that
// base shifts the entire curve, including the levels unlocked above 100.
export function editableFields(card: Card, data: Catalog) {
  const top = card.stats[card.stats.length - 1]
  const growth = data.growth[card.pattern] ?? []
  const fields: Field[] = attributes.map((label, i) => ({
    key: 'stat.' + i, group: 'stats', label, base: top[i + 1],
    min: growth.length ? 1 + Math.max(...growth.map(offset => offset[i])) : 1,
  }))
  if (card.sid) (data.skillLevels[card.sid] ?? []).forEach((row, index) => {
    const level = index + 1
    const add = (col: number, label: string, min = 0, decimal = false, max?: number) => {
      fields.push({ key: 'skill.' + level + '.' + col, group: 'skill', level, label, base: row[col]!, min, decimal, max })
    }
    const unit = triggerUnits[card.trigger]
    if (unit) fields.push({
      key: 'skill.' + level + '.0', group: 'skill', level, label: '发动阈值', unit, base: row[0], min: 1,
    })
    if (card.trigger) add(1, '发动概率 (%)', 0, false, 100)
    if (row[2] && ![2100, 2400].includes(card.effect)) {
      const ratio = [2000, 2600].includes(card.effect)
      add(2, ratio ? '效果倍率 (×)' : '效果值', 0, ratio)
    }
    if (row[3]) add(3, '持续时间 (秒)', 0, true)
    if (row[4] !== null) add(4, '发动次数上限', 1)
  })
  if (card.lead) {
    fields.push({ key: 'rate', group: 'leader', label: '主唱提升 (%)', base: card.rate, min: 0 })
    card.extra.forEach(([, , base], i) => {
      fields.push({ key: 'extra.' + i, group: 'leader', label: '额外提升 (%)', base, min: 0 })
    })
  }
  return fields
}

export function parseValue(field: Field, raw: string) {
  if (!(field.decimal ? /^\d+(?:\.\d{1,3})?$/ : /^\d+$/).test(raw.trim())) return null
  const n = Number(raw)
  if (n < field.min || n > (field.max ?? 2147483647)) return null
  return n
}

export function evaluateEdits(fields: Field[], edits: Record<string, string>) {
  const changes: Changes = {}
  const invalid = new Set<string>()
  for (const field of fields) {
    if (edits[field.key] === undefined) continue
    const n = parseValue(field, edits[field.key])
    if (n == null) invalid.add(field.key)
    else if (n !== field.base) changes[field.key] = n
  }
  return { changes, invalid }
}

export function previewEdits(card: Card, data: Catalog, changes: Changes) {
  const top = card.stats[card.stats.length - 1]
  const delta = attributes.map((_, i) => (changes['stat.' + i] ?? top[i + 1]) - top[i + 1])
  const stats = card.stats.map(row => row.map((n, i) => i ? n + delta[i - 1] : n) as StatRow)
  const extra = card.extra.map(([tag, attr, rate], i): Card['extra'][number] => [tag, attr, changes['extra.' + i] ?? rate])
  const updated = { ...card, stats, extra, rate: changes.rate ?? card.rate }
  if (!card.sid || !Object.keys(changes).some(key => key.startsWith('skill.'))) return { card: updated, data }
  const existing = data.skillLevels[card.sid]
  if (!existing) return { card: updated, data }

  // Several cards can share a skill ID. Only the isolated preview receives the
  // replacement rows. The catalog and other editors keep their original tables.
  const levels = existing.map((row, i) =>
    row.map((n, col) => col === 5 ? n : changes['skill.' + (i + 1) + '.' + col] ?? n) as typeof row)
  return { card: updated, data: { ...data, skillLevels: { ...data.skillLevels, [card.sid]: levels } } }
}

export function readDraft(storage: Pick<Storage, 'getItem'>, id: number, fields: Field[]) {
  return decodeDraft(storage.getItem(draftKey(id)), id, fields)
}

function decodeDraft(raw: string | null, id: number, fields: Field[]): { changes: Changes; growth?: unknown } {
  if (raw === null) return { changes: {} }
  const record = JSON.parse(raw)
  if (record?.unitId !== id || !record.changes || typeof record.changes !== 'object' || Array.isArray(record.changes)) {
    throw new Error('Invalid member draft')
  }
  const valid = new Map(fields.map(f => [f.key, f]))
  const changes: Changes = {}
  for (const [key, value] of Object.entries(record.changes)) {
    // Older drafts allowed skill EXP changes. Keep all other validated fields.
    if (/^skill\.([1-9]|1[0-6])\.5$/.test(key)) continue
    const field = valid.get(key)
    if (!field || typeof value !== 'number' || parseValue(field, String(value)) !== value) {
      throw new Error('Invalid member edit')
    }
    if (value !== field.base) changes[key] = value
  }
  return { changes, growth: record.growth }
}

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
function encodeDraft(id: number, changes: Changes, growth?: unknown) {
  return growth || Object.keys(changes).length ? JSON.stringify({ unitId: id, changes, growth }) : null
}
function putRaw(storage: Pick<Storage, 'setItem' | 'removeItem'>, key: string, value: string | null) {
  if (value === null) storage.removeItem(key)
  else storage.setItem(key, value)
}
export function writeDraft(storage: Pick<Storage, 'setItem' | 'removeItem'>, id: number, changes: Changes, growth?: GrowthDraft) {
  putRaw(storage, draftKey(id), encodeDraft(id, changes, growth))
}

export function skillScope(card: Card, data: Catalog, peerIds?: readonly number[]) {
  const source = data.baselines?.get(card.id) ?? card
  const promo = source.kind === 3
  const known = new Map<number, Card>()
  for (const c of data.cards) known.set(c.id, data.baselines?.get(c.id) ?? c)
  if (data.baselines) {
    for (const [id, baseline] of data.baselines) known.set(id, baseline)
  }
  if (peerIds !== undefined) {
    const uniquePeerIds = new Set(peerIds)
    if (uniquePeerIds.size < 2 || !uniquePeerIds.has(source.id)) {
      return { shared: false, promo, cards: [source] }
    }
    const matching = [...uniquePeerIds]
      .filter(id => id !== source.id)
      .map(id => {
        const peer = known.get(id)
        if (!peer) throw new Error(`Missing baseline card for peer ${id}`)
        return peer
      })
      .sort((a, b) => a.no - b.no)
    return { shared: true, promo, cards: [source, ...matching] }
  }
  const peers = source.sid && source.trigger
    ? [...known.values()].filter(c => c.id !== source.id && c.sid === source.sid) : []
  const matching = peers.filter(c => c.rarity === source.rarity && (c.kind === 3) === promo)
    .sort((a, b) => a.no - b.no)
  return { shared: peers.length > 0, promo, cards: [source, ...matching] }
}

export function changedSkillFields(fields: Field[], saved: Changes, changes: Changes) {
  return fields.filter(f => f.group === 'skill' && saved[f.key] !== changes[f.key])
}

// Build a reviewable snapshot. Only skill fields touched since the last save
// propagate, including a change back to the master value.
export function prepareSkillSync(storage: DraftStorage, card: Card, data: Catalog,
  saved: Changes, changes: Changes, growth?: GrowthDraft, peerIds?: readonly number[]) {
  const { cards } = skillScope(card, data, peerIds)
  const source = cards[0]
  const fields = changedSkillFields(editableFields(source, data), saved, changes)
  if (cards.length < 2 || !fields.length) throw new Error('No shared skill changes')
  const overwrites = new Set<number>()
  const writes = cards.map(target => {
    const key = draftKey(target.id)
    const before = storage.getItem(key)
    const targetFields = editableFields(target, data)
    const old = decodeDraft(before, target.id, targetFields)
    if (target.id === source.id) {
      if (targetFields.some(f => old.changes[f.key] !== saved[f.key])) throw new Error('Stale source draft')
      return { key, before, after: encodeDraft(target.id, changes, growth) }
    }
    const merged = { ...old.changes }
    for (const f of fields) {
      const value = changes[f.key]
      if (merged[f.key] === value) continue
      if (merged[f.key] !== undefined) overwrites.add(target.id)
      if (value === undefined) delete merged[f.key]
      else merged[f.key] = value
    }
    const after = encodeDraft(target.id, merged, old.growth)
    decodeDraft(after, target.id, targetFields)
    return { key, before, after }
  })
  return {
    cards, fields, overwrites,
    apply() {
      if (writes.some(w => storage.getItem(w.key) !== w.before)) throw new Error('Draft changed during review')
      const done: typeof writes = []
      try {
        for (const w of writes) {
          if (w.before === w.after) continue
          putRaw(storage, w.key, w.after)
          done.push(w)
        }
      } catch (error) {
        // localStorage has no multi-key transaction. Restore the previous values in reverse order.
        for (const w of done.reverse()) putRaw(storage, w.key, w.before)
        throw error
      }
    },
  }
}
