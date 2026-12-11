/**
 * Pure date helpers shared by the daily-rotation editor (no imports, so they can be tested with plain node).
 *
 * They mirror the server (`npps4/system/live.py::get_special_live_rotation_difficulty_id`):
 *   day_time(row) = floor(unix_ts(base_date as JST) / 86400)
 *   a row plays on game day `d` of a group of N rows  <=>  d % N == day_time % N
 * Dates use either the dashed or slashed server format with ASCII spaces before the time.
 */

const JST_OFFSET_SECONDS = 9 * 3600
const MS_PER_DAY = 86400000

// Same alternations as CPython's `_strptime` (month/day/hour/minute/second, leading zero optional).
const MONTH = '(1[0-2]|0[1-9]|[1-9])'
const DAY = '(3[01]|[12][0-9]|0[1-9]|[1-9]| [1-9])'
const HOUR = '(2[0-3]|[01][0-9]|[0-9])'
const MINUTE = '([0-5][0-9]|[0-9])'
const SECOND = '([0-5][0-9]|[0-9])'
const TIME = ` +${HOUR}:${MINUTE}:${SECOND}`
const DASHED = new RegExp(`^([0-9]{4})-${MONTH}-${DAY}${TIME}$`)
const SLASHED = new RegExp(`^([0-9]{4})/${MONTH}/${DAY}${TIME}$`)

export interface ParsedDate {
  /** Whole days since 1970-01-01 of the calendar date. */
  epochDay: number
  /** Milliseconds since the epoch of the wall-clock value read as UTC. */
  utcMs: number
}

/** UTC milliseconds for a strictly valid calendar date/time, or null (rejects e.g. 2023-02-29, year 0). */
function utcMs(y: number, mo: number, d: number, h = 0, mi = 0, s = 0): number | null {
  if (y < 1 || y > 9999) return null
  const t = new Date(0)
  // `Date.UTC` maps years 0..99 to 1900..1999; setUTCFullYear does not.
  t.setUTCFullYear(y, mo - 1, d)
  t.setUTCHours(h, mi, s, 0)
  if (
    t.getUTCFullYear() !== y ||
    t.getUTCMonth() !== mo - 1 ||
    t.getUTCDate() !== d ||
    t.getUTCHours() !== h ||
    t.getUTCMinutes() !== mi ||
    t.getUTCSeconds() !== s
  ) {
    return null
  }
  return t.getTime()
}

/** Parse a `base_date` with the server's calendar and time fields. */
export function parseBaseDate(baseDate: string): ParsedDate | null {
  const m = DASHED.exec(baseDate) ?? SLASHED.exec(baseDate)
  if (!m) return null
  const [y, mo, d, h, mi, s] = m.slice(1).map((x) => Number(x.trim()))
  const ms = utcMs(y, mo, d, h, mi, s)
  return ms === null ? null : { epochDay: Math.floor(ms / MS_PER_DAY), utcMs: ms }
}

/** `day_time` of a `base_date` string exactly as the server computes it, or null when unparseable. */
export function dayTimeOf(baseDate: string): number | null {
  const p = parseBaseDate(baseDate)
  return p === null ? null : Math.floor((p.utcMs / 1000 - JST_OFFSET_SECONDS) / 86400)
}

/** Calendar day number (days since 1970-01-01) of the date part of a `base_date`, or null. */
export function epochDayOf(baseDate: string): number | null {
  return parseBaseDate(baseDate)?.epochDay ?? null
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/** Epoch day of 0001-01-01 and 9999-12-31: the range Python's `%Y` / `datetime` accept. */
export const MIN_EPOCH_DAY = -719162
export const MAX_EPOCH_DAY = 2932896

export function inDateRange(epochDay: number): boolean {
  return Number.isInteger(epochDay) && epochDay >= MIN_EPOCH_DAY && epochDay <= MAX_EPOCH_DAY
}

/** `YYYY/MM/DD 0:00:00`, the format used by `rotations.json`. */
export function formatBaseDate(epochDay: number): string {
  if (!inDateRange(epochDay)) throw new RangeError('Rotation base date is outside years 0001–9999')
  const d = new Date(epochDay * MS_PER_DAY)
  return `${pad(d.getUTCFullYear(), 4)}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())} 0:00:00`
}

/** `YYYY-MM-DD` for `<input type="date">`. */
export function formatInputDate(epochDay: number): string {
  const d = new Date(epochDay * MS_PER_DAY)
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

export function parseInputDate(v: string): number | null {
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(v)
  if (!m) return null
  const ms = utcMs(Number(m[1]), Number(m[2]), Number(m[3]))
  return ms === null ? null : Math.floor(ms / MS_PER_DAY)
}

/** `MM/DD` of a game day (days since epoch with the server's day offset already applied). */
export function formatGameDay(day: number): string {
  const d = new Date(day * MS_PER_DAY)
  return `${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`
}

/** `day_time` that a row dated at `epochDay` 0:00 JST gets (always `epochDay - 1`). */
export function dayTimeOfEpochDay(epochDay: number): number {
  return Math.floor((epochDay * 86400 - JST_OFFSET_SECONDS) / 86400)
}

/**
 * Calendar day whose `0:00:00` JST row has exactly the given effective `day_time`; use it to rewrite
 * a legacy row (e.g. dated 09:00 JST or later) without moving it to another rotation phase.
 */
export function epochDayForDayTime(dayTime: number): number {
  return dayTime + 1
}

/** Positive modulo. */
export function mod(a: number, n: number): number {
  return ((a % n) + n) % n
}

/** Days from `currentDay` until the row with `dayTime` plays in a group of `size` rows (0 = today). */
export function daysUntil(dayTime: number, size: number, currentDay: number): number {
  return mod(dayTime - currentDay, size)
}

/** Latest start epoch day such that the row at `index` plays on `currentDay` and its own date is not in the future. */
export function startForToday(index: number, size: number, currentDay: number): number {
  let e = currentDay
  while (mod(dayTimeOfEpochDay(e) - currentDay, size) !== 0) e--
  return e - index
}

/**
 * Game day for a client timestamp. `clockOffsetSec` is `server_timestamp - client_seconds` measured at load time,
 * so the result follows the server's clock rather than a possibly skewed browser clock.
 */
export function gameDayOf(nowMs: number, offsetMinutes: number, clockOffsetSec = 0): number {
  return Math.floor((Math.floor(nowMs / 1000) + clockOffsetSec + offsetMinutes * 60) / 86400)
}
