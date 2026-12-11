// Run with `npm test` (node >= 22.18 strips the TypeScript types itself).
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  dayTimeOf,
  daysUntil,
  epochDayForDayTime,
  epochDayOf,
  formatBaseDate,
  formatGameDay,
  formatInputDate,
  gameDayOf,
  inDateRange,
  MAX_EPOCH_DAY,
  MIN_EPOCH_DAY,
  parseBaseDate,
  parseInputDate,
  startForToday,
} from '../src/rotationUtils.ts'

/** Reference value computed by Python: `util.datetime_to_timestamp(s) // 86400`. */
const JST_2015_06_22 = 16608 - 1 // 2015-06-22 is epoch day 16608; 0:00 JST falls on the previous UTC day.

test('accepts both Python formats and one-digit fields', () => {
  assert.equal(dayTimeOf('2015/06/22 0:00:00'), JST_2015_06_22)
  assert.equal(dayTimeOf('2015-06-22 00:00:00'), JST_2015_06_22)
  assert.equal(dayTimeOf('2015/6/2 1:2:3'), dayTimeOf('2015-06-02 01:02:03'))
  assert.equal(epochDayOf('2015/06/22 0:00:00'), 16608)
})

test('rejects invalid rotation dates and non-space separators', () => {
  for (const bad of [
    '2020/01-01 00:00:00', // mixed separators
    '2020-01/01 00:00:00',
    '2020-01-01T00:00:00', // T separator
    '2020-01-01\uFEFF00:00:00',
    '2020-01-01\u00A000:00:00',
    '2020-01-01\t00:00:00',
    '2020-01-01\n00:00:00',
    ' 2020-01-01 00:00:00', // surrounding whitespace
    '2020-01-01 00:00:00 ',
    '2020-01-01', // no time
    '20-01-01 00:00:00', // 2-digit year
    '2020-13-01 00:00:00',
    '2020-00-10 00:00:00',
    '2020-01-32 00:00:00',
    '2020-01-00 00:00:00',
    '2020-01-01 24:00:00',
    '2020-01-01 00:60:00',
    '2020-01-01 00:00:60', // leap seconds fail in datetime()
    '2020-01-01 00:00:61',
    '2023-02-29 00:00:00', // not a leap year
    '1900-02-29 00:00:00',
    '2100-02-29 00:00:00',
    '2020-04-31 00:00:00',
    '0000-01-01 00:00:00', // year 0
    '',
  ]) {
    assert.equal(parseBaseDate(bad), null, bad)
  }
})

test('dates stop at 9999-12-31 and consecutive dates cannot continue into year 10000', () => {
  assert.equal(parseBaseDate('9999-12-31 23:59:59')?.epochDay, MAX_EPOCH_DAY)
  assert.equal(parseBaseDate('10000-01-01 0:00:00'), null)
  assert.equal(parseInputDate('9999-12-31'), MAX_EPOCH_DAY)
  assert.equal(parseInputDate('10000-01-01'), null)
  assert.equal(formatBaseDate(MAX_EPOCH_DAY), '9999/12/31 0:00:00')
  assert.equal(inDateRange(MAX_EPOCH_DAY + 1), false)
  assert.equal(inDateRange(MIN_EPOCH_DAY - 1), false)
  assert.throws(() => formatBaseDate(MAX_EPOCH_DAY + 1), RangeError)
  assert.throws(() => formatBaseDate(MIN_EPOCH_DAY - 1), RangeError)
})

test('valid leap days and years 0001..0099', () => {
  assert.notEqual(parseBaseDate('2024-02-29 00:00:00'), null)
  assert.notEqual(parseBaseDate('2000/02/29 0:00:00'), null)
  assert.equal(parseBaseDate('0001-01-01 00:00:00')?.epochDay, -719162)
  assert.equal(parseBaseDate('0099-12-31 23:59:59')?.epochDay, -683004)
  assert.equal(parseBaseDate('0100-01-01 00:00:00')?.epochDay, -683003)
  assert.equal(parseBaseDate('0004-02-29 00:00:00')?.epochDay, -718008)
  assert.equal(parseBaseDate('0001-02-29 00:00:00'), null)
  assert.equal(parseBaseDate('0100-02-29 00:00:00'), null)
  assert.equal(formatBaseDate(-719162), '0001/01/01 0:00:00')
  assert.equal(formatInputDate(-719162), '0001-01-01')
  assert.equal(parseInputDate('0001-01-01'), -719162)
  assert.equal(parseInputDate('2023-02-29'), null)
  assert.equal(parseInputDate('10000-01-01'), null)
  assert.equal(parseInputDate(''), null)
})

test('formatBaseDate round-trips and yields midnight day_time == epochDay - 1', () => {
  for (const day of [-719162, -700000, 0, 16608, 20000, 2932896]) {
    const text = formatBaseDate(day)
    assert.equal(epochDayOf(text), day)
    assert.equal(dayTimeOf(text), day - 1)
    assert.equal(parseInputDate(formatInputDate(day)), day)
  }
  assert.equal(formatBaseDate(16608), '2015/06/22 0:00:00')
})

test('non-midnight legacy dates: effective day_time is preserved when rewritten at midnight', () => {
  // 08:59:59 JST is still the same UTC day as 0:00 JST; 09:00:00 JST is the next one.
  assert.equal(dayTimeOf('2015/06/22 8:59:59'), JST_2015_06_22)
  assert.equal(dayTimeOf('2015/06/22 9:00:00'), JST_2015_06_22 + 1)
  assert.equal(dayTimeOf('2015/06/22 23:59:59'), JST_2015_06_22 + 1)
  for (const legacy of ['2015/06/22 0:00:00', '2015/06/22 8:59:59', '2015/06/22 9:00:00', '2015/06/22 23:00:00']) {
    const dt = dayTimeOf(legacy)
    const rewritten = formatBaseDate(epochDayForDayTime(dt))
    assert.equal(dayTimeOf(rewritten), dt, legacy)
  }
})

test('daysUntil and labels across a cycle and the day boundary', () => {
  const dayTimes = [100, 101, 102, 103]
  assert.deepEqual(
    dayTimes.map((dt) => daysUntil(dt, 4, 102)),
    [2, 3, 0, 1],
  )
  // The next game day rolls the labels forward by one.
  assert.deepEqual(
    dayTimes.map((dt) => daysUntil(dt, 4, 103)),
    [1, 2, 3, 0],
  )
  assert.equal(formatGameDay(20000), '10/04')
  assert.equal(gameDayOf(Date.UTC(2026, 11, 11, 23, 0, 0), 540), gameDayOf(Date.UTC(2026, 11, 12, 0, 0, 0), 0))
  assert.equal(gameDayOf(Date.UTC(2026, 11, 11, 14, 59, 59), 540) + 1, gameDayOf(Date.UTC(2026, 11, 11, 15, 0, 0), 540))
})

test('server time keeps the correct game day when the response crosses the browser day boundary', () => {
  const offsetMinutes = 540
  const boundaryMs = Date.UTC(2026, 11, 11, 15)
  const receivedMs = boundaryMs + 500
  const serverTimestamp = boundaryMs / 1000 - 1
  const clockOffsetSec = serverTimestamp - Math.floor(receivedMs / 1000)
  const dayAtResponse = gameDayOf(receivedMs, offsetMinutes, clockOffsetSec)
  assert.equal(dayAtResponse, gameDayOf(boundaryMs - 1000, offsetMinutes))
  assert.equal(gameDayOf(receivedMs + 1000, offsetMinutes, clockOffsetSec), dayAtResponse + 1)
})

test('startForToday makes the chosen row play today with consecutive dates', () => {
  for (const size of [1, 2, 3, 4, 7]) {
    for (let index = 0; index < size; index++) {
      for (const today of [20000, 20001, 20002, 20003]) {
        const start = startForToday(index, size, today)
        const dayTimes = Array.from({ length: size }, (_, i) => dayTimeOf(formatBaseDate(start + i)))
        assert.equal(daysUntil(dayTimes[index], size, today), 0, `size=${size} index=${index} today=${today}`)
        // Residues are all distinct, i.e. no congruence conflict inside the group.
        assert.equal(new Set(dayTimes.map((t) => ((t % size) + size) % size)).size, size)
        // The chosen row's own date is not in the future (epoch day <= today).
        assert.ok(start + index <= today)
      }
    }
  }
})
