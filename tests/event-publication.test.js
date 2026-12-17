import { test } from 'node:test'
import assert from 'node:assert/strict'
import { actions, phase } from '../src/events/publication.js'

const entry = { state: 'published', open_at: 10, start_at: 20, end_at: 30, close_at: 40 }
test('publication actions follow the Shanghai schedule converted to epoch seconds', () => {
  assert.equal(phase(entry, 10), '预告中')
  assert.equal(phase(entry, 20), '进行中')
  assert.ok(actions({}, entry, 9).includes('withdraw'))
  assert.ok(!actions({}, entry, 10).includes('withdraw'))
  assert.ok(actions({}, entry, 21).includes('terminate'))
  assert.deepEqual(actions({}, entry, 40), ['archive'])
  assert.deepEqual(actions({ k: 5 }, null, 0), ['delete'])
})
