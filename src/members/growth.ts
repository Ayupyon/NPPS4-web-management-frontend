export const modes = { original: '原版成长', custom: '自定义成长', manual: '逐级编辑' } as const
export type GrowthMode = keyof typeof modes
export type EditableMode = Exclude<GrowthMode, 'original'>
export type Rows = number[][]
export interface GrowthDraft {
  mode: GrowthMode
  curve: number
  levels: number[]
  edits: Record<string, string>
}
export interface CellEdit {
  key: string
  mode: EditableMode
  lv: number
  col: number
  value: number | null
}

export function defaultGrowth(presets: number[], cap: number): GrowthDraft {
  return { mode: 'original', curve: 1, levels: [...new Set([...presets, cap])], edits: {} }
}
export const cellKey = (mode: EditableMode, lv: number, col: number) => mode + '.' + lv + '.' + col
const validValue = (n: number) => Number.isInteger(n) && n >= 1 && n <= 2147483647

export function cellEdits(draft: GrowthDraft): CellEdit[] {
  const cap = draft.levels[draft.levels.length - 1]
  const anchors = new Set(draft.levels)
  return Object.entries(draft.edits).map(([key, raw]) => {
    const match = /^(custom|manual)\.([1-9]\d{0,2})\.([0-3])$/.exec(key)
    if (!match || +match[2] > cap || (match[1] === 'custom' && !anchors.has(+match[2]))) {
      throw new Error('Invalid level or attribute')
    }
    const n = Number(raw)
    const value = typeof raw === 'string' && /^\d+$/.test(raw) && validValue(n) ? n : null
    return { key, mode: match[1] as EditableMode, lv: +match[2], col: +match[3], value }
  })
}

export function restoreGrowth(input: unknown, defaults: GrowthDraft): GrowthDraft {
  if (input === undefined) return defaults
  const draft = input as GrowthDraft
  const cap = defaults.levels[defaults.levels.length - 1]
  if (!draft || !Object.keys(modes).includes(draft.mode) || ![1, 2].includes(draft.curve)
    || (cap <= 100 && draft.curve === 2) || (cap === 1 && draft.mode !== 'original')
    || !Array.isArray(draft.levels) || draft.levels[0] !== 1 || draft.levels[draft.levels.length - 1] !== cap
    || draft.levels.some((lv, i, list) => !Number.isInteger(lv) || (i && lv <= list[i - 1]))
    || !draft.edits || typeof draft.edits !== 'object' || Array.isArray(draft.edits)
    || (cap === 1 && Object.keys(draft.edits).length) || cellEdits(draft).some(cell => cell.value == null)) {
    throw new Error('Invalid growth draft')
  }
  return draft
}

// All row arrays use zero-based indexes. UI levels and saved keys start at 1.
function interpolate(a: number, b: number, step: number, span: number) {
  return Math.round(a + (b - a) * step / span)
}

export function buildGrowth(base: Rows, levels: number[], edits: CellEdit[]) {
  const custom = base.map(row => row.slice())
  const pins = new Set<string>()
  for (const cell of edits) {
    if (cell.mode !== 'custom' || cell.value == null) continue
    custom[cell.lv - 1][cell.col] = cell.value
    pins.add(cell.key)
  }
  // Preserve exact master rows for every attribute and segment without a pin.
  for (let i = 1; i < levels.length; i++) {
    const left = levels[i - 1], right = levels[i]
    for (let col = 0; col < 4; col++) {
      if (!pins.has(cellKey('custom', left, col)) && !pins.has(cellKey('custom', right, col))) continue
      const start = custom[left - 1][col], end = custom[right - 1][col]
      for (let lv = left + 1; lv < right; lv++) {
        custom[lv - 1][col] = interpolate(start, end, lv - left, right - left)
      }
    }
  }
  const manual = custom.map(row => row.slice())
  for (const cell of edits) {
    if (cell.mode === 'manual' && cell.value != null) manual[cell.lv - 1][cell.col] = cell.value
  }
  return { original: base, custom, manual }
}

export type RangeOperation = 'add' | 'percent' | 'linear' | 'reset'
export function applyRange(
  edits: GrowthDraft['edits'], rows: Rows, inherited: Rows, col: number,
  start: number, end: number, operation: RangeOperation, amount: number,
) {
  if (![col, start, end].every(Number.isInteger) || col < 0 || col > 3 ||
      start < 1 || end > rows.length || start > end || (operation === 'linear' && start === end) ||
      (operation === 'add' && !Number.isInteger(amount)) || (operation === 'percent' && !(amount > 0))) return null
  const next = { ...edits }
  for (let lv = start; lv <= end; lv++) {
    const key = cellKey('manual', lv, col)
    const old = rows[lv - 1][col]
    let n = inherited[lv - 1][col]
    if (operation === 'add') n = old + amount
    if (operation === 'percent') n = Math.round(old * amount / 100)
    if (operation === 'linear') n = interpolate(rows[start - 1][col], rows[end - 1][col], lv - start, end - start)
    if (!validValue(n)) return null
    if (n === inherited[lv - 1][col]) delete next[key]
    else next[key] = String(n)
  }
  return next
}
