export type ItemKind = 'general' | 'recovery'
export type ItemOrigin = 'official' | 'custom'
export type ItemStatusFilter = 'all' | 'active' | 'archived'

export const CUSTOM_ITEM_MIN_ID = 1000001
export const PROTECTED_GENERAL_IDS = [2, 3, 4] as const
export const EXPIRE_ADD_TYPE: Record<ItemKind, number> = {
  general: 1000,
  recovery: 8000,
}
export const PAGE_SIZE_OPTIONS = [24, 48, 96] as const
export const DEFAULT_PAGE_SIZE = 24
export const MAX_PNG_BYTES = 20 * 1024 * 1024

export const SUBTYPE_LABELS_ZH: Record<string, string> = {
  currency: '核心货币',
  scouting_ticket: '招募券',
  general: '常规道具',
  recovery_percentage: 'LP 百分比回复',
  recovery_fixed: 'LP 固定值回复',
  buff: '增益道具',
  unit_reinforce: '社员强化',
  unit_enhance: '社员养成',
  change_delegate: '看板切换',
  user_rank_up: '等级提升',
  lottery_ticket: '抽奖券',
  item_exchange: '道具兑换',
}

export interface GeneralItem {
  item_id: number | null
  item_tab_id: number
  name: string | null
  name_en: string | null
  item_category_id: number | null
  item_sub_category_id: number | null
  effect_value: number | null
  image_asset: string | null
  image_asset_en: string | null
  icon_image_asset: string | null
  icon_image_asset_en: string | null
  description: string | null
  description_en: string | null
  rank: number | null
  enhancement_exp_id: number | null
  enhancement_pattern_id: number | null
  merchandise_group_id: number | null
  merchandise_flag: number
  release_tag: string | null
  _encryption_release_id: number | null
}

export interface RecoveryItem {
  recovery_item_id: number | null
  name: string
  name_en: string | null
  recovery_type: 1 | 2
  recovery_value: number
  small_asset: string | null
  small_asset_en: string | null
  middle_asset: string | null
  middle_asset_en: string | null
  large_asset: string | null
  large_asset_en: string | null
  description: string
  description_en: string | null
  release_tag: string | null
  _encryption_release_id: number | null
}

export interface Buff {
  item_id: number | null
  buff_type: number
  buff_logic: number
  buff_amount: number
  limit_logic: number
  limit_amount: number
  event_id: number | null
}

export interface UnitReinforce {
  item_id: number | null
  reinforce_type: number
  addition_value: number
  event_id: number | null
}

export interface TargetUnit {
  item_id: number | null
  unit_id: number
}

export interface UnitEnhance {
  item_id: number | null
  unit_id: number | null
  rarity: number | null
  enhance_type: number
  enhance_amount: number
}

export interface ChangeDelegate {
  item_id: number | null
  unit_type_id: number
  rarity: number
}

export interface UserRankUp {
  item_id: number | null
  use_limit_rank: number | null
  use_limit_rank_min: number | null
}

export interface ItemExchange {
  item_id: number | null
  next_item_id: number
  amount: number
  game_coin_amount: number
}

export interface LotteryTicket {
  item_id: number | null
  lottery_ticket_id: number
}

export interface Expire {
  item_id: number | null
  add_type: number
  expire_date: string
}

export interface ItemDocument {
  origin: ItemOrigin
  archived: boolean
  item: GeneralItem | RecoveryItem
  asset_overrides: Record<string, string>
  buff?: Buff | null
  unit_reinforce?: UnitReinforce | null
  unit_reinforce_target_units?: TargetUnit[]
  unit_enhance?: UnitEnhance | null
  change_delegate?: ChangeDelegate | null
  user_rank_up?: UserRankUp | null
  item_exchange?: ItemExchange | null
  lottery_ticket?: LotteryTicket | null
  expire?: Expire | null
}

export interface UsageStats {
  owner_count: number
  total_amount: number
  static_references: string[]
}

export interface DeleteConflict extends UsageStats {
  forceable?: boolean
  reason?: string
}

export interface ItemSummary {
  kind: ItemKind
  item_id: number
  origin: ItemOrigin
  archived: boolean
  protected: boolean
  name: string | null
  name_en: string | null
  description: string | null
  description_en: string | null
  subtype: string
  subtype_label: string
  effect_summary: string
  in_game_usable: boolean
  usage_note: string
  icon_url: string | null
  has_custom_assets: boolean
  overridden: boolean
}

export interface SubtypeOption {
  value: string
  label: string
}

export interface ItemDetail extends ItemDocument {
  kind: ItemKind
  item_id: number
  protected: boolean
  subtype: string
  subtype_label: string
  effect_summary: string
  in_game_usable: boolean
  usage_note: string
  asset_previews: Record<string, string>
  usage_stats: UsageStats
  can_restore: boolean
  overridden: boolean
  base_commit_sha: string | null
}

export interface IconSlotDef {
  field: string
  label: string
  enField: string
  enLabel: string
  shortName: string
}

export interface PendingSlotUpload {
  filename: string
  base64: string
}

export interface ReconciledAssets {
  assetOverrides: Record<string, string>
  assetUploads: Record<string, string>
  assetDeletes: string[]
  conflicts: string[]
}

export interface ItemsFilterState {
  kind: ItemKind
  q: string
  subtype: string
  origin: 'all' | ItemOrigin
  status: ItemStatusFilter
  page: number
  pageSize: number
}

export const DEFAULT_ITEM_FILTERS: ItemsFilterState = {
  kind: 'general',
  q: '',
  subtype: '',
  origin: 'all',
  status: 'all',
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
}

export const GENERAL_ICON_SLOTS: readonly IconSlotDef[] = [
  {
    field: 'icon_image_asset',
    label: '图标资源 (icon_image_asset)',
    enField: 'icon_image_asset_en',
    enLabel: '英文图标 (icon_image_asset_en)',
    shortName: 'icon',
  },
  {
    field: 'image_asset',
    label: '主图资源 (image_asset)',
    enField: 'image_asset_en',
    enLabel: '英文主图 (image_asset_en)',
    shortName: 'image',
  },
]

export const RECOVERY_ICON_SLOTS: readonly IconSlotDef[] = [
  {
    field: 'small_asset',
    label: '小图标 (small_asset)',
    enField: 'small_asset_en',
    enLabel: '英文小图标 (small_asset_en)',
    shortName: 'small',
  },
  {
    field: 'middle_asset',
    label: '中图标 (middle_asset)',
    enField: 'middle_asset_en',
    enLabel: '英文中图标 (middle_asset_en)',
    shortName: 'middle',
  },
  {
    field: 'large_asset',
    label: '大图标 (large_asset)',
    enField: 'large_asset_en',
    enLabel: '英文大图标 (large_asset_en)',
    shortName: 'large',
  },
]

export function iconSlotsFor(kind: ItemKind): readonly IconSlotDef[] {
  return kind === 'general' ? GENERAL_ICON_SLOTS : RECOVERY_ICON_SLOTS
}

export function allIconFieldNames(kind: ItemKind): string[] {
  const fields: string[] = []
  for (const slot of iconSlotsFor(kind)) {
    fields.push(slot.field, slot.enField)
  }
  return fields
}

export function isProtectedCurrency(kind: ItemKind, itemId: number | null | undefined): boolean {
  return kind === 'general' && itemId != null && (PROTECTED_GENERAL_IDS as readonly number[]).includes(itemId)
}

export function formatSubtypeLabel(subtype: string, fallback?: string): string {
  return SUBTYPE_LABELS_ZH[subtype] ?? fallback ?? subtype
}

export function normalizeAssetPath(path: string): string {
  const trimmed = path.trim()
  return trimmed.startsWith('external/') ? trimmed.slice('external/'.length) : trimmed
}

export function isValidIconAssetPath(path: string): boolean {
  const normalized = normalizeAssetPath(path)
  if (!normalized || normalized.includes('\\') || normalized.startsWith('/')) {
    return false
  }
  const segments = normalized.split('/')
  if (segments.some((s) => s === '' || s === '.' || s === '..')) {
    return false
  }
  const hasPrefix = normalized.startsWith('assets/image/') || normalized.startsWith('en/assets/image/')
  return hasPrefix && normalized.endsWith('.png')
}

export function isSafeItemPreviewUrl(url: string | null | undefined, opts: { allowBlob?: boolean } = {}): boolean {
  if (!url || typeof url !== 'string') return false
  if (opts.allowBlob && url.startsWith('blob:')) return true
  if (!url.startsWith('/api/v1/items/assets/')) return false
  const rest = url.slice('/api/v1/items/assets/'.length)
  if (!rest || rest.includes('\\') || /%2f|%5c/i.test(rest)) return false
  const segments = rest.split('/')
  for (const seg of segments) {
    if (seg === '' || seg === '.' || seg === '..') return false
    try {
      const decoded = decodeURIComponent(seg)
      if (decoded === '' || decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\')) {
        return false
      }
    } catch {
      return false
    }
  }
  return true
}

export function sanitizePreviewUrl(url: string | null | undefined, opts: { allowBlob?: boolean } = {}): string | null {
  return isSafeItemPreviewUrl(url, opts) ? (url as string) : null
}

export function itemAssetPreviewUrl(path: string): string {
  const normalized = normalizeAssetPath(path)
  const encoded = normalized
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  return `/api/v1/items/assets/${encoded}`
}

export function generateDraftToken(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID().replace(/-/g, '').slice(0, 8)
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(0, 8)
}

export function suggestCustomVirtualPath(
  kind: ItemKind,
  itemId: number | null,
  slotField: string,
  draftToken?: string,
): string {
  const idPart = itemId != null && itemId > 0 ? String(itemId) : `custom_${draftToken || generateDraftToken()}`
  const isEn = slotField.endsWith('_en')
  const baseName = slotField.replace(/_en$/, '')
  const prefix = isEn ? 'en/assets/image/item/custom' : 'assets/image/item/custom'
  return `${prefix}/${kind}_${idPart}_${baseName}.png`
}

export function suggestCustomAssetFilename(slotField: string): string {
  return `${slotField}.png`
}

export function getDocumentItemId(kind: ItemKind, doc: ItemDocument): number | null {
  if (kind === 'general') {
    return (doc.item as GeneralItem).item_id ?? null
  }
  return (doc.item as RecoveryItem).recovery_item_id ?? null
}

export function createBlankGeneralItem(): GeneralItem {
  return {
    item_id: null,
    item_tab_id: 1,
    name: '',
    name_en: null,
    item_category_id: null,
    item_sub_category_id: 1,
    effect_value: null,
    image_asset: null,
    image_asset_en: null,
    icon_image_asset: null,
    icon_image_asset_en: null,
    description: null,
    description_en: null,
    rank: null,
    enhancement_exp_id: null,
    enhancement_pattern_id: null,
    merchandise_group_id: null,
    merchandise_flag: 0,
    release_tag: null,
    _encryption_release_id: null,
  }
}

export function createBlankRecoveryItem(): RecoveryItem {
  return {
    recovery_item_id: null,
    name: '',
    name_en: null,
    recovery_type: 2,
    recovery_value: 50,
    small_asset: null,
    small_asset_en: null,
    middle_asset: null,
    middle_asset_en: null,
    large_asset: null,
    large_asset_en: null,
    description: '',
    description_en: null,
    release_tag: null,
    _encryption_release_id: null,
  }
}

export function createBlankDocument(kind: ItemKind): ItemDocument {
  return {
    origin: 'custom',
    archived: false,
    item: kind === 'general' ? createBlankGeneralItem() : createBlankRecoveryItem(),
    asset_overrides: {},
    buff: null,
    unit_reinforce: null,
    unit_reinforce_target_units: [],
    unit_enhance: null,
    change_delegate: null,
    user_rank_up: null,
    item_exchange: null,
    lottery_ticket: null,
    expire: null,
  }
}

/**
 * Strip computed response fields from `ItemDetail` to build a clean `ItemDocument`
 * accepted by `PUT /api/v1/items/{kind}/{item_id}` (which rejects unknown fields).
 */
export function extractItemDocument(detail: ItemDetail): ItemDocument {
  const itemCopy = JSON.parse(JSON.stringify(detail.item)) as GeneralItem | RecoveryItem
  const overridesCopy = { ...(detail.asset_overrides ?? {}) }
  const doc: ItemDocument = {
    origin: detail.origin,
    archived: detail.archived,
    item: itemCopy,
    asset_overrides: overridesCopy,
  }
  if (detail.kind === 'general') {
    if (detail.buff) doc.buff = { ...detail.buff }
    if (detail.unit_reinforce) doc.unit_reinforce = { ...detail.unit_reinforce }
    if (detail.unit_reinforce_target_units && detail.unit_reinforce_target_units.length > 0) {
      doc.unit_reinforce_target_units = detail.unit_reinforce_target_units.map((u) => ({ ...u }))
    }
    if (detail.unit_enhance) doc.unit_enhance = { ...detail.unit_enhance }
    if (detail.change_delegate) doc.change_delegate = { ...detail.change_delegate }
    if (detail.user_rank_up) doc.user_rank_up = { ...detail.user_rank_up }
    if (detail.item_exchange) doc.item_exchange = { ...detail.item_exchange }
    if (detail.lottery_ticket) doc.lottery_ticket = { ...detail.lottery_ticket }
  }
  if (detail.expire) doc.expire = { ...detail.expire }
  return doc
}

/**
 * Clean a draft document for submission: omits absent sub-tables, syncs expire add_type,
 * and ensures recovery items never include general-only sub-tables.
 */
export function buildSubmitDocument(kind: ItemKind, draft: ItemDocument): ItemDocument {
  const itemCopy = JSON.parse(JSON.stringify(draft.item)) as GeneralItem | RecoveryItem
  const doc: ItemDocument = {
    origin: draft.origin,
    archived: draft.archived,
    item: itemCopy,
    asset_overrides: { ...(draft.asset_overrides ?? {}) },
  }
  const itemId = getDocumentItemId(kind, draft)
  if (kind === 'general') {
    if (draft.buff) doc.buff = { ...draft.buff, item_id: itemId }
    if (draft.unit_reinforce) {
      doc.unit_reinforce = { ...draft.unit_reinforce, item_id: itemId }
      if (draft.unit_reinforce_target_units && draft.unit_reinforce_target_units.length > 0) {
        doc.unit_reinforce_target_units = draft.unit_reinforce_target_units.map((u) => ({
          item_id: itemId,
          unit_id: u.unit_id,
        }))
      }
    }
    if (draft.unit_enhance) doc.unit_enhance = { ...draft.unit_enhance, item_id: itemId }
    if (draft.change_delegate) doc.change_delegate = { ...draft.change_delegate, item_id: itemId }
    if (draft.user_rank_up) doc.user_rank_up = { ...draft.user_rank_up, item_id: itemId }
    if (draft.item_exchange) doc.item_exchange = { ...draft.item_exchange, item_id: itemId }
    if (draft.lottery_ticket) doc.lottery_ticket = { ...draft.lottery_ticket, item_id: itemId }
  }
  if (draft.expire) {
    doc.expire = {
      item_id: itemId,
      add_type: EXPIRE_ADD_TYPE[kind],
      expire_date: draft.expire.expire_date,
    }
  }
  return doc
}

/**
 * Produce a canonical JSON snapshot for dirty-state comparison so toggling
 * optional sub-tables on and off does not trigger false positives.
 */
export function normalizeDocumentForComparison(kind: ItemKind, draft: ItemDocument): string {
  return JSON.stringify(buildSubmitDocument(kind, draft))
}

/**
 * Derive final `asset_overrides`, `asset_uploads`, and `asset_deletes` from
 * server-loaded overrides, currently active overrides, current slot paths,
 * and pending per-slot PNG uploads.
 */
export function reconcileItemAssets(
  kind: ItemKind,
  item: GeneralItem | RecoveryItem,
  originalOverrides: Record<string, string>,
  currentOverrides: Record<string, string>,
  pendingUploads: Record<string, PendingSlotUpload>,
): ReconciledAssets {
  const itemRecord = item as unknown as Record<string, unknown>
  const fields = allIconFieldNames(kind)
  const activeVirtualPaths = new Set<string>()
  for (const field of fields) {
    const val = itemRecord[field]
    if (typeof val === 'string' && val.trim() !== '') {
      activeVirtualPaths.add(normalizeAssetPath(val))
    }
  }

  const assetOverrides: Record<string, string> = {}
  const assetUploads: Record<string, string> = {}
  const conflicts: string[] = []
  const boundByVirtual = new Map<string, { field: string; filename: string; base64: string }>()

  // 1. Bind every pending slot upload to the slot's current virtual path.
  for (const field of fields) {
    const upload = pendingUploads[field]
    if (!upload) continue
    const val = itemRecord[field]
    if (typeof val !== 'string' || val.trim() === '') continue
    const norm = normalizeAssetPath(val)
    const existing = boundByVirtual.get(norm)
    if (existing) {
      if (existing.base64 !== upload.base64) {
        conflicts.push(`槽位 ${existing.field} 与 ${field} 共用虚拟路径「${norm}」，但上传了不同的 PNG 文件，请修改其中一个路径或移除重复上传`)
      }
      // Keep the first binding so assetUploads never emits an unreferenced duplicate file.
      continue
    }
    boundByVirtual.set(norm, { field, filename: upload.filename, base64: upload.base64 })
    assetOverrides[norm] = upload.filename
    assetUploads[upload.filename] = upload.base64
  }

  // 2. Keep surviving server overrides whose virtual path is still referenced and not replaced.
  for (const [virtualPath, filename] of Object.entries(currentOverrides)) {
    const norm = normalizeAssetPath(virtualPath)
    if (!filename || !activeVirtualPaths.has(norm)) continue
    if (norm in assetOverrides) continue
    assetOverrides[norm] = filename
  }

  // 3. Ensure every emitted upload is actively referenced by assetOverrides.
  const referencedFiles = new Set(Object.values(assetOverrides))
  for (const filename of Object.keys(assetUploads)) {
    if (!referencedFiles.has(filename)) {
      delete assetUploads[filename]
    }
  }

  // 4. Delete any original server asset file that is no longer referenced and not being re-uploaded.
  const originalFiles = new Set(Object.values(originalOverrides).filter(Boolean))
  const uploadedFiles = new Set(Object.keys(assetUploads))
  const assetDeletes = [...originalFiles]
    .filter((fname) => !referencedFiles.has(fname) && !uploadedFiles.has(fname))
    .sort()

  return { assetOverrides, assetUploads, assetDeletes, conflicts }
}

export function computeEffectSummary(kind: ItemKind, doc: ItemDocument): string {
  if (kind === 'recovery') {
    const rec = doc.item as RecoveryItem
    if (!Number.isSafeInteger(rec.recovery_value) || rec.recovery_value <= 0) return ''
    return `LP +${rec.recovery_value}${rec.recovery_type === 1 ? '%' : ''}`
  }
  const gen = doc.item as GeneralItem
  return gen.effect_value != null && Number.isSafeInteger(gen.effect_value) ? String(gen.effect_value) : ''
}

export function computeLiveSubtype(kind: ItemKind, doc: ItemDocument, knownSubtype?: string): string {
  if (kind === 'recovery') {
    const rec = doc.item as RecoveryItem
    return rec.recovery_type === 1 ? 'recovery_percentage' : 'recovery_fixed'
  }
  const itemId = getDocumentItemId(kind, doc)
  if (isProtectedCurrency(kind, itemId)) return 'currency'
  const subKeys = [
    'buff',
    'unit_reinforce',
    'unit_enhance',
    'change_delegate',
    'user_rank_up',
    'lottery_ticket',
    'item_exchange',
  ] as const
  for (const key of subKeys) {
    if (doc[key]) return key
  }
  if (knownSubtype === 'scouting_ticket') return 'scouting_ticket'
  return 'general'
}

export type IntParseResult =
  | { ok: true; value: number | null }
  | { ok: false; error: string }

/**
 * Strictly parse a base-10 integer string, distinguishing blank input from invalid
 * numeric text (e.g. "1.5", "abc") and rejecting unsafe JS integers.
 */
export function parseStrictIntInput(raw: string, opts: { allowEmpty?: boolean } = {}): IntParseResult {
  const trimmed = raw.trim()
  if (trimmed === '') {
    return opts.allowEmpty ? { ok: true, value: null } : { ok: false, error: '必须填写整数' }
  }
  if (!/^-?\d+$/.test(trimmed)) {
    return { ok: false, error: `「${trimmed}」不是有效的整数` }
  }
  const n = Number(trimmed)
  if (!Number.isSafeInteger(n)) {
    return { ok: false, error: `「${trimmed}」超出 JavaScript 安全整数范围` }
  }
  return { ok: true, value: n }
}

/**
 * Strictly validate a route `itemId` parameter so precision-corrupted IDs
 * (beyond Number.MAX_SAFE_INTEGER) are rejected instead of silently rounded.
 */
export function parseSafeRouteItemId(raw: unknown): { ok: true; value: number } | { ok: false; error: string } {
  const str = typeof raw === 'string' ? raw : Array.isArray(raw) ? String(raw[0] ?? '') : ''
  if (!/^[1-9]\d*$/.test(str)) {
    return { ok: false, error: `无效的道具 ID 参数：${str || '(空)'}` }
  }
  const n = Number(str)
  if (!Number.isSafeInteger(n) || String(n) !== str) {
    return { ok: false, error: `道具 ID「${str}」超出浏览器安全整数精度范围，无法安全编辑` }
  }
  return { ok: true, value: n }
}

/** Assert an item ID is a positive safe integer before constructing single-item API requests. */
export function assertSafeItemId(itemId: number): void {
  if (!Number.isSafeInteger(itemId) || itemId <= 0) {
    throw new Error(`无效或超出安全精度范围的道具 ID：${String(itemId)}`)
  }
}

const ITEM_ID_JSON_KEYS = new Set(['item_id', 'recovery_item_id', 'next_item_id'])

/**
 * Scan raw JSON text (respecting string escapes) for integer values under item ID keys
 * that exceed JavaScript's safe integer range, preventing precision-corrupted IDs from
 * targeting the wrong item.
 */
export function detectUnsafeJsonItemIds(rawJson: string): string[] {
  const unsafe: string[] = []
  const len = rawJson.length
  let i = 0
  while (i < len) {
    const ch = rawJson[i]
    if (ch !== '"') {
      i++
      continue
    }
    // Parse a JSON string token
    const start = i + 1
    i++
    let hasEscape = false
    while (i < len) {
      const c = rawJson[i]
      if (c === '\\') {
        hasEscape = true
        i += 2
        continue
      }
      if (c === '"') break
      i++
    }
    if (i >= len) break
    const key = hasEscape ? '' : rawJson.slice(start, i)
    i++ // skip closing quote

    if (!ITEM_ID_JSON_KEYS.has(key)) continue

    // Check whether this string is an object key followed by ':'
    let j = i
    while (j < len && (rawJson[j] === ' ' || rawJson[j] === '\t' || rawJson[j] === '\n' || rawJson[j] === '\r')) j++
    if (j >= len || rawJson[j] !== ':') continue
    j++
    while (j < len && (rawJson[j] === ' ' || rawJson[j] === '\t' || rawJson[j] === '\n' || rawJson[j] === '\r')) j++

    // Read an unquoted numeric token
    const numStart = j
    if (j < len && rawJson[j] === '-') j++
    while (j < len && rawJson[j] >= '0' && rawJson[j] <= '9') j++
    if (j === numStart || (j === numStart + 1 && rawJson[numStart] === '-')) continue
    const numStr = rawJson.slice(numStart, j)
    const parsed = Number(numStr)
    if (!Number.isSafeInteger(parsed) || String(parsed) !== numStr) {
      unsafe.push(`${key}=${numStr}`)
    }
    i = j
  }
  return unsafe
}

export function validateItemDraft(
  kind: ItemKind,
  doc: ItemDocument,
  isNew: boolean,
  invalidNumericFields: Record<string, string> = {},
): string[] {
  const errors: string[] = []

  for (const [label, reason] of Object.entries(invalidNumericFields)) {
    if (reason) errors.push(`${label}：${reason}`)
  }

  const itemId = getDocumentItemId(kind, doc)
  if (isNew && itemId != null) {
    if (!Number.isSafeInteger(itemId) || itemId < CUSTOM_ITEM_MIN_ID) {
      errors.push(`自定义道具 ID 必须为 >= ${CUSTOM_ITEM_MIN_ID} 的安全整数（留空则自动分配）`)
    }
  }

  if (kind === 'recovery') {
    const rec = doc.item as RecoveryItem
    if (!rec.name || !rec.name.trim()) errors.push('回复道具必须填写日文名称 (name)')
    if (!rec.description || !rec.description.trim()) errors.push('回复道具必须填写日文描述 (description)')
    if (rec.recovery_type !== 1 && rec.recovery_type !== 2) errors.push('回复类型必须为百分比 (1) 或固定值 (2)')
    if (!Number.isSafeInteger(rec.recovery_value) || rec.recovery_value <= 0) {
      errors.push('回复数值必须为正整数')
    }
    if (rec._encryption_release_id != null && !Number.isSafeInteger(rec._encryption_release_id)) {
      errors.push('_encryption_release_id 必须为安全整数')
    }
  } else {
    const gen = doc.item as GeneralItem
    if (!Number.isSafeInteger(gen.item_tab_id)) errors.push('道具分页 (item_tab_id) 必须为安全整数')
    if (!Number.isSafeInteger(gen.merchandise_flag)) errors.push('商品标记 (merchandise_flag) 必须为安全整数')
    const nullableIntFields: [string, number | null][] = [
      ['item_category_id', gen.item_category_id],
      ['item_sub_category_id', gen.item_sub_category_id],
      ['effect_value', gen.effect_value],
      ['rank', gen.rank],
      ['enhancement_exp_id', gen.enhancement_exp_id],
      ['enhancement_pattern_id', gen.enhancement_pattern_id],
      ['merchandise_group_id', gen.merchandise_group_id],
      ['_encryption_release_id', gen._encryption_release_id],
    ]
    for (const [field, value] of nullableIntFields) {
      if (value != null && !Number.isSafeInteger(value)) {
        errors.push(`${field} 必须为安全整数`)
      }
    }
    if (!isNew && isProtectedCurrency(kind, itemId)) {
      if (doc.archived) errors.push('核心货币 (ID 2/3/4) 不可归档')
      if (gen.item_category_id !== itemId) errors.push(`核心货币 #${itemId} 的分类 ID 必须保持为 ${itemId}`)
    }
    if (doc.item_exchange) {
      if (!Number.isSafeInteger(doc.item_exchange.amount) || doc.item_exchange.amount <= 0) {
        errors.push('道具兑换数量 (amount) 必须为正整数')
      }
      if (!Number.isSafeInteger(doc.item_exchange.next_item_id) || doc.item_exchange.next_item_id <= 0) {
        errors.push('兑换目标道具 ID (next_item_id) 必须为正整数')
      }
      if (!Number.isSafeInteger(doc.item_exchange.game_coin_amount) || doc.item_exchange.game_coin_amount < 0) {
        errors.push('兑换消耗金币 (game_coin_amount) 必须为非负整数')
      }
    }
    const targetUnits = doc.unit_reinforce_target_units ?? []
    if (targetUnits.length > 0) {
      if (!doc.unit_reinforce) {
        errors.push('社员强化目标列表必须与社员强化 (unit_reinforce) 同时启用')
      }
      const seen = new Set<number>()
      const reportedDupes = new Set<number>()
      for (const entry of targetUnits) {
        if (!Number.isSafeInteger(entry.unit_id) || entry.unit_id <= 0) {
          errors.push('社员强化目标 unit_id 必须为正整数')
          continue
        }
        if (seen.has(entry.unit_id) && !reportedDupes.has(entry.unit_id)) {
          reportedDupes.add(entry.unit_id)
          errors.push(`社员强化目标列表中存在重复的社员 ID：${entry.unit_id}`)
        }
        seen.add(entry.unit_id)
      }
    }
  }

  if (doc.expire && !doc.expire.expire_date.trim()) {
    errors.push('启用过期时间时必须填写过期日期 (expire_date)')
  }

  for (const field of allIconFieldNames(kind)) {
    const itemRecord = doc.item as unknown as Record<string, unknown>
    const val = itemRecord[field]
    if (typeof val === 'string' && val.trim() !== '' && !isValidIconAssetPath(val)) {
      errors.push(`${field} 必须为 assets/image/*.png 或 en/assets/image/*.png 路径`)
    }
  }

  return errors
}

/**
 * Extract structured `{ owner_count, total_amount, static_references, forceable?, reason? }`
 * from a 409 delete response. Returns null if the error is not a structured delete conflict.
 */
export function parseDeleteConflict(err: unknown): DeleteConflict | null {
  if (!err || typeof err !== 'object') return null
  const e = err as { status?: unknown; body?: unknown }
  if (e.status !== 409 || !e.body || typeof e.body !== 'object') return null
  const b = e.body as Record<string, unknown>
  if (
    typeof b.owner_count === 'number' &&
    typeof b.total_amount === 'number' &&
    Array.isArray(b.static_references) &&
    b.static_references.every((x) => typeof x === 'string')
  ) {
    const result: DeleteConflict = {
      owner_count: b.owner_count,
      total_amount: b.total_amount,
      static_references: b.static_references as string[],
    }
    if (typeof b.forceable === 'boolean') result.forceable = b.forceable
    if (typeof b.reason === 'string') result.reason = b.reason
    return result
  }
  return null
}

/** Validate and normalize persisted filter state loaded from sessionStorage. */
export function normalizePersistedFilters(raw: unknown): ItemsFilterState {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ITEM_FILTERS }
  const r = raw as Record<string, unknown>
  const kind: ItemKind = r.kind === 'recovery' ? 'recovery' : 'general'
  const q = typeof r.q === 'string' ? r.q : ''
  const subtype = typeof r.subtype === 'string' ? r.subtype : ''
  const origin: 'all' | ItemOrigin = r.origin === 'official' || r.origin === 'custom' ? r.origin : 'all'
  const status: ItemStatusFilter = r.status === 'active' || r.status === 'archived' ? r.status : 'all'
  const page = typeof r.page === 'number' && Number.isSafeInteger(r.page) && r.page >= 1 ? r.page : 1
  const pageSize =
    typeof r.pageSize === 'number' && (PAGE_SIZE_OPTIONS as readonly number[]).includes(r.pageSize)
      ? r.pageSize
      : DEFAULT_PAGE_SIZE
  return { kind, q, subtype, origin, status, page, pageSize }
}

/** Clear an active subtype filter if it is not present in the backend's returned subtypes. */
export function reconcileSubtypeFilter(currentSubtype: string, availableSubtypes: readonly SubtypeOption[]): string {
  if (!currentSubtype) return ''
  return availableSubtypes.some((s) => s.value === currentSubtype) ? currentSubtype : ''
}

/** Build a compact pagination window matching SongsListView.vue. */
export function buildPageWindow(current: number, totalPages: number): (number | '…')[] {
  const last = Math.max(1, totalPages)
  const pages: (number | '…')[] = []
  const set = new Set([1, last, current - 1, current, current + 1, current - 2, current + 2].filter((p) => p >= 1 && p <= last))
  let prev = 0
  for (const p of [...set].sort((a, b) => a - b)) {
    if (p - prev > 1) pages.push('…')
    pages.push(p)
    prev = p
  }
  return pages
}
