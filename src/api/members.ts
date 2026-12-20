import { request } from './client'
import type { Changes } from '../members/editor'
import type { GrowthDraft } from '../members/growth'

export interface MemberOverride {
  unitId: number
  changes: Changes
  growth?: GrowthDraft
  skillTemplate?: { sid: number; effect: number; trigger: number }
}

export interface MemberRevision {
  base_commit_sha: string
  target?: { repo: string; branch: string; path: string }
}

export function memberDestination(snapshot: MemberRevision | undefined, fallback: string) {
  const target = snapshot?.target
  const destination = target ? [target.repo, target.branch, target.path] : ['static-resources', fallback]
  if (snapshot) destination.push(snapshot.base_commit_sha.slice(0, 8))
  return destination.join(' · ')
}

/** One member's repository record at the latest GitHub HEAD, including read-only snapshots. */
export interface OverrideReadSnapshot {
  base_commit_sha: string | null
  target?: MemberRevision['target']
  record?: MemberOverride
  original?: { card?: unknown; native?: unknown; unit?: unknown } | null
  original_peer_ids: number[]
}

/** One member's repository record at the latest GitHub HEAD. `record` is absent for an unedited card. */
export interface OverrideSnapshot extends MemberRevision {
  record?: MemberOverride
  original?: { card?: unknown; native?: unknown; unit?: unknown } | null
  original_peer_ids?: number[]
}

interface MemberDocument {
  schema_version: 1
  base_client_version: '59.4'
  overrides: Record<string, MemberOverride>
}

export function writableSnapshot(snapshot: { base_commit_sha?: string | null; target?: MemberRevision['target'] }) {
  if (!snapshot.base_commit_sha) throw new Error('服务端未配置静态仓库，无法读取或写入覆盖配置')
  return snapshot as MemberRevision
}

const unitPath = (id: number) => '/api/v1/members/' + id + '/overrides'

function parsePeerIds(raw: unknown): number[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.some(id => typeof id !== 'number' || !Number.isInteger(id) || id <= 0)) {
    throw new Error('Invalid 59.4 member configuration')
  }
  return raw
}

/** Reads this member's `units/overrides/<id>/` record and HEAD peer group snapshot, allowing read-only mode. */
export async function readOverrideSnapshot(id: number, signal?: AbortSignal): Promise<OverrideReadSnapshot> {
  const raw = await request<{
    base_commit_sha: string | null; target?: MemberRevision['target']
    document: MemberOverride | Record<string, never> | null; original?: OverrideSnapshot['original']
    original_peer_ids?: unknown
  }>(unitPath(id), { signal })
  const record = raw.document && 'unitId' in raw.document && typeof raw.document.unitId === 'number'
    ? (raw.document as MemberOverride)
    : undefined
  if (record && record.unitId !== id) throw new Error('Invalid 59.4 member configuration')
  return {
    base_commit_sha: raw.base_commit_sha,
    target: raw.target,
    record,
    original: raw.original,
    original_peer_ids: parsePeerIds(raw.original_peer_ids),
  }
}

/** Reads only this member's `units/overrides/<id>/` record (plus any unmigrated legacy entry). */
export async function loadOverride(id: number, signal?: AbortSignal): Promise<OverrideSnapshot> {
  const snapshot = await readOverrideSnapshot(id, signal)
  const revision = writableSnapshot(snapshot)
  return { ...snapshot, ...revision }
}

/** Per-ID save. The server migrates the member out of legacy aggregates in the same commit. */
export async function saveOverride(base: string, document: MemberOverride, ids: number[]): Promise<OverrideSnapshot> {
  const raw = await request<MemberRevision & { document: MemberDocument }>(unitPath(document.unitId), {
    method: 'PUT', body: { base_commit_sha: base, document, sync_unit_ids: ids },
  })
  const doc = raw.document
  if (!raw.base_commit_sha || doc?.schema_version !== 1 || doc.base_client_version !== '59.4'
    || !doc.overrides || Array.isArray(doc.overrides) || typeof doc.overrides !== 'object') {
    throw new Error('Invalid 59.4 member configuration')
  }
  return { base_commit_sha: raw.base_commit_sha, target: raw.target, record: doc.overrides[document.unitId] }
}
