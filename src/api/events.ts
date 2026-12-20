import { request } from './client'
import { listItems, type ItemKind, type ItemSummary } from './items'
import { getSongDetail, listSongs, triggerSyncNow, type ModuleDeployment, type SongListItem, type SyncNowResponse } from './songs'

export interface EventChart {
  live_setting_id: number | null; difficulty: number; stage_level: number; attribute_icon_id: number
  s_rank_combo: number; swing_flag: number; ac_flag: number; live_icon_asset: string
}
export interface EventTrack {
  live_track_id: number; name: string; name_en: string | null; member_category: number
  live_time: number; charts: EventChart[]; daily: boolean; detailed?: boolean
}
interface Snapshot {
  base_commit_sha: string | null
  target: { repo: string; branch: string; path: string } | null
  document: { templates: Record<string, unknown>; events: Record<string, unknown> }
}
export interface EventSummary {
  id: string
  name: string
  k: number
  revision?: number
  state?: string
  published_event_id?: number | null
  published_revision?: number | null
  published_saved_revision?: number | null
  schedule?: { start_at?: string; end_at?: string; settle_until?: string; close_at?: string }
  times?: string[]
  previews?: { banner?: string; background?: string }
  [key: string]: unknown
}
export interface EventCatalog extends Snapshot {
  events?: EventSummary[]
  templates?: Record<string, unknown>
  presets?: Record<string, unknown>
  reward_references?: Record<string, unknown>
  modules?: Record<string, ModuleDeployment>
  write_configured: boolean
  tracks?: EventTrack[]
  jpRewards: Record<string, unknown>
  prizes: string[]
}
export interface EventDetailResponse {
  base_commit_sha: string | null
  target: { repo: string; branch: string; path: string } | null
  document: Record<string, unknown>
}
export interface TemplateDetailResponse {
  base_commit_sha: string | null
  target: { repo: string; branch: string; path: string } | null
  document: Record<string, unknown>
}
export interface EventDeployment {
  base_commit_sha: string | null
  entries: Record<string, Record<string, unknown>>
  installed: Record<string, Record<string, unknown>>
  status: Record<string, unknown>
  workflow: Record<string, unknown>
  modules?: Record<string, ModuleDeployment>
  active_revision?: string | null
  github_head_sha?: string | null
  in_sync?: boolean
  pending_deployment?: boolean
}

const endpoint = '/api/v1/events'
export const loadEvents = () => request<EventCatalog>(endpoint)
export const eventDetail = (id: string) => request<EventDetailResponse>(endpoint + '/' + encodeURIComponent(id))
export const templateDetail = (id: string) =>
  request<TemplateDetailResponse>(endpoint + '/templates/' + encodeURIComponent(id))
export const images = (id: string, sha: string) =>
  request<{ images: string[] }>(endpoint + '/' + encodeURIComponent(id) + '/images?base_commit_sha=' + encodeURIComponent(sha))

export function saveTemplate(sha: string, template: object) {
  return request<Snapshot>(endpoint + '/templates', {
    method: 'PUT', body: { template, base_commit_sha: sha },
  })
}

export function saveEvent(sha: string, id: string, revision: number | null, event: object, images: (string | null)[]) {
  return request<Snapshot>(endpoint, {
    method: 'PUT', body: { id, event, images, expected_revision: revision, base_commit_sha: sha },
  })
}

export async function loadItems() {
  async function read(kind: ItemKind) {
    const items: ItemSummary[] = []
    let total: number | undefined
    for (let page = 1; ; page++) {
      const data = await listItems({ kind, status: 'active', page, page_size: 96 })
      total ??= data.total
      if (data.page !== page || data.total !== total || data.items.some(i => i.kind !== kind || i.archived))
        throw Error('道具目录已变动，请重试')
      items.push(...data.items)
      if (items.length === total) return items
      if (!data.items.length || items.length > total) throw Error('道具目录不完整')
    }
  }
  return (await Promise.all([read('general'), read('recovery')])).flat()
}

export async function loadTracks(): Promise<EventTrack[]> {
  const tracks: EventTrack[] = []
  let total: number | undefined
  for (let page = 1; ; page++) {
    const data = await listSongs({ status: 'enabled', page, page_size: 100 })
    total ??= data.total
    for (const item of data.items as (SongListItem & { charts?: EventChart[] })[]) {
      const hasFullCharts = Array.isArray(item.charts)
      tracks.push({
        live_track_id: item.live_track_id,
        name: item.name,
        name_en: item.name_en,
        member_category: item.member_category ?? 0,
        live_time: item.live_time ?? 0,
        daily: item.in_rotation,
        detailed: hasFullCharts,
        charts: hasFullCharts ? item.charts! : item.difficulties.map(d => ({
          live_setting_id: null,
          difficulty: d.difficulty,
          stage_level: d.stage_level,
          attribute_icon_id: d.attribute_icon_id,
          s_rank_combo: 0,
          swing_flag: 0,
          ac_flag: 0,
          live_icon_asset: item.cover_asset ?? '',
        })),
      })
    }
    if (tracks.length >= total || !data.items.length) return tracks
  }
}

export async function loadTrackDetail(trackId: number, daily = false): Promise<EventTrack> {
  const { track } = await getSongDetail(trackId)
  const charts: EventChart[] = track.settings
    .filter(s => s.difficulty !== 5 && (!Array.isArray(s.entries) || !s.entries.length || s.entries.some(e => e.enabled)))
    .map(s => ({
      live_setting_id: s.live_setting_id ?? null,
      difficulty: s.difficulty,
      stage_level: s.stage_level,
      attribute_icon_id: s.attribute_icon_id,
      s_rank_combo: s.s_rank_combo ?? 0,
      swing_flag: s.swing_flag ?? 0,
      ac_flag: s.ac_flag ?? 0,
      live_icon_asset: s.live_icon_asset ?? '',
    }))
  return {
    live_track_id: track.live_track_id ?? trackId,
    name: track.name,
    name_en: track.name_en,
    member_category: track.member_category ?? 0,
    live_time: track.live_time ?? 0,
    daily,
    detailed: true,
    charts,
  }
}

export function eventAction(id: string, action: string, sha: string) {
  return request<{ base_commit_sha: string }>(endpoint + '/' + encodeURIComponent(id) + '/' + action, {
    method: 'POST', body: { base_commit_sha: sha },
  })
}

export const deployment = () => request<EventDeployment>(endpoint + '/deployment')
export const preset = (kind: string) => request<{ rules: Record<string, unknown> }>(endpoint + '/presets/' + encodeURIComponent(kind))
export const syncNow = (): Promise<SyncNowResponse> => triggerSyncNow()
