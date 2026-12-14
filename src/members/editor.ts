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
  const growth = data.growth[card.pattern]
  const fields: Field[] = attributes.map((label, i) => ({
    key: 'stat.' + i, group: 'stats', label, base: top[i + 1],
    min: 1 + Math.max(...growth.map(offset => offset[i])),
  }))
  if (card.sid) data.skillLevels[card.sid].forEach((row, index) => {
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

  // Several cards can share a skill ID. Only the isolated preview receives the
  // replacement rows. The catalog and other editors keep their original tables.
  const levels = data.skillLevels[card.sid].map((row, i) =>
    row.map((n, col) => col === 5 ? n : changes['skill.' + (i + 1) + '.' + col] ?? n) as typeof row)
  return { card: updated, data: { ...data, skillLevels: { ...data.skillLevels, [card.sid]: levels } } }
}

export function readDraft(storage: Pick<Storage, 'getItem'>, id: number, fields: Field[]): { changes: Changes; growth?: unknown } {
  const raw = storage.getItem(draftKey(id))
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

export function writeDraft(storage: Pick<Storage, 'setItem' | 'removeItem'>, id: number, changes: Changes, growth?: GrowthDraft) {
  if (growth || Object.keys(changes).length) storage.setItem(draftKey(id), JSON.stringify({ unitId: id, changes, growth }))
  else storage.removeItem(draftKey(id))
}
