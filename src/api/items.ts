import { ApiError, buildQuery, request } from './client'
import {
  assertSafeItemId,
  detectUnsafeJsonItemIds,
  type ItemDetail,
  type ItemDocument,
  type ItemKind,
  type ItemOrigin,
  type ItemStatusFilter,
  type ItemSummary,
  type SubtypeOption,
} from '../itemUtils'

export * from '../itemUtils'

export interface ItemListQuery {
  kind?: ItemKind
  q?: string
  subtype?: string
  origin?: ItemOrigin
  status?: ItemStatusFilter
  page?: number
  page_size?: number
}

export interface ItemListResponse {
  items: ItemSummary[]
  total: number
  page: number
  page_size: number
  subtypes: SubtypeOption[]
}

export interface ItemEditRequest {
  document: ItemDocument
  base_commit_sha?: string | null
  commit_message?: string
  asset_uploads?: Record<string, string>
  asset_deletes?: string[]
}

export interface ArchiveEditRequest {
  archived: boolean
  base_commit_sha: string
}

export interface RestoreEditRequest {
  base_commit_sha: string
}

export interface ItemMutationResult {
  kind: ItemKind
  item_id: number
  commit_sha: string
  document: ItemDocument | null
  deleted: boolean
}

function assertSafeResponseIds(rawText: string): void {
  const unsafe = detectUnsafeJsonItemIds(rawText)
  if (unsafe.length > 0) {
    throw new ApiError(
      `服务端返回的道具 ID 超出浏览器安全整数精度范围（${unsafe.join(', ')}），已阻止加载以避免操作错误道具`,
      422,
    )
  }
}

export function listItems(query: ItemListQuery = {}): Promise<ItemListResponse> {
  return request<ItemListResponse>(`/api/v1/items${buildQuery({ ...query })}`, {
    rawValidator: assertSafeResponseIds,
  })
}

export function getItemDetail(kind: ItemKind, itemId: number): Promise<ItemDetail> {
  assertSafeItemId(itemId)
  return request<ItemDetail>(`/api/v1/items/${kind}/${itemId}`, {
    rawValidator: assertSafeResponseIds,
  })
}

export function createItem(kind: ItemKind, body: ItemEditRequest): Promise<ItemMutationResult> {
  return request<ItemMutationResult>(`/api/v1/items/${kind}`, {
    method: 'POST',
    body,
    rawValidator: assertSafeResponseIds,
  })
}

export function updateItem(kind: ItemKind, itemId: number, body: ItemEditRequest): Promise<ItemMutationResult> {
  assertSafeItemId(itemId)
  return request<ItemMutationResult>(`/api/v1/items/${kind}/${itemId}`, {
    method: 'PUT',
    body,
    rawValidator: assertSafeResponseIds,
  })
}

export function archiveItem(kind: ItemKind, itemId: number, body: ArchiveEditRequest): Promise<ItemMutationResult> {
  assertSafeItemId(itemId)
  return request<ItemMutationResult>(`/api/v1/items/${kind}/${itemId}/archive`, {
    method: 'PATCH',
    body,
    rawValidator: assertSafeResponseIds,
  })
}

export function restoreItem(kind: ItemKind, itemId: number, body: RestoreEditRequest): Promise<ItemMutationResult> {
  assertSafeItemId(itemId)
  return request<ItemMutationResult>(`/api/v1/items/${kind}/${itemId}/restore`, {
    method: 'POST',
    body,
    rawValidator: assertSafeResponseIds,
  })
}

export function deleteItem(
  kind: ItemKind,
  itemId: number,
  opts: { force?: boolean; base_commit_sha?: string | null } = {},
): Promise<ItemMutationResult> {
  assertSafeItemId(itemId)
  const qs = buildQuery({
    force: opts.force ? 'true' : undefined,
    base_commit_sha: opts.base_commit_sha ?? undefined,
  })
  return request<ItemMutationResult>(`/api/v1/items/${kind}/${itemId}${qs}`, {
    method: 'DELETE',
    rawValidator: assertSafeResponseIds,
  })
}
