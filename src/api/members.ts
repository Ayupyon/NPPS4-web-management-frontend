import { request } from './client'
import type { Changes } from '../members/editor'
import type { GrowthDraft } from '../members/growth'

export interface MemberOverride {
  unitId: number
  changes: Changes
  growth?: GrowthDraft
  skillTemplate?: { sid: number; effect: number; trigger: number }
}

export interface OverrideSnapshot {
  base_commit_sha: string
  document: {
    schema_version: 1
    base_client_version: '59.4'
    overrides: Record<string, MemberOverride>
  }
}

function checked(snapshot: OverrideSnapshot) {
  const doc = snapshot.document
  if (!snapshot.base_commit_sha || doc?.schema_version !== 1 || doc.base_client_version !== '59.4'
    || !doc.overrides || Array.isArray(doc.overrides) || typeof doc.overrides !== 'object') {
    throw new Error('Invalid 59.4 member configuration')
  }
  return snapshot
}

export async function loadOverrides() {
  return checked(await request<OverrideSnapshot>('/api/v1/members/overrides'))
}

export async function saveOverride(base: string, document: MemberOverride, ids: number[]) {
  return checked(await request<OverrideSnapshot>('/api/v1/members/' + document.unitId + '/overrides', {
    method: 'PUT', body: { base_commit_sha: base, document, sync_unit_ids: ids },
  }))
}
