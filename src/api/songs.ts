import type { RandomChart } from '../randomChart'
import { ApiError, buildQuery, request } from './client'

/* ------------------------------------------------------------------ */
/* Types (see Phase 2 shared API contract)                             */
/* ------------------------------------------------------------------ */

export type SongOrigin = 'official' | 'custom'
export type SongStatusFilter = 'enabled' | 'disabled' | 'archived' | 'all'
export type EntryMode = 'normal' | 'special'

/* ---- 1. Static assets sync status ---- */

export interface LatestWorkflow {
  status: string // queued | in_progress | completed
  conclusion: string | null // success | failure | ...
  html_url: string | null
  updated_at: string | null
  head_sha: string | null
}

export interface SyncStatus {
  catalog_configured: boolean
  github_configured: boolean
  github_repo: string | null
  github_branch: string | null
  active_revision: string | null
  active_built_at: string | null
  active_track_count: number | null
  github_head_sha: string | null
  github_head_message: string | null
  in_sync: boolean | null
  /** Per module (`units`, `items`, `songs`, `events`) comparison of GitHub HEAD with the installed release. */
  modules?: Record<string, ModuleDeployment>
  pending_deployment?: boolean
  latest_workflow: LatestWorkflow | null
  error: string | null
}

export interface ModuleDeployment {
  active_revision: string | null
  github_head_sha: string | null
  in_sync: boolean
  pending_deployment: boolean
}

export interface SyncNowResponse {
  triggered: boolean
  trigger_file: string
  triggered_at: string
}

/* ---- 2. Song list ---- */

export interface SongDifficultySummary {
  random_chart?: RandomChart
  difficulty: number
  stage_level: number
  attribute_icon_id: number
  modes: string[]
}

export interface SongListItem {
  live_track_id: number
  origin: SongOrigin
  enabled: boolean
  archived: boolean
  name: string
  name_en: string | null
  name_kana: string | null
  member_category: number | null
  live_time: number | null
  cover_asset: string | null
  attributes: number[]
  difficulties: SongDifficultySummary[]
  has_normal: boolean
  has_special: boolean
  in_rotation: boolean
  has_custom_assets: boolean
}

export interface SongListResponse {
  total: number
  page: number
  page_size: number
  items: SongListItem[]
}

export interface SongListQuery {
  q?: string
  member_category?: number
  attribute?: number
  origin?: SongOrigin
  random_enabled?: 0 | 1
  status?: SongStatusFilter
  page?: number
  page_size?: number
}

/* ---- Track document ---- */

export interface GoalReward {
  live_goal_reward_id?: number
  template: string
  overrides?: Record<string, unknown>
}

/** `goal_rewards` is always an array of `{template, overrides}` (matches backend `song_validation.Reward`). */
export type GoalRewards = GoalReward[]

export interface TrackEntry {
  mode: EntryMode | string
  live_difficulty_id: number | null
  live_setting_id?: number | null
  enabled: boolean
  capital_type: number
  capital_value: number
  default_unlocked_flag: number
  c_rank_complete: number
  b_rank_complete: number
  a_rank_complete: number
  s_rank_complete: number
  exclude_clear_count_flag: number
  exclude_effort_point_flag: number
  exclude_live_bonus_flag: number
  goal_rewards: GoalRewards
}

export interface TrackSetting {
  random_chart?: RandomChart
  live_setting_id: number | null
  live_track_id?: number | null
  difficulty: number
  stage_level: number
  attribute_icon_id: number
  live_icon_asset: string | null
  live_icon_asset_en: string | null
  asset_movie_id: number | null
  asset_background_id: number | null
  notes_setting_asset: string | null
  notes_setting_asset_en: string | null
  c_rank_score: number
  b_rank_score: number
  a_rank_score: number
  s_rank_score: number
  c_rank_combo: number
  b_rank_combo: number
  a_rank_combo: number
  s_rank_combo: number
  ac_flag: number
  swing_flag: number
  lane_count: number
  /** Chart file names declared absent upstream; must be cleared when a chart is uploaded for the setting. */
  missing_beatmaps?: string[]
  entries: TrackEntry[]
}

export interface Track {
  live_track_id: number | null
  origin: SongOrigin
  enabled: boolean
  archived: boolean
  name: string
  name_en: string | null
  /** Required by the backend (`str`); may be an empty string. */
  name_kana: string
  name_kana_en: string | null
  member_category: number | null
  /** Required by the backend (`int`). */
  member_tag_id: number
  unit_type_id: number | null
  live_time: number
  title_asset: string | null
  title_asset_en: string | null
  sound_asset: string | null
  /** virtual client asset path -> local file name under the track's `assets/` folder */
  asset_overrides: Record<string, string>
  settings: TrackSetting[]
}

export interface SongReferences {
  live_clear_count: number
  normal_unlock_count: number
  live_replay_count: number
  event_references: unknown[]
  can_hard_delete: boolean
  hard_delete_block_reason: string | null
}

export interface SongDetail {
  base_commit_sha: string | null
  track: Track
  references: SongReferences
}

export interface RewardTemplate {
  name: string
  reward_count: number
  rewards: unknown[]
}

export interface RewardTemplatesResponse {
  templates: RewardTemplate[]
}

export interface LiveNote {
  timing_sec: number
  notes_attribute: number
  notes_level: number
  effect: number
  effect_value: number
  position: number
  speed?: number
  vanish?: number
}

/* ---- 3. Mutations ---- */

export interface AssetUpload {
  content_base64: string
  content_type: string
}

export interface SongSaveRequest {
  base_commit_sha?: string | null
  commit_message?: string
  track: Track
  chart_uploads: Record<string, LiveNote[]>
  chart_deletes: string[]
  asset_uploads: Record<string, AssetUpload>
  asset_deletes: string[]
}

export interface SongSaveResponse {
  live_track_id: number
  commit_sha: string
  warnings: string[]
}

export interface SongStatusPatch {
  enabled?: boolean
  archived?: boolean
  base_commit_sha?: string | null
}

export interface SongStatusResponse {
  live_track_id: number
  enabled: boolean
  archived: boolean
  commit_sha: string
}

export interface SongDeleteResponse {
  deleted: boolean
  live_track_id: number
  commit_sha: string
}

/* ---- 4. Beatmap validation & rotations ---- */

export interface ValidateBeatmapRequest {
  notes: LiveNote[]
  capital_value?: number
  ac_flag?: number
}

export interface DensityBin {
  second: number
  count: number
}

export interface BeatmapStats {
  total_notes: number
  tap_notes: number
  hold_notes: number
  swing_notes: number
  star_notes: number
  duration_sec: number
  has_variable_speed: boolean
  recommended_combos: { c: number; b: number; a: number; s: number }
  density_bins: DensityBin[]
}

export interface ValidateBeatmapResponse {
  random_error?: string | null
  valid: boolean
  errors: string[]
  warnings: string[]
  stats: BeatmapStats | null
}

export interface RotationRow {
  rotation_group_id: number
  live_difficulty_id: number
  base_date: string
}

/** A selectable special (`special_live_m`) entry from the installed local `live.db_`. */
export interface SpecialEntry {
  live_difficulty_id: number
  live_track_id: number
  name: string | null
  name_en: string | null
  difficulty: number
  stage_level: number
  ac_flag: number | null
  disabled: boolean
}

export interface RotationsResponse {
  base_commit_sha: string | null
  rotations: RotationRow[]
  /** Sorted by `live_track_id`, `difficulty`. Empty when no local `live.db_` is installed. */
  special_entries: SpecialEntry[]
  /** `gameplay.game_day_offset_minutes`; same offset the server uses for the daily rotation. */
  game_day_offset_minutes: number
  /** `util.get_days_since_unix()`: the server's current game day (days since epoch, offset applied). */
  current_game_day: number
  /** Server time in Unix seconds, sampled together with `current_game_day`. */
  server_timestamp: number
}

export interface RotationsUpdateRequest {
  base_commit_sha: string | null
  commit_message?: string
  rotations: RotationRow[]
}

export interface RotationsUpdateResponse {
  commit_sha: string
  warnings: string[]
}

/* ------------------------------------------------------------------ */
/* Functions                                                           */
/* ------------------------------------------------------------------ */

export function getSyncStatus(): Promise<SyncStatus> {
  return request<SyncStatus>('/api/v1/assets/sync-status')
}

export function triggerSyncNow(): Promise<SyncNowResponse> {
  return request<SyncNowResponse>('/api/v1/assets/sync-now', { method: 'POST' })
}

export function listSongs(query: SongListQuery = {}): Promise<SongListResponse> {
  return request<SongListResponse>(`/api/v1/songs${buildQuery({ ...query })}`)
}

export function getSongDetail(trackId: number): Promise<SongDetail> {
  return request<SongDetail>(`/api/v1/songs/${trackId}`)
}

export function getRewardTemplates(): Promise<RewardTemplatesResponse> {
  return request<RewardTemplatesResponse>('/api/v1/songs/reward-templates')
}

export function getSongChart(trackId: number, filename: string): Promise<LiveNote[]> {
  return request<LiveNote[]>(`/api/v1/songs/${trackId}/charts/${encodeURIComponent(filename)}`)
}

export function createSong(body: SongSaveRequest): Promise<SongSaveResponse> {
  return request<SongSaveResponse>('/api/v1/songs', { method: 'POST', body })
}

export function updateSong(trackId: number, body: SongSaveRequest): Promise<SongSaveResponse> {
  return request<SongSaveResponse>(`/api/v1/songs/${trackId}`, { method: 'PUT', body })
}

export function patchSongStatus(trackId: number, body: SongStatusPatch): Promise<SongStatusResponse> {
  return request<SongStatusResponse>(`/api/v1/songs/${trackId}/status`, { method: 'PATCH', body })
}

export function deleteSong(trackId: number): Promise<SongDeleteResponse> {
  return request<SongDeleteResponse>(`/api/v1/songs/${trackId}`, { method: 'DELETE' })
}

export function validateBeatmap(body: ValidateBeatmapRequest): Promise<ValidateBeatmapResponse> {
  return request<ValidateBeatmapResponse>('/api/v1/songs/validate-beatmap', { method: 'POST', body })
}

export function getRotations(): Promise<RotationsResponse> {
  return request<RotationsResponse>('/api/v1/songs/rotations')
}

export function updateRotations(body: RotationsUpdateRequest): Promise<RotationsUpdateResponse> {
  return request<RotationsUpdateResponse>('/api/v1/songs/rotations', { method: 'PUT', body })
}

/** Same-origin URL that streams a virtual client asset (`assets/sound/...`, `assets/image/live/...`). */
export function previewAssetUrl(path: string): string {
  return `/api/v1/songs/preview-asset?path=${encodeURIComponent(path)}`
}

/* ------------------------------------------------------------------ */
/* Shared UI helpers                                                   */
/* ------------------------------------------------------------------ */

export interface DescribedError {
  message: string
  lines: string[]
  status: number
}

/** Turn an ApiError (incl. FastAPI 422 lists) into a headline + detail lines. */
export function describeError(e: unknown, fallback = '操作失败'): DescribedError {
  if (!(e instanceof ApiError)) return { message: fallback, lines: [], status: -1 }
  let lines: string[] = []
  if (e.detail.startsWith('[')) {
    try {
      const arr = JSON.parse(e.detail) as unknown
      if (Array.isArray(arr)) {
        lines = arr.map((x) => {
          if (x && typeof x === 'object') {
            const o = x as { loc?: unknown[]; msg?: string }
            const loc = Array.isArray(o.loc) ? o.loc.filter((p) => p !== 'body').join('.') : ''
            return loc ? `${loc}: ${o.msg ?? ''}` : String(o.msg ?? JSON.stringify(x))
          }
          return String(x)
        })
      }
    } catch {
      /* keep raw */
    }
  }
  if (e.status === 422 && lines.length === 0 && e.detail) {
    lines = e.detail
      .split('; ')
      .map((x) => x.trim())
      .filter(Boolean)
  }
  let message = e.message
  if (e.status === 409) message = `冲突：${e.message}`
  else if (e.status === 422) message = '校验未通过'
  else if (e.status === 503) message = `服务不可用：${e.message}`
  return { message, lines, status: e.status }
}

export const MEMBER_CATEGORIES: { value: number; label: string }[] = [
  { value: 1, label: "μ's" },
  { value: 2, label: 'Aqours' },
  { value: 3, label: '虹ヶ咲' },
  { value: 4, label: 'Liella!' },
  { value: 0, label: '其他' },
]

export function memberCategoryLabel(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—'
  return MEMBER_CATEGORIES.find((c) => c.value === v)?.label ?? `分类 ${v}`
}

export const ATTRIBUTES: { id: number; key: 'smile' | 'pure' | 'cool'; label: string; color: string; soft: string }[] = [
  { id: 1, key: 'smile', label: 'Smile', color: '#ff4f9a', soft: '#ffe3f0' },
  { id: 2, key: 'pure', label: 'Pure', color: '#1fbf75', soft: '#dcf7ea' },
  { id: 3, key: 'cool', label: 'Cool', color: '#2d9cf0', soft: '#deefff' },
]

export function attributeOf(id: number | null | undefined) {
  return ATTRIBUTES.find((a) => a.id === id)
}

export const DIFFICULTIES: { value: number; code: string; label: string }[] = [
  { value: 1, code: 'E', label: 'Easy' },
  { value: 2, code: 'N', label: 'Normal' },
  { value: 3, code: 'H', label: 'Hard' },
  { value: 4, code: 'EX', label: 'Expert' },
  { value: 6, code: 'M', label: 'Master' },
]

export function difficultyCode(v: number): string {
  return DIFFICULTIES.find((d) => d.value === v)?.code ?? `D${v}`
}

export function difficultyLabel(v: number): string {
  return DIFFICULTIES.find((d) => d.value === v)?.label ?? `Difficulty ${v}`
}

export const MARATHON_LP_COSTS = [5, 10, 15, 25]
