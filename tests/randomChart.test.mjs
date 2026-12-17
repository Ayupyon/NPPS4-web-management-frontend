import assert from 'node:assert/strict'
import test from 'node:test'
import { RANDOM_ALGORITHMS, toggleRandomChart, randomChartError } from '../src/randomChart.ts'

test('independent stars survive toggling and source edits', () => {
  const source = { stage_level: 9 }
  toggleRandomChart(source, true)
  assert.deepEqual(source.random_chart, { enabled: true, stage_level: 9, algorithm: 'sm-new-random-v2' })
  source.random_chart.stage_level = 11
  toggleRandomChart(source, false)
  source.stage_level = 10
  toggleRandomChart(source, true)
  assert.equal(source.random_chart.stage_level, 11)
  assert.equal(RANDOM_ALGORITHMS.length, 1)
})

test('metadata and server note errors block incompatible v2 charts', () => {
  const source = { lane_count: 9, notes_setting_asset: 'chart.json' }
  assert.equal(randomChartError(source, { valid: true }), '')
  for (const override of [{ swing_flag: 1 }, { lane_count: 5 }, { missing_beatmaps: ['en.json'] }]) {
    assert.ok(randomChartError({ ...source, ...override }))
  }
  assert.match(randomChartError(source, { valid: true, random_error: 'chord' }), /chord/)
})
