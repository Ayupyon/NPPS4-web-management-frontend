import assert from 'node:assert/strict'
import test from 'node:test'
import { matchesRevision, resolveRewards, sharedEvent } from '../src/events/configuration.js'

test('a new event has no previous revision, stale local drafts cannot overwrite later edits', () => {
  assert.ok(matchesRevision(undefined, null))
  assert.ok(matchesRevision({ revision: 2 }, 2))
  assert.ok(!matchesRevision({ revision: 2 }, null))
  assert.ok(!matchesRevision({ revision: 2 }, 1))
  assert.ok(!matchesRevision(undefined, 1))
})

test('save only the reviewed fields and never the original image or spreadsheet name', () => {
  const data = { k: 1, team: 2, name: ' Live ', songs: [['0', 't1']], song_pool_mode: 'merged' }
  const saved = sharedEvent({ ...data, files: { 0: 'private.csv' }, art: ['original'], policy: {}, revision: 8 })
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), { ...data, name: 'Live' })
})

test('focus, bonus, item and named rewards become independent event rows', () => {
  const rows = ['s2', 'a1', 'general:3', 4].map(prize => [0, '100', '0', prize, '1'])
  const copy = resolveRewards(rows, [50, 54], { a1: 65 })
  assert.deepEqual(copy.map(row => row[3]), ['u54', 'u65', 'general:3', 4])
  rows[0][4] = '2'
  assert.equal(copy[0][4], '1')
})
