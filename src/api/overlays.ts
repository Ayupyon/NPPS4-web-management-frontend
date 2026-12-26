import { downloadCsv, request } from './client'

export interface OverlayChange { kind: string; entry_key: string; gameplay_affecting: boolean }
export interface OverlaySnapshot { snapshot_id: number; revision: number; generation: string; created_at: string }
export interface OverlayStatus {
  revision: number
  applied_revision: number
  pending_apply: boolean
  dirty_domains: string[]
  gameplay_dirty: boolean
  diff_summary: Record<string, { added: OverlayChange[]; updated: OverlayChange[]; deleted: OverlayChange[] }>
  snapshots: OverlaySnapshot[]
  base_release_tag: string | null
  apply_status: { state: string; revision?: number; generation?: string; error?: string } | null
}

export function validRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}
export function requireRevision(value: unknown): number {
  if (!validRevision(value)) throw new Error('服务端未返回有效版本，请重新加载')
  return value
}
export function countChanges(status: Pick<OverlayStatus, 'diff_summary'>): number {
  return Object.values(status.diff_summary ?? {}).reduce((total, diff) =>
    total + (diff.added?.length ?? 0) + (diff.updated?.length ?? 0) + (diff.deleted?.length ?? 0), 0)
}
export function staleRevision(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null
  const e = error as { status?: number; body?: { current_revision?: unknown } }
  return e.status === 409 && validRevision(e.body?.current_revision) ? e.body.current_revision : null
}
export const getOverlayStatus = () => request<OverlayStatus>('/api/v1/overlays/status')
export const overlayAction = (action: 'apply' | 'discard' | 'rollback', revision: number, snapshotId?: number) =>
  request<unknown>('/api/v1/overlays/' + action, {
    method: 'POST', body: { expected_revision: requireRevision(revision), ...(snapshotId === undefined ? {} : { snapshot_id: snapshotId }) },
  })
export const exportOverlay = () => downloadCsv('/api/v1/overlays/export', 'overlays.sqlite')
