import { request } from './client'
import { directKey, labels, type Card, type Facet, type Filters, type PairArt, type StatRow } from '../members/catalog'

export type PreviewVariant = 'thumb' | 'medium' | 'card' | 'full'
export const pageSizes = [24, 48, 96] as const
export type PageSize = (typeof pageSizes)[number]

/** Server-built preview URLs. Official art is keyed `avatar_normal`, `normal`, `pair`, ...; custom art `main`, `awakened`. */
export type Previews = Record<string, string | string[]>
export interface UnitSummary extends Card { previews: Previews; paired: boolean }
export type FacetCounts = Record<Facet, Record<string, number>>
export interface UnitPage {
  items: UnitSummary[]
  total: number
  page: number
  page_size: number
  facets: FacetCounts
}
export interface UnitQuery {
  q?: string
  filters?: Filters
  /** `number`, `id`, `rarity`, `color`, `role` or `stat:<rank>:<hp|smile|pure|cool>`. */
  sort?: string
  direction?: 'asc' | 'desc'
  page?: number
  page_size?: PageSize
}

type SkillRow = [trigger: number, chance: number, amount: number, duration: number, limit: number | null, exp: number]
export interface UnitDetail {
  card: Card
  native: Record<string, unknown>
  /** Baseline before any committed edit. `null` for custom members. */
  original: {
    card: Card
    native: Record<string, unknown>
    growth?: number[][] | null
    skill_levels?: SkillRow[] | null
  } | null
  override: Record<string, unknown>
  growth: number[][] | null
  unit_level_limit_id: number | null
  limit_growth: Record<string, number[][]>
  skill_levels: SkillRow[] | null
  centers: Record<string, unknown>
  pairs: PairArt[]
  previews: Previews
  translations: { zh: Record<string, unknown>; en: Record<string, unknown> }
}
export type { StatRow }

export const unitsPath = '/api/v1/members/catalog'

export function unitListPath(query: UnitQuery = {}) {
  const params = new URLSearchParams()
  const set = (key: string, value: string | number | undefined) => {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }
  set('q', query.q?.trim())
  set('sort', query.sort)
  set('direction', query.direction)
  set('page', query.page)
  set('page_size', query.page_size)
  for (const [key, ids] of Object.entries(query.filters ?? {})) {
    if (ids !== undefined) params.set(key, ids.join(','))
  }
  const qs = params.toString()
  return unitsPath + (qs ? `?${qs}` : '')
}

const emptyFacets = () => Object.fromEntries(Object.keys(labels).map(key => [key, {}])) as FacetCounts

export const listUnits = (query: UnitQuery = {}, signal?: AbortSignal) => {
  if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'))
  const hasEmptyFilter = Object.values(query.filters ?? {}).some(ids => Array.isArray(ids) && ids.length === 0)
  if (hasEmptyFilter && !directKey(query.q ?? '')) {
    return Promise.resolve<UnitPage>({
      items: [],
      total: 0,
      page: 1,
      page_size: query.page_size ?? 24,
      facets: emptyFacets(),
    })
  }
  return request<UnitPage>(unitListPath(query), { signal })
}

export const unitDetail = (id: number, signal?: AbortSignal) =>
  request<UnitDetail>(unitsPath + '/' + id, { signal })

const previewsPath = '/api/v1/previews/'
/** Previews are served as content-addressed WebP in `thumb`, `medium` (`card`) and `full` sizes. */
export function previewUrl(path: string, variant: PreviewVariant = 'full') {
  const base = path.startsWith(previewsPath) ? path : previewsPath + path.replace(/^\/+/, '')
  return base + (base.includes('?') ? '&' : '?') + 'variant=' + variant
}

/** Official unit art follows `units/official/<id>/<role>.png` even before the list response is available. */
export const unitPreviewPath = (id: number, role: string) => `units/official/${id}/${role}.png`
export const framePreview = (name: string) => previewUrl(`frames/${name}.png`, 'full')
export const eventPreview = (id: string, role: 'banner' | 'background', variant: PreviewVariant = 'medium') =>
  previewUrl(`events/definitions/${id}/assets/${role}.png`, variant)

/** Pick the preview of a unit role. Unknown roles resolve from the unit id. */
export function cardPreview(card: Pick<Card, 'id'> & { previews?: Previews }, role: string, variant: PreviewVariant) {
  if (!role) return undefined
  const value = card.previews?.[role]
  const url = typeof value === 'string' ? value : card.id < 1000001 ? previewsPath + unitPreviewPath(card.id, role) : undefined
  return url ? previewUrl(url, variant) : undefined
}
