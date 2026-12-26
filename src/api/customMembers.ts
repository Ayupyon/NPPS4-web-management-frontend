import { request } from './client'
import { requireRevision } from './overlays'
import type { MemberRevision } from './members'
import type { CustomMember, Slot } from '../members/custom'

export interface CustomSnapshot extends MemberRevision {
  document: { schema_version: 1; base_client_version: '59.4'; members: Record<string, CustomMember> }
}
const path = '/api/v1/members/custom'
export function artwork(id: number, slot: Slot, cropped = false) {
  return path + '/' + id + '/art/' + slot + (cropped ? '?cropped=true' : '')
}
function checked<T extends CustomSnapshot>(snapshot: T): T {
  requireRevision(snapshot.revision)
  const doc = snapshot.document
  if (doc?.schema_version !== 1 || doc.base_client_version !== '59.4'
    || !doc.members || typeof doc.members !== 'object' || Array.isArray(doc.members))
    throw new Error('Invalid custom member catalog')
  return snapshot
}
export async function loadCustom() { return checked(await request<CustomSnapshot>(path)) }
export async function loadCustomMember(id: number) {
  const raw = await request<MemberRevision & { document: CustomMember }>(path + '/' + id)
  return checked({ revision: raw.revision,
    document: { schema_version: 1 as const, base_client_version: '59.4' as const, members: { [id]: raw.document } } })
}
export async function saveCustom(revision: number, id: number | undefined, document: CustomMember) {
  const raw = await request<MemberRevision & { id: number; document: CustomMember }>(id ? path + '/' + id : path, {
    method: id ? 'PUT' : 'POST', body: { expected_revision: requireRevision(revision), document },
  })
  if (!Number.isSafeInteger(raw.id) || raw.id < 1000001 || (id !== undefined && raw.id !== id) || !raw.document?.art?.main)
    throw new Error('Invalid saved custom member')
  return checked({ revision: raw.revision, id: raw.id,
    document: { schema_version: 1 as const, base_client_version: '59.4' as const, members: { [raw.id]: raw.document } } })
}
export function deleteCustom(id: number, revision: number) {
  return request<{ deleted: boolean; id: number; revision: number }>(`${path}/${id}?expected_revision=${requireRevision(revision)}`, { method: 'DELETE' })
}
