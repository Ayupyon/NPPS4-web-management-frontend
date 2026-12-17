import type { TrackSetting, ValidateBeatmapResponse } from './api/songs'

export const RANDOM_ALGORITHMS = [{ value: 'sm-new-random-v2', label: 'New Random v2' }] as const

export interface RandomChart {
  enabled: boolean
  stage_level: number
  algorithm: typeof RANDOM_ALGORITHMS[number]['value']
}

export function toggleRandomChart(setting: TrackSetting, enabled: boolean) {
  setting.random_chart ??= { stage_level: setting.stage_level, enabled, algorithm: RANDOM_ALGORITHMS[0].value }
  setting.random_chart.enabled = enabled
}

export function randomChartError(setting: TrackSetting, result?: ValidateBeatmapResponse | null): string {
  if (setting.lane_count !== 9) return '当前算法仅支持九键谱面'
  if (setting.swing_flag) return '当前算法暂不支持滑键谱面'
  if (!setting.notes_setting_asset || setting.missing_beatmaps?.length) return '请先补齐谱面文件'
  if (result && !result.valid) return '请先修复谱面错误'
  if (result?.random_error) return '谱面不兼容：' + result.random_error
  return ''
}
