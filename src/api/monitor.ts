import { buildQuery, request } from './client'

export interface PeakOnline { count: number; at: number }
export interface PeakDau { day: string; dau: number }

export interface Overview {
  current_online: number | null
  latest_sample_at: number | null
  latest_error: string | null
  collector_healthy: boolean
  first_sample_at: number | null
  peak_online: PeakOnline | null
  today_day: string
  today_dau: number | null
  today_partial: boolean
  yesterday_day: string
  yesterday_dau: number | null
  dau_delta: number | null
  dau_delta_percent: number | null
  peak_dau: PeakDau | null
  dau_first_day: string | null
  dau_tz_offset_minutes: number
  sample_interval_seconds: number
  active_window_seconds: number
}

export interface OnlinePoint { at: number; count: number | null; min: number | null; max: number | null; error: string | null }
export interface OnlineResponse {
  start: number
  end: number
  current: number | null
  peak: PeakOnline | null
  period_peak: PeakOnline | null
  partial: boolean
  failed_samples: number
  gaps: number
  total_rows: number
  downsampled: boolean
  points: OnlinePoint[]
}

export interface DauDay {
  day: string
  dau: number | null
  peak_online: number | null
  peak_at: number | null
  sample_count: number
  failed_samples: number
  partial: boolean
}
export interface DauResponse {
  start_day: string
  end_day: string
  tz_offset_minutes: number
  dau_first_day: string | null
  peak_dau: PeakDau | null
  days: DauDay[]
}

export interface MonitorStatus {
  collector_running: boolean
  collector_healthy: boolean
  latest_sample_at: number | null
  latest_error: string | null
  history_db_bytes: number
  sample_interval_seconds: number
  active_window_seconds: number
  dau_tz_offset_minutes: number
  auto_start_collector: boolean
}

export type OnlineRange = '1h' | '24h' | '7d' | '30d' | 'all' | 'custom'
export interface OnlineQuery { range: OnlineRange; start?: number; end?: number; max_points?: number }
export interface DauQuery { days?: number; start_day?: string; end_day?: string }

export const API_BASE = '/api/v1'

export const getOverview = () => request<Overview>(`${API_BASE}/monitor/overview`)
export const getStatus = () => request<MonitorStatus>(`${API_BASE}/monitor/status`)
export const getOnline = (q: OnlineQuery) =>
  request<OnlineResponse>(`${API_BASE}/monitor/online${buildQuery({ ...q })}`)
export const getDau = (q: DauQuery) => request<DauResponse>(`${API_BASE}/monitor/dau${buildQuery({ ...q })}`)
export const collectNow = () =>
  request<{ at: number; count: number | null; error: string | null }>(`${API_BASE}/monitor/collect-now`, {
    method: 'POST',
  })

export const onlineCsvUrl = (q: OnlineQuery) =>
  `${API_BASE}/monitor/export/online.csv${buildQuery({ range: q.range, start: q.start, end: q.end })}`
export const dauCsvUrl = (q: DauQuery) => `${API_BASE}/monitor/export/dau.csv${buildQuery({ ...q })}`
