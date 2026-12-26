import { request } from './client'
import { requireRevision } from './overlays'
import type { Changes } from '../members/editor'
import type { GrowthDraft } from '../members/growth'

export interface MemberOverride {
  unitId: number
  changes: Changes
  growth?: GrowthDraft
  skillTemplate?: { sid: number; effect: number; trigger: number }
}
export interface MemberRevision { revision: number }
export function memberDestination(snapshot: MemberRevision | undefined) {
  return snapshot ? `本地覆盖 · 版本 ${snapshot.revision}` : '本地覆盖'
}
export interface OverrideReadSnapshot extends MemberRevision {
  record?: MemberOverride
  original?: { card?: unknown; native?: unknown; unit?: unknown } | null
  original_peer_ids: number[]
}
export interface OverrideSnapshot extends MemberRevision {
  record?: MemberOverride
  original?: OverrideReadSnapshot['original']
  original_peer_ids?: number[]
}
interface MemberDocument {
  schema_version: 1
  base_client_version: '59.4'
  overrides: Record<string, MemberOverride>
}
export function writableSnapshot(snapshot: MemberRevision) {
  requireRevision(snapshot.revision)
  return snapshot
}
const unitPath = (id: number) => '/api/v1/members/' + id + '/overrides'
export async function readOverrideSnapshot(id: number, signal?: AbortSignal): Promise<OverrideReadSnapshot> {
  const raw = await request<{
    revision: number; document: MemberOverride | Record<string, never> | null
    original?: OverrideSnapshot['original']; original_peer_ids?: unknown
  }>(unitPath(id), { signal })
  requireRevision(raw.revision)
  const peers = raw.original_peer_ids ?? []
  if (!Array.isArray(peers) || peers.some(id => typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0))
    throw new Error('Invalid 59.4 member configuration')
  const record = raw.document && 'unitId' in raw.document && typeof raw.document.unitId === 'number'
    ? raw.document as MemberOverride : undefined
  if (record && record.unitId !== id) throw new Error('Invalid 59.4 member configuration')
  return { revision: raw.revision, record, original: raw.original, original_peer_ids: peers }
}
export const loadOverride = readOverrideSnapshot
export async function saveOverride(revision: number, document: MemberOverride, ids: number[]): Promise<OverrideSnapshot> {
  const raw = await request<MemberRevision & { document: MemberDocument }>(unitPath(document.unitId), {
    method: 'PUT', body: { expected_revision: requireRevision(revision), document, sync_unit_ids: ids },
  })
  const doc = raw.document
  requireRevision(raw.revision)
  if (doc?.schema_version !== 1 || doc.base_client_version !== '59.4'
    || !doc.overrides || Array.isArray(doc.overrides) || typeof doc.overrides !== 'object')
    throw new Error('Invalid 59.4 member configuration')
  return { revision: raw.revision, record: doc.overrides[document.unitId] }
}
