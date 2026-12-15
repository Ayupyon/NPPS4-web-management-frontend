import { request } from './client'
import type { CustomMember, Slot } from '../members/custom'

export interface CustomSnapshot {
  base_commit_sha: string
  document: {
    schema_version: 1
    base_client_version: '59.4'
    members: Record<string, CustomMember>
  }
}
const path = '/api/v1/members/custom'
export function artwork(id: number, slot: Slot, ref: string, cropped = false) {
  return path + '/' + id + '/art/' + slot + '?ref=' + encodeURIComponent(ref) + (cropped ? '&cropped=true' : '')
}
export async function loadCustom() {
  const snapshot = await request<CustomSnapshot>(path)
  const doc = snapshot.document
  if (!snapshot.base_commit_sha || doc?.schema_version !== 1 || doc.base_client_version !== '59.4'
    || !doc.members || typeof doc.members !== 'object' || Array.isArray(doc.members)) {
    throw new Error('Invalid custom member catalog')
  }
  return snapshot
}
export function saveCustom(base: string, id: number | undefined, document: CustomMember) {
  return request<CustomSnapshot & {id: number}>(id ? path + '/' + id : path, {
    method: id ? 'PUT' : 'POST', body: { base_commit_sha: base, document },
  })
}
