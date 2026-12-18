import { request } from './client'
import { listItems, type ItemKind, type ItemSummary } from './items'

interface Chart {
  live_setting_id: number; difficulty: number; stage_level: number; attribute_icon_id: number
  s_rank_combo: number; swing_flag: number; ac_flag: number; live_icon_asset: string
}
interface Track {
  live_track_id: number; name: string; name_en: string | null; member_category: number
  live_time: number; charts: Chart[]; daily: boolean
}
interface Snapshot {
  base_commit_sha: string
  target: { repo: string; branch: string; path: string }
  document: { templates: Record<string, unknown>; events: Record<string, unknown> }
}
export interface EventCatalog extends Snapshot {
  write_configured: boolean
  tracks: Track[]
  jpRewards: Record<string, unknown>
  prizes: string[]
}

const endpoint = '/api/v1/events'
export const loadEvents = () => request<EventCatalog>(endpoint)
export const images = (id: string, sha: string) =>
  request<{ images: string[] }>(endpoint + '/' + id + '/images?base_commit_sha=' + encodeURIComponent(sha))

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

export function eventAction(id: string, action: string, sha: string) {
  return request<{ base_commit_sha: string }>(endpoint + '/' + id + '/' + action, {
    method: 'POST', body: { base_commit_sha: sha },
  })
}

export const deployment = () => request(endpoint + '/deployment')
export const preset = (kind: string) => request(endpoint + '/presets/' + kind)
