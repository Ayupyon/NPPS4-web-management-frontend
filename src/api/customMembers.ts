import { request } from './client'
import type { MemberRevision } from './members'
import type { CustomMember, Slot } from '../members/custom'

export interface CustomSnapshot extends MemberRevision {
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
function checked<T extends CustomSnapshot>(snapshot: T): T {
  const doc = snapshot.document
  if (!snapshot.base_commit_sha || doc?.schema_version !== 1 || doc.base_client_version !== '59.4'
    || !doc.members || typeof doc.members !== 'object' || Array.isArray(doc.members)) {
    throw new Error('Invalid custom member catalog')
  }
  return snapshot
}
export async function loadCustom() {
  return checked(await request<CustomSnapshot>(path))
}
/** Reads one member's `units/custom/<id>/unit.json` without loading the other custom members. */
export async function loadCustomMember(id: number) {
  const raw = await request<MemberRevision & { document: CustomMember }>(path + '/' + id)
  return checked<CustomSnapshot>({
    ...raw,
    document: { schema_version: 1, base_client_version: '59.4', members: { [id]: raw.document } },
  })
}
export async function saveCustom(base: string, id: number | undefined, document: CustomMember) {
  const saved = checked(await request<CustomSnapshot & {id: number}>(id ? path + '/' + id : path, {
    method: id ? 'PUT' : 'POST', body: { base_commit_sha: base, document },
  }))
  if (!Number.isSafeInteger(saved.id) || saved.id < 1000001 || (id !== undefined && saved.id !== id)
    || !saved.document.members[saved.id]?.art?.main) {
    throw new Error('Invalid saved custom member')
  }
  return saved
}
