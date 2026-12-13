<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import AppLayout from '../components/AppLayout.vue'
import AssetsSyncBar from '../components/AssetsSyncBar.vue'
import ItemCard, { type ItemCardData } from '../components/ItemCard.vue'
import ItemDeleteModal from '../components/ItemDeleteModal.vue'
import { describeError } from '../api/songs'
import {
  CUSTOM_ITEM_MIN_ID,
  EXPIRE_ADD_TYPE,
  MAX_PNG_BYTES,
  buildSubmitDocument,
  computeEffectSummary,
  computeLiveSubtype,
  createBlankDocument,
  createItem,
  extractItemDocument,
  formatSubtypeLabel,
  generateDraftToken,
  getDocumentItemId,
  getItemDetail,
  iconSlotsFor,
  isProtectedCurrency,
  isValidIconAssetPath,
  itemAssetPreviewUrl,
  normalizeAssetPath,
  normalizeDocumentForComparison,
  parseSafeRouteItemId,
  parseStrictIntInput,
  reconcileItemAssets,
  restoreItem,
  sanitizePreviewUrl,
  suggestCustomAssetFilename,
  suggestCustomVirtualPath,
  updateItem,
  validateItemDraft,
  type GeneralItem,
  type ItemDetail,
  type ItemDocument,
  type ItemKind,
  type PendingSlotUpload,
  type RecoveryItem,
  type UsageStats,
} from '../api/items'

interface PendingUpload extends PendingSlotUpload {
  objectUrl: string
}

const route = useRoute()
const router = useRouter()

const kind = computed<ItemKind>(() => (route.params.kind === 'recovery' ? 'recovery' : 'general'))
const isNew = computed(() => route.name === 'item-new' || route.params.itemId === undefined)
const routeItemIdParsed = computed(() =>
  isNew.value ? null : parseSafeRouteItemId(route.params.itemId),
)
const routeItemIdInvalid = computed(() => !isNew.value && (!routeItemIdParsed.value || !routeItemIdParsed.value.ok))
const itemIdParam = computed<number | null>(() =>
  routeItemIdParsed.value && routeItemIdParsed.value.ok ? routeItemIdParsed.value.value : null,
)

const loading = ref(true)
const loadError = ref('')
const draft = ref<ItemDocument | null>(null)
const detailMeta = ref<ItemDetail | null>(null)
const baseSha = ref<string | null>(null)
const usageStats = ref<UsageStats | null>(null)
const serverAssetPreviews = ref<Record<string, string>>({})
/** Overrides loaded from the server for this item (baseline for asset reconciliation). */
const originalServerOverrides = ref<Record<string, string>>({})
/** Pending local PNG uploads keyed by icon slot field name (e.g. `icon_image_asset`). */
const pendingUploads = reactive(new Map<string, PendingUpload>())
const slotImgFailed = reactive(new Set<string>())
const showEnSlots = ref(false)
const openSubtables = reactive(new Set<string>())
const showDeleteModal = ref(false)
/** Per-draft unique token so auto-allocated custom items never collide on virtual PNG paths. */
const draftToken = ref(generateDraftToken())

/** Strict numeric input tracking: fieldKey -> invalid raw text & validation error. */
const rawNumericText = reactive<Record<string, string>>({})
const invalidNumericFields = reactive<Record<string, string>>({})

const commitMessage = ref('')
const assetError = ref('')
const saving = ref(false)
const restoring = ref(false)
const readingFilesCount = ref(0)
const saveProblems = ref<string[]>([])
const saveError = ref<{ message: string; lines: string[]; status: number } | null>(null)
const savedMessage = ref('')
const syncBar = ref<InstanceType<typeof AssetsSyncBar> | null>(null)
const baselineSnapshot = ref('')
const slotReadGen = new Map<string, number>()
let forceLeave = false
let draftGen = 0
let mutationGen = 0

const isOfficial = computed(() => draft.value?.origin === 'official')
/** Protected-currency locks only apply when editing an existing core currency (ID 2/3/4). */
const isProtected = computed(() => !isNew.value && isProtectedCurrency(kind.value, itemIdParam.value))
const generalItem = computed(() => (draft.value && kind.value === 'general' ? (draft.value.item as GeneralItem) : null))
const recoveryItem = computed(() => (draft.value && kind.value === 'recovery' ? (draft.value.item as RecoveryItem) : null))
const iconSlots = computed(() => iconSlotsFor(kind.value))

const reconciledAssets = computed(() => {
  if (!draft.value) {
    return {
      assetOverrides: {} as Record<string, string>,
      assetUploads: {} as Record<string, string>,
      assetDeletes: [] as string[],
      conflicts: [] as string[],
    }
  }
  const uploadsObj: Record<string, PendingSlotUpload> = {}
  for (const [slotField, up] of pendingUploads.entries()) {
    uploadsObj[slotField] = { filename: up.filename, base64: up.base64 }
  }
  return reconcileItemAssets(
    kind.value,
    draft.value.item,
    originalServerOverrides.value,
    draft.value.asset_overrides,
    uploadsObj,
  )
})

const isDirty = computed(() => {
  if (!draft.value) return false
  if (Object.keys(invalidNumericFields).length > 0) return true
  const { assetOverrides, assetUploads, assetDeletes } = reconciledAssets.value
  if (Object.keys(assetUploads).length > 0 || assetDeletes.length > 0) return true
  const currentWithReconciled: ItemDocument = {
    ...draft.value,
    asset_overrides: assetOverrides,
  }
  return normalizeDocumentForComparison(kind.value, currentWithReconciled) !== baselineSnapshot.value
})

function resetTransient() {
  mutationGen++
  saving.value = false
  restoring.value = false
  readingFilesCount.value = 0
  slotReadGen.clear()
  for (const u of pendingUploads.values()) URL.revokeObjectURL(u.objectUrl)
  pendingUploads.clear()
  originalServerOverrides.value = {}
  slotImgFailed.clear()
  openSubtables.clear()
  for (const k of Object.keys(rawNumericText)) delete rawNumericText[k]
  for (const k of Object.keys(invalidNumericFields)) delete invalidNumericFields[k]
  draftToken.value = generateDraftToken()
  assetError.value = ''
  saveError.value = null
  saveProblems.value = []
  savedMessage.value = ''
  commitMessage.value = ''
}

function initOpenSubtables(doc: ItemDocument) {
  const keys = [
    'buff',
    'unit_reinforce',
    'unit_enhance',
    'change_delegate',
    'user_rank_up',
    'item_exchange',
    'lottery_ticket',
    'expire',
  ] as const
  for (const k of keys) {
    if (doc[k]) openSubtables.add(k)
  }
}

async function load() {
  const my = ++draftGen
  loading.value = true
  loadError.value = ''
  resetTransient()
  try {
    if (isNew.value) {
      const blank = createBlankDocument(kind.value)
      draft.value = blank
      detailMeta.value = null
      baseSha.value = null
      usageStats.value = null
      serverAssetPreviews.value = {}
      originalServerOverrides.value = {}
      baselineSnapshot.value = normalizeDocumentForComparison(kind.value, blank)
    } else if (!routeItemIdParsed.value || !routeItemIdParsed.value.ok) {
      draft.value = null
      detailMeta.value = null
      baseSha.value = null
      usageStats.value = null
      serverAssetPreviews.value = {}
      loadError.value = routeItemIdParsed.value?.error ?? '无效的道具 ID 参数'
    } else {
      const d = await getItemDetail(kind.value, routeItemIdParsed.value.value)
      if (my !== draftGen) return
      const doc = extractItemDocument(d)
      draft.value = doc
      detailMeta.value = d
      baseSha.value = d.base_commit_sha
      usageStats.value = d.usage_stats
      const safePreviews: Record<string, string> = {}
      for (const [k, url] of Object.entries(d.asset_previews ?? {})) {
        const clean = sanitizePreviewUrl(url, { allowBlob: false })
        if (clean) safePreviews[k] = clean
      }
      serverAssetPreviews.value = safePreviews
      originalServerOverrides.value = { ...(d.asset_overrides ?? {}) }
      initOpenSubtables(doc)
      baselineSnapshot.value = normalizeDocumentForComparison(kind.value, doc)
    }
  } catch (e) {
    if (my !== draftGen) return
    loadError.value = describeError(e, '加载道具详情失败').message
    draft.value = null
  } finally {
    if (my === draftGen) loading.value = false
  }
}

watch(
  () => [route.name, route.params.kind, route.params.itemId],
  () => {
    if (route.name === 'item-new' || route.name === 'item-edit') void load()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  draftGen++
  for (const u of pendingUploads.values()) URL.revokeObjectURL(u.objectUrl)
})

function confirmLeaveDirty(): boolean {
  if (forceLeave || !isDirty.value) return true
  return window.confirm('当前页面有未保存的修改，确定要离开吗？')
}

onBeforeRouteLeave(confirmLeaveDirty)
onBeforeRouteUpdate(confirmLeaveDirty)

/* ------------------------------------------------------------------ */
/* Live preview & slot helpers                                         */
/* ------------------------------------------------------------------ */

function slotValue(field: string): string {
  if (!draft.value) return ''
  const rec = draft.value.item as unknown as Record<string, unknown>
  return typeof rec[field] === 'string' ? (rec[field] as string) : ''
}

function setSlotValue(field: string, value: string) {
  if (!draft.value) return
  const rec = draft.value.item as unknown as Record<string, unknown>
  const trimmed = value.trim()
  rec[field] = trimmed || null
  slotImgFailed.delete(field)
}

function slotPreviewUrl(field: string): string | null {
  const path = slotValue(field)
  const up = pendingUploads.get(field)
  if (up && path) return sanitizePreviewUrl(up.objectUrl, { allowBlob: true })
  if (!path) return null
  if (
    serverAssetPreviews.value[field] &&
    path === (detailMeta.value?.item as unknown as Record<string, unknown> | undefined)?.[field]
  ) {
    return sanitizePreviewUrl(serverAssetPreviews.value[field], { allowBlob: false })
  }
  if (isValidIconAssetPath(path)) return sanitizePreviewUrl(itemAssetPreviewUrl(path), { allowBlob: false })
  return null
}

function slotOverrideFilename(field: string): string | null {
  const path = slotValue(field)
  if (!path) return null
  const norm = normalizeAssetPath(path)
  return reconciledAssets.value.assetOverrides[norm] ?? null
}

const primaryPreviewIcon = computed<string | null>(() => {
  for (const slot of iconSlots.value) {
    const url = slotPreviewUrl(slot.field)
    if (url) return url
  }
  return null
})

const liveCardData = computed<ItemCardData>(() => {
  const doc = draft.value ?? createBlankDocument(kind.value)
  const id = getDocumentItemId(kind.value, doc)
  const subtype = computeLiveSubtype(kind.value, doc, detailMeta.value?.subtype)
  const usable = kind.value === 'recovery' || isProtected.value || subtype === 'scouting_ticket'
  return {
    kind: kind.value,
    item_id: id,
    origin: doc.origin,
    archived: doc.archived,
    protected: isProtected.value,
    name: doc.item.name ?? null,
    name_en: doc.item.name_en ?? null,
    description: doc.item.description ?? null,
    description_en: doc.item.description_en ?? null,
    subtype,
    subtype_label: formatSubtypeLabel(subtype, detailMeta.value?.subtype_label),
    effect_summary: computeEffectSummary(kind.value, doc),
    in_game_usable: usable,
    usage_note: usable ? '当前游戏服务端已支持该道具' : '仅静态数据，尚未实现游戏内消耗逻辑',
    icon_url: primaryPreviewIcon.value,
    has_custom_assets: Object.keys(reconciledAssets.value.assetOverrides).length > 0,
    overridden: detailMeta.value?.overridden ?? false,
  }
})

/* ------------------------------------------------------------------ */
/* PNG upload & override removal                                       */
/* ------------------------------------------------------------------ */

function triggerFileInput(inputId: string) {
  const el = document.getElementById(inputId) as HTMLInputElement | null
  el?.click()
}

function fileToRawBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(new Error('读取 PNG 文件失败'))
    reader.readAsDataURL(file)
  })
}

async function onPngFileChange(field: string, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !draft.value || saving.value || restoring.value) return
  const gen = draftGen
  const myReadGen = (slotReadGen.get(field) ?? 0) + 1
  slotReadGen.set(field, myReadGen)
  assetError.value = ''

  if (!file.name.toLowerCase().endsWith('.png') && file.type !== 'image/png') {
    assetError.value = '仅支持上传 PNG 格式图片（.png）'
    return
  }
  if (file.size > MAX_PNG_BYTES) {
    assetError.value = 'PNG 文件大小不能超过 20 MiB'
    return
  }

  readingFilesCount.value++
  try {
    const base64 = await fileToRawBase64(file)
    if (gen !== draftGen || slotReadGen.get(field) !== myReadGen || !draft.value) return
    const filename = suggestCustomAssetFilename(field)
    let virtualPath = slotValue(field)
    if (!virtualPath || !isValidIconAssetPath(virtualPath)) {
      virtualPath = suggestCustomVirtualPath(kind.value, getDocumentItemId(kind.value, draft.value), field, draftToken.value)
      setSlotValue(field, virtualPath)
    }
    const oldPending = pendingUploads.get(field)
    if (oldPending) URL.revokeObjectURL(oldPending.objectUrl)
    pendingUploads.set(field, {
      filename,
      base64,
      objectUrl: URL.createObjectURL(file),
    })
    slotImgFailed.delete(field)
  } catch (e) {
    if (gen !== draftGen || slotReadGen.get(field) !== myReadGen) return
    assetError.value = e instanceof Error ? e.message : '处理 PNG 文件失败'
  } finally {
    if (gen === draftGen) {
      readingFilesCount.value = Math.max(0, readingFilesCount.value - 1)
    }
  }
}

function removeSlotOverride(field: string) {
  if (!draft.value) return
  slotReadGen.set(field, (slotReadGen.get(field) ?? 0) + 1)
  const up = pendingUploads.get(field)
  if (up) {
    URL.revokeObjectURL(up.objectUrl)
    pendingUploads.delete(field)
  }
  const path = slotValue(field)
  if (path) {
    const norm = normalizeAssetPath(path)
    delete draft.value.asset_overrides[norm]
  }
  slotImgFailed.delete(field)
}

/* ------------------------------------------------------------------ */
/* Strict integer & nullable string input helpers                      */
/* ------------------------------------------------------------------ */

function numericDisplay(key: string, current: number | null | undefined): string {
  if (key in rawNumericText) return rawNumericText[key]
  return current == null ? '' : String(current)
}

function onStrictIntInput(
  key: string,
  label: string,
  raw: string,
  allowEmpty: boolean,
  apply: (value: number | null) => void,
) {
  const res = parseStrictIntInput(raw, { allowEmpty })
  if (res.ok) {
    delete rawNumericText[key]
    delete invalidNumericFields[label]
    apply(res.value)
  } else {
    rawNumericText[key] = raw
    invalidNumericFields[label] = res.error
  }
}

function clearNumericStateByPrefix(prefix: string, labelPrefix: string) {
  for (const k of Object.keys(rawNumericText)) {
    if (k.startsWith(prefix)) delete rawNumericText[k]
  }
  for (const k of Object.keys(invalidNumericFields)) {
    if (k.startsWith(labelPrefix)) delete invalidNumericFields[k]
  }
}

function parseNullableStr(raw: string): string | null {
  return raw === '' ? null : raw
}

/* ------------------------------------------------------------------ */
/* Sub-table toggles                                                   */
/* ------------------------------------------------------------------ */

function toggleSubtablePanel(key: string) {
  if (openSubtables.has(key)) openSubtables.delete(key)
  else openSubtables.add(key)
}

function setBuffEnabled(enabled: boolean) {
  if (!draft.value) return
  if (enabled) {
    draft.value.buff = {
      item_id: getDocumentItemId(kind.value, draft.value),
      buff_type: 1,
      buff_logic: 1,
      buff_amount: 100,
      limit_logic: 1,
      limit_amount: 1,
      event_id: null,
    }
    openSubtables.add('buff')
  } else {
    draft.value.buff = null
    clearNumericStateByPrefix('buff.', 'buff.')
  }
}

function setUnitReinforceEnabled(enabled: boolean) {
  if (!draft.value) return
  if (enabled) {
    draft.value.unit_reinforce = {
      item_id: getDocumentItemId(kind.value, draft.value),
      reinforce_type: 1,
      addition_value: 1,
      event_id: null,
    }
    if (!draft.value.unit_reinforce_target_units) draft.value.unit_reinforce_target_units = []
    openSubtables.add('unit_reinforce')
  } else {
    draft.value.unit_reinforce = null
    draft.value.unit_reinforce_target_units = []
    clearNumericStateByPrefix('unit_reinforce.', 'unit_reinforce.')
  }
}

function addTargetUnit() {
  if (!draft.value) return
  if (!draft.value.unit_reinforce_target_units) draft.value.unit_reinforce_target_units = []
  const used = new Set(draft.value.unit_reinforce_target_units.map((u) => u.unit_id))
  let nextId = 1
  while (used.has(nextId)) nextId++
  draft.value.unit_reinforce_target_units.push({
    item_id: getDocumentItemId(kind.value, draft.value),
    unit_id: nextId,
  })
}

function removeTargetUnit(index: number) {
  draft.value?.unit_reinforce_target_units?.splice(index, 1)
  clearNumericStateByPrefix('unit_reinforce.target.', 'unit_reinforce.target.')
}

function setUnitEnhanceEnabled(enabled: boolean) {
  if (!draft.value) return
  if (enabled) {
    draft.value.unit_enhance = {
      item_id: getDocumentItemId(kind.value, draft.value),
      unit_id: null,
      rarity: null,
      enhance_type: 1,
      enhance_amount: 1,
    }
    openSubtables.add('unit_enhance')
  } else {
    draft.value.unit_enhance = null
    clearNumericStateByPrefix('unit_enhance.', 'unit_enhance.')
  }
}

function setChangeDelegateEnabled(enabled: boolean) {
  if (!draft.value) return
  if (enabled) {
    draft.value.change_delegate = {
      item_id: getDocumentItemId(kind.value, draft.value),
      unit_type_id: 1,
      rarity: 1,
    }
    openSubtables.add('change_delegate')
  } else {
    draft.value.change_delegate = null
    clearNumericStateByPrefix('change_delegate.', 'change_delegate.')
  }
}

function setUserRankUpEnabled(enabled: boolean) {
  if (!draft.value) return
  if (enabled) {
    draft.value.user_rank_up = {
      item_id: getDocumentItemId(kind.value, draft.value),
      use_limit_rank: null,
      use_limit_rank_min: null,
    }
    openSubtables.add('user_rank_up')
  } else {
    draft.value.user_rank_up = null
    clearNumericStateByPrefix('user_rank_up.', 'user_rank_up.')
  }
}

function setItemExchangeEnabled(enabled: boolean) {
  if (!draft.value) return
  if (enabled) {
    draft.value.item_exchange = {
      item_id: getDocumentItemId(kind.value, draft.value),
      next_item_id: 1,
      amount: 1,
      game_coin_amount: 0,
    }
    openSubtables.add('item_exchange')
  } else {
    draft.value.item_exchange = null
    clearNumericStateByPrefix('item_exchange.', 'item_exchange.')
  }
}

function setLotteryTicketEnabled(enabled: boolean) {
  if (!draft.value) return
  if (enabled) {
    draft.value.lottery_ticket = {
      item_id: getDocumentItemId(kind.value, draft.value),
      lottery_ticket_id: 1,
    }
    openSubtables.add('lottery_ticket')
  } else {
    draft.value.lottery_ticket = null
    clearNumericStateByPrefix('lottery_ticket.', 'lottery_ticket.')
  }
}

function setExpireEnabled(enabled: boolean) {
  if (!draft.value) return
  if (enabled) {
    draft.value.expire = {
      item_id: getDocumentItemId(kind.value, draft.value),
      add_type: EXPIRE_ADD_TYPE[kind.value],
      expire_date: '2099-12-31 23:59:59',
    }
    openSubtables.add('expire')
  } else {
    draft.value.expire = null
  }
}

/* ------------------------------------------------------------------ */
/* Save, Restore & Modal                                               */
/* ------------------------------------------------------------------ */

async function submit() {
  if (!draft.value || saving.value || restoring.value || readingFilesCount.value > 0) return
  const gen = draftGen
  const mut = ++mutationGen
  saveError.value = null
  savedMessage.value = ''
  const problems = validateItemDraft(kind.value, draft.value, isNew.value, invalidNumericFields)
  problems.push(...reconciledAssets.value.conflicts)
  saveProblems.value = problems
  if (saveProblems.value.length > 0) return

  if (!isNew.value && !baseSha.value) {
    saveError.value = {
      message: '缺少仓库提交基准 (base_commit_sha)，请确认 GitHub 写入已配置并刷新页面重试。',
      lines: [],
      status: 422,
    }
    return
  }

  saving.value = true
  try {
    const { assetOverrides, assetUploads, assetDeletes } = reconciledAssets.value
    const doc = buildSubmitDocument(kind.value, {
      ...draft.value,
      asset_overrides: assetOverrides,
    })

    const payload = {
      document: doc,
      base_commit_sha: baseSha.value ?? undefined,
      commit_message:
        commitMessage.value.trim() ||
        (isNew.value ? `feat(items): create custom ${kind.value} item` : `feat(items): update ${kind.value} ${itemIdParam.value}`),
      asset_uploads: Object.keys(assetUploads).length ? assetUploads : undefined,
      asset_deletes: assetDeletes.length ? assetDeletes : undefined,
    }

    const res = isNew.value
      ? await createItem(kind.value, payload)
      : await updateItem(kind.value, itemIdParam.value!, payload)
    if (gen !== draftGen || mut !== mutationGen) return

    syncBar.value?.notifyChanged()
    if (isNew.value) {
      forceLeave = true
      await router.replace(`/items/${res.kind}/${res.item_id}`)
      forceLeave = false
      savedMessage.value = `已创建自制道具 #${res.item_id}，提交 ${res.commit_sha.slice(0, 8)}。`
    } else {
      await load()
      savedMessage.value = `已保存道具 #${res.item_id}，提交 ${res.commit_sha.slice(0, 8)}，稍后同步到服务器。`
    }
  } catch (e) {
    if (gen !== draftGen || mut !== mutationGen) return
    saveError.value = describeError(e, '保存道具失败')
  } finally {
    if (mut === mutationGen) saving.value = false
  }
}

async function restoreOfficial() {
  if (!isOfficial.value || itemIdParam.value === null || restoring.value || saving.value) return
  if (!baseSha.value) {
    saveError.value = { message: '缺少仓库提交基准 (base_commit_sha)，无法还原。', lines: [], status: 422 }
    return
  }
  const dirtyHint = isDirty.value ? '当前未保存的草稿更改也会一并丢弃。' : ''
  if (
    !window.confirm(
      `确定将官方道具 #${itemIdParam.value} 还原为 59.4 原始基线吗？所有自定义文本、数值和自定义 PNG 图标将被清除。${dirtyHint}`,
    )
  ) {
    return
  }
  const gen = draftGen
  const mut = ++mutationGen
  restoring.value = true
  saveError.value = null
  savedMessage.value = ''
  try {
    const r = await restoreItem(kind.value, itemIdParam.value, { base_commit_sha: baseSha.value })
    if (gen !== draftGen || mut !== mutationGen) return
    syncBar.value?.notifyChanged()
    await load()
    savedMessage.value = `已还原官方道具 #${r.item_id} 基线，提交 ${r.commit_sha.slice(0, 8)}。`
  } catch (e) {
    if (gen !== draftGen || mut !== mutationGen) return
    saveError.value = describeError(e, '还原官方基线失败')
  } finally {
    if (mut === mutationGen) restoring.value = false
  }
}

function openDeleteModal() {
  if (isDirty.value) return
  showDeleteModal.value = true
}

function onModalChanged(p: { action: 'archived' | 'unarchived' | 'deleted'; itemId: number; commitSha: string }) {
  syncBar.value?.notifyChanged()
  if (p.action === 'deleted') {
    forceLeave = true
    void router.push('/items')
  } else {
    void load()
    savedMessage.value = `道具 #${p.itemId} 已${p.action === 'archived' ? '归档' : '取消归档'}，提交 ${p.commitSha.slice(0, 8)}。`
  }
}
</script>

<template>
  <AppLayout>
    <AssetsSyncBar ref="syncBar" />

    <div class="is-flex is-flex-wrap-wrap is-align-items-center is-justify-content-space-between mb-4" style="gap: 0.75rem">
      <div class="is-flex is-align-items-center is-flex-wrap-wrap" style="gap: 0.5rem">
        <router-link to="/items" class="button is-small is-light">← 返回道具列表</router-link>
        <h1 class="title is-5 mb-0">
          <template v-if="isNew">新建自制{{ kind === 'general' ? '常规道具' : 'LP 回复道具' }}</template>
          <template v-else>编辑{{ kind === 'general' ? '常规道具' : 'LP 回复道具' }} #{{ itemIdParam }}</template>
        </h1>
        <span v-if="isProtected" class="tag is-link is-light">🔒 核心货币</span>
        <span v-else-if="draft" class="tag" :class="isOfficial ? 'is-info is-light' : 'is-primary is-light'">
          {{ isOfficial ? '官方道具' : '自制道具' }}
        </span>
        <span v-if="detailMeta?.overridden" class="tag is-warning is-light">已覆写官方基线</span>
      </div>

      <div v-if="!isNew && draft" class="is-flex" style="gap: 0.5rem">
        <button
          v-if="isOfficial"
          type="button"
          class="button is-small is-warning is-light"
          :class="{ 'is-loading': restoring }"
          :disabled="restoring || saving"
          @click="restoreOfficial"
        >
          ↺ 还原官方
        </button>
        <button
          v-if="!isProtected"
          type="button"
          class="button is-small is-danger is-light"
          :disabled="saving || restoring || isDirty"
          :title="isDirty ? '存在未保存的编辑内容，请先保存后再执行归档或删除' : '归档或删除该道具'"
          @click="openDeleteModal"
        >
          归档 / 删除
        </button>
      </div>
    </div>

    <div v-if="loading" class="panel-card has-text-centered has-text-grey py-6">正在加载道具数据…</div>
    <div v-else-if="loadError" class="notification is-danger is-light">
      {{ loadError }}
      <button v-if="!routeItemIdInvalid" type="button" class="button is-small ml-2" @click="load">重试</button>
    </div>

    <template v-else-if="draft">
      <div v-if="savedMessage" class="notification is-success is-light py-2">
        <button type="button" class="delete" aria-label="关闭提示" @click="savedMessage = ''"></button>{{ savedMessage }}
      </div>

      <div v-if="isProtected" class="notification is-link is-light py-2 mb-4 is-size-7">
        🔒 <strong>核心货币保护提示</strong>：常规道具 ID 2（友情点）、3（金币 G）、4（Loveca）为游戏服务端硬编码核心货币，<code>item_id</code>、<code>item_category_id</code> 与归档状态已锁定，禁止归档或删除。
      </div>

      <fieldset class="editor-fieldset" :disabled="saving || restoring">
        <div class="item-editor-grid">
        <!-- Left column: Live ItemCard Preview + Multi-slot Icon Manager -->
        <aside class="editor-left">
          <section class="panel-card mb-4">
            <div class="section-title">实时卡片预览</div>
            <ItemCard :item="liveCardData" preview />

            <div v-if="usageStats" class="mt-3 pt-3" style="border-top: 1px solid var(--border)">
              <div class="is-size-7 has-text-grey">
                持有玩家：<strong>{{ usageStats.owner_count }}</strong> · 持有总量：<strong>{{ usageStats.total_amount }}</strong> · 静态引用：<strong>{{ usageStats.static_references.length }}</strong>
              </div>
            </div>
          </section>

          <section class="panel-card">
            <div class="is-flex is-align-items-center is-justify-content-space-between mb-3">
              <div class="section-title mb-0">图标槽位与 PNG 覆写</div>
              <label class="checkbox is-size-7">
                <input v-model="showEnSlots" type="checkbox" /> 显示英文槽位
              </label>
            </div>

            <p v-if="assetError" class="notification is-danger is-light py-2 px-3 is-size-7 mb-3">{{ assetError }}</p>
            <div v-if="reconciledAssets.conflicts.length" class="notification is-warning is-light py-2 px-3 is-size-7 mb-3">
              <p v-for="(c, idx) in reconciledAssets.conflicts" :key="idx">{{ c }}</p>
            </div>

            <div v-for="slot in iconSlots" :key="slot.field" class="slot-card mb-3">
              <div class="slot-head">
                <div class="slot-thumb">
                  <img
                    v-if="slotPreviewUrl(slot.field) && !slotImgFailed.has(slot.field)"
                    :src="slotPreviewUrl(slot.field)!"
                    :alt="slot.label"
                    @error="slotImgFailed.add(slot.field)"
                  />
                  <span v-else class="slot-empty">{{ slot.shortName }}</span>
                </div>
                <div class="slot-meta">
                  <div class="is-size-7 has-text-weight-bold">{{ slot.label }}</div>
                  <div class="is-size-7 has-text-grey">
                    <span v-if="slotOverrideFilename(slot.field)" class="tag is-warning is-light is-small">
                      自定义: {{ slotOverrideFilename(slot.field) }}
                    </span>
                    <span v-else-if="slotValue(slot.field)" class="tag is-light is-small">复用官方路径</span>
                    <span v-else class="has-text-grey-light">未设置</span>
                  </div>
                </div>
              </div>

              <input
                class="input is-small mt-2"
                :aria-label="slot.label"
                :value="slotValue(slot.field)"
                placeholder="assets/image/item/..."
                @input="setSlotValue(slot.field, ($event.target as HTMLInputElement).value)"
              />

              <div class="is-flex is-align-items-center mt-2" style="gap: 0.4rem">
                <input
                  :id="`png-upload-${slot.field}`"
                  type="file"
                  accept="image/png,.png"
                  tabindex="-1"
                  hidden
                  @change="onPngFileChange(slot.field, $event)"
                />
                <button
                  type="button"
                  class="button is-small is-primary is-light"
                  @click="triggerFileInput(`png-upload-${slot.field}`)"
                >
                  上传 PNG
                </button>
                <button
                  v-if="slotOverrideFilename(slot.field)"
                  type="button"
                  class="button is-small is-danger is-light"
                  @click="removeSlotOverride(slot.field)"
                >
                  移除自定义 PNG
                </button>
              </div>

              <!-- Optional EN slot -->
              <div v-if="showEnSlots" class="en-slot mt-3 pt-2">
                <div class="is-size-7 has-text-weight-semibold mb-1">{{ slot.enLabel }}</div>
                <div class="is-flex is-align-items-center" style="gap: 0.4rem">
                  <input
                    class="input is-small"
                    :aria-label="slot.enLabel"
                    :value="slotValue(slot.enField)"
                    placeholder="en/assets/image/item/..."
                    @input="setSlotValue(slot.enField, ($event.target as HTMLInputElement).value)"
                  />
                  <input
                    :id="`png-upload-${slot.enField}`"
                    type="file"
                    accept="image/png,.png"
                    tabindex="-1"
                    hidden
                    @change="onPngFileChange(slot.enField, $event)"
                  />
                  <button
                    type="button"
                    class="button is-small is-light"
                    :aria-label="`上传 ${slot.enLabel} PNG`"
                    @click="triggerFileInput(`png-upload-${slot.enField}`)"
                  >
                    PNG
                  </button>
                  <button
                    v-if="slotOverrideFilename(slot.enField)"
                    type="button"
                    class="button is-small is-danger is-light"
                    :aria-label="`移除 ${slot.enLabel} 自定义 PNG`"
                    @click="removeSlotOverride(slot.enField)"
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>
          </section>
        </aside>

        <!-- Right column: Metadata, Parameters & Optional Sub-tables -->
        <div class="editor-right">
          <section class="panel-card mb-4">
            <div class="section-title">基础信息</div>

            <div class="columns is-multiline is-variable is-2">
              <div class="column is-4">
                <label class="field-label-sm">
                  道具 ID {{ isNew ? `(留空自动分配 >= ${CUSTOM_ITEM_MIN_ID})` : '(只读)' }}
                </label>
                <input
                  v-if="generalItem"
                  class="input is-small"
                  :class="{ 'is-danger': 'item_id' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :disabled="!isNew"
                  :value="numericDisplay('item_id', generalItem.item_id)"
                  placeholder="自动分配"
                  @input="onStrictIntInput('item_id', '道具 ID (item_id)', ($event.target as HTMLInputElement).value, true, (v) => (generalItem!.item_id = v))"
                />
                <input
                  v-else-if="recoveryItem"
                  class="input is-small"
                  :class="{ 'is-danger': 'recovery_item_id' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :disabled="!isNew"
                  :value="numericDisplay('recovery_item_id', recoveryItem.recovery_item_id)"
                  placeholder="自动分配"
                  @input="onStrictIntInput('recovery_item_id', '道具 ID (recovery_item_id)', ($event.target as HTMLInputElement).value, true, (v) => (recoveryItem!.recovery_item_id = v))"
                />
              </div>

              <div class="column is-4">
                <label class="field-label-sm">发布标签 (release_tag)</label>
                <input
                  class="input is-small"
                  :value="draft.item.release_tag ?? ''"
                  placeholder="可选"
                  @input="draft.item.release_tag = parseNullableStr(($event.target as HTMLInputElement).value)"
                />
              </div>

              <div class="column is-4">
                <label class="field-label-sm">归档状态</label>
                <label class="checkbox is-size-7 mt-1">
                  <input v-model="draft.archived" type="checkbox" :disabled="isProtected" />
                  标记为已归档 {{ isProtected ? '(核心货币已锁定)' : '' }}
                </label>
              </div>

              <div class="column is-6">
                <label class="field-label-sm">日文名称 (name){{ kind === 'recovery' ? ' *' : '' }}</label>
                <input
                  v-if="recoveryItem"
                  v-model="recoveryItem.name"
                  class="input is-small"
                  placeholder="例如：シュガーポット[LP100%]"
                />
                <input
                  v-else-if="generalItem"
                  class="input is-small"
                  :value="generalItem.name ?? ''"
                  placeholder="日文道具名称"
                  @input="generalItem.name = parseNullableStr(($event.target as HTMLInputElement).value)"
                />
              </div>

              <div class="column is-6">
                <label class="field-label-sm">英文名称 (name_en)</label>
                <input
                  class="input is-small"
                  :value="draft.item.name_en ?? ''"
                  placeholder="English name (可选)"
                  @input="draft.item.name_en = parseNullableStr(($event.target as HTMLInputElement).value)"
                />
              </div>

              <div class="column is-6">
                <label class="field-label-sm">日文描述 (description){{ kind === 'recovery' ? ' *' : '' }}</label>
                <textarea
                  v-if="recoveryItem"
                  v-model="recoveryItem.description"
                  class="textarea is-small"
                  rows="3"
                  placeholder="道具说明文案"
                ></textarea>
                <textarea
                  v-else-if="generalItem"
                  class="textarea is-small"
                  rows="3"
                  :value="generalItem.description ?? ''"
                  placeholder="道具说明文案"
                  @input="generalItem.description = parseNullableStr(($event.target as HTMLTextAreaElement).value)"
                ></textarea>
              </div>

              <div class="column is-6">
                <label class="field-label-sm">英文描述 (description_en)</label>
                <textarea
                  class="textarea is-small"
                  rows="3"
                  :value="draft.item.description_en ?? ''"
                  placeholder="English description (可选)"
                  @input="draft.item.description_en = parseNullableStr(($event.target as HTMLTextAreaElement).value)"
                ></textarea>
              </div>
            </div>
          </section>

          <!-- Recovery Item Parameters -->
          <section v-if="recoveryItem" class="panel-card mb-4">
            <div class="section-title">LP 回复参数</div>
            <div class="columns is-multiline is-variable is-2">
              <div class="column is-4">
                <label class="field-label-sm">回复类型 (recovery_type) *</label>
                <div class="select is-small is-fullwidth">
                  <select v-model.number="recoveryItem.recovery_type">
                    <option :value="1">1 — 百分比回复 (%)</option>
                    <option :value="2">2 — 固定值回复 (LP)</option>
                  </select>
                </div>
              </div>
              <div class="column is-4">
                <label class="field-label-sm">回复数值 (recovery_value) *</label>
                <input
                  class="input is-small"
                  :class="{ 'is-danger': 'recovery_value' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :value="numericDisplay('recovery_value', recoveryItem.recovery_value)"
                  @input="onStrictIntInput('recovery_value', '回复数值 (recovery_value)', ($event.target as HTMLInputElement).value, false, (v) => (recoveryItem!.recovery_value = v ?? 0))"
                />
              </div>
              <div class="column is-4">
                <label class="field-label-sm">加密发布 ID (_encryption_release_id)</label>
                <input
                  class="input is-small"
                  :class="{ 'is-danger': '_encryption_release_id' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :value="numericDisplay('_encryption_release_id', recoveryItem._encryption_release_id)"
                  placeholder="null"
                  @input="onStrictIntInput('_encryption_release_id', '_encryption_release_id', ($event.target as HTMLInputElement).value, true, (v) => (recoveryItem!._encryption_release_id = v))"
                />
              </div>
            </div>
          </section>

          <!-- General Item Parameters -->
          <section v-if="generalItem" class="panel-card mb-4">
            <div class="section-title">常规道具主表参数 (kg_item_m)</div>
            <div class="columns is-multiline is-variable is-2">
              <div class="column is-3">
                <label class="field-label-sm">道具分页 (item_tab_id)</label>
                <input
                  class="input is-small"
                  :class="{ 'is-danger': 'item_tab_id' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :value="numericDisplay('item_tab_id', generalItem.item_tab_id)"
                  @input="onStrictIntInput('item_tab_id', 'item_tab_id', ($event.target as HTMLInputElement).value, false, (v) => (generalItem!.item_tab_id = v ?? 1))"
                />
              </div>
              <div class="column is-3">
                <label class="field-label-sm">分类 ID (item_category_id){{ isProtected ? ' 🔒' : '' }}</label>
                <input
                  class="input is-small"
                  :class="{ 'is-danger': 'item_category_id' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :disabled="isProtected"
                  :value="numericDisplay('item_category_id', generalItem.item_category_id)"
                  placeholder="null"
                  @input="onStrictIntInput('item_category_id', 'item_category_id', ($event.target as HTMLInputElement).value, true, (v) => (generalItem!.item_category_id = v))"
                />
              </div>
              <div class="column is-3">
                <label class="field-label-sm">子分类 (item_sub_category_id)</label>
                <input
                  class="input is-small"
                  :class="{ 'is-danger': 'item_sub_category_id' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :value="numericDisplay('item_sub_category_id', generalItem.item_sub_category_id)"
                  placeholder="1"
                  @input="onStrictIntInput('item_sub_category_id', 'item_sub_category_id', ($event.target as HTMLInputElement).value, true, (v) => (generalItem!.item_sub_category_id = v))"
                />
              </div>
              <div class="column is-3">
                <label class="field-label-sm">效果数值 (effect_value)</label>
                <input
                  class="input is-small"
                  :class="{ 'is-danger': 'effect_value' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :value="numericDisplay('effect_value', generalItem.effect_value)"
                  placeholder="null"
                  @input="onStrictIntInput('effect_value', 'effect_value', ($event.target as HTMLInputElement).value, true, (v) => (generalItem!.effect_value = v))"
                />
              </div>
              <div class="column is-3">
                <label class="field-label-sm">等级/排序 (rank)</label>
                <input
                  class="input is-small"
                  :class="{ 'is-danger': 'rank' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :value="numericDisplay('rank', generalItem.rank)"
                  placeholder="null"
                  @input="onStrictIntInput('rank', 'rank', ($event.target as HTMLInputElement).value, true, (v) => (generalItem!.rank = v))"
                />
              </div>
              <div class="column is-3">
                <label class="field-label-sm">强化经验 ID (enhancement_exp_id)</label>
                <input
                  class="input is-small"
                  :class="{ 'is-danger': 'enhancement_exp_id' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :value="numericDisplay('enhancement_exp_id', generalItem.enhancement_exp_id)"
                  placeholder="null"
                  @input="onStrictIntInput('enhancement_exp_id', 'enhancement_exp_id', ($event.target as HTMLInputElement).value, true, (v) => (generalItem!.enhancement_exp_id = v))"
                />
              </div>
              <div class="column is-3">
                <label class="field-label-sm">强化模式 ID (enhancement_pattern_id)</label>
                <input
                  class="input is-small"
                  :class="{ 'is-danger': 'enhancement_pattern_id' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :value="numericDisplay('enhancement_pattern_id', generalItem.enhancement_pattern_id)"
                  placeholder="null"
                  @input="onStrictIntInput('enhancement_pattern_id', 'enhancement_pattern_id', ($event.target as HTMLInputElement).value, true, (v) => (generalItem!.enhancement_pattern_id = v))"
                />
              </div>
              <div class="column is-3">
                <label class="field-label-sm">商品组 (merchandise_group_id)</label>
                <input
                  class="input is-small"
                  :class="{ 'is-danger': 'merchandise_group_id' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :value="numericDisplay('merchandise_group_id', generalItem.merchandise_group_id)"
                  placeholder="null"
                  @input="onStrictIntInput('merchandise_group_id', 'merchandise_group_id', ($event.target as HTMLInputElement).value, true, (v) => (generalItem!.merchandise_group_id = v))"
                />
              </div>
              <div class="column is-3">
                <label class="field-label-sm">商品标记 (merchandise_flag)</label>
                <input
                  class="input is-small"
                  :class="{ 'is-danger': 'merchandise_flag' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :value="numericDisplay('merchandise_flag', generalItem.merchandise_flag)"
                  @input="onStrictIntInput('merchandise_flag', 'merchandise_flag', ($event.target as HTMLInputElement).value, false, (v) => (generalItem!.merchandise_flag = v ?? 0))"
                />
              </div>
              <div class="column is-3">
                <label class="field-label-sm">加密发布 ID (_encryption_release_id)</label>
                <input
                  class="input is-small"
                  :class="{ 'is-danger': '_encryption_release_id' in rawNumericText }"
                  type="text"
                  inputmode="numeric"
                  :value="numericDisplay('_encryption_release_id', generalItem._encryption_release_id)"
                  placeholder="null"
                  @input="onStrictIntInput('_encryption_release_id', '_encryption_release_id', ($event.target as HTMLInputElement).value, true, (v) => (generalItem!._encryption_release_id = v))"
                />
              </div>
            </div>
          </section>

          <!-- Collapsible Optional Sub-tables -->
          <section class="panel-card mb-4">
            <div class="section-title">
              扩展子表配置
              <span class="tag is-light is-small">可选</span>
            </div>

            <!-- General-only sub-tables -->
            <template v-if="kind === 'general'">
              <!-- buff -->
              <div class="subtable-box mb-2">
                <div class="subtable-head">
                  <label class="checkbox is-size-7 has-text-weight-bold">
                    <input type="checkbox" :checked="!!draft.buff" @change="setBuffEnabled(($event.target as HTMLInputElement).checked)" />
                    增益道具 (buff)
                  </label>
                  <button v-if="draft.buff" type="button" class="button is-small is-white" @click="toggleSubtablePanel('buff')">
                    {{ openSubtables.has('buff') ? '收起' : '展开' }}
                  </button>
                </div>
                <div v-if="draft.buff && openSubtables.has('buff')" class="columns is-multiline is-variable is-2 mt-2">
                  <div class="column is-4">
                    <label class="field-label-sm">buff_type</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'buff.buff_type' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('buff.buff_type', draft.buff.buff_type)"
                      @input="onStrictIntInput('buff.buff_type', 'buff.buff_type', ($event.target as HTMLInputElement).value, false, (v) => (draft!.buff!.buff_type = v ?? 0))"
                    />
                  </div>
                  <div class="column is-4">
                    <label class="field-label-sm">buff_logic</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'buff.buff_logic' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('buff.buff_logic', draft.buff.buff_logic)"
                      @input="onStrictIntInput('buff.buff_logic', 'buff.buff_logic', ($event.target as HTMLInputElement).value, false, (v) => (draft!.buff!.buff_logic = v ?? 0))"
                    />
                  </div>
                  <div class="column is-4">
                    <label class="field-label-sm">buff_amount</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'buff.buff_amount' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('buff.buff_amount', draft.buff.buff_amount)"
                      @input="onStrictIntInput('buff.buff_amount', 'buff.buff_amount', ($event.target as HTMLInputElement).value, false, (v) => (draft!.buff!.buff_amount = v ?? 0))"
                    />
                  </div>
                  <div class="column is-4">
                    <label class="field-label-sm">limit_logic</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'buff.limit_logic' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('buff.limit_logic', draft.buff.limit_logic)"
                      @input="onStrictIntInput('buff.limit_logic', 'buff.limit_logic', ($event.target as HTMLInputElement).value, false, (v) => (draft!.buff!.limit_logic = v ?? 0))"
                    />
                  </div>
                  <div class="column is-4">
                    <label class="field-label-sm">limit_amount</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'buff.limit_amount' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('buff.limit_amount', draft.buff.limit_amount)"
                      @input="onStrictIntInput('buff.limit_amount', 'buff.limit_amount', ($event.target as HTMLInputElement).value, false, (v) => (draft!.buff!.limit_amount = v ?? 0))"
                    />
                  </div>
                  <div class="column is-4">
                    <label class="field-label-sm">event_id (可选)</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'buff.event_id' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('buff.event_id', draft.buff.event_id)"
                      @input="onStrictIntInput('buff.event_id', 'buff.event_id', ($event.target as HTMLInputElement).value, true, (v) => (draft!.buff!.event_id = v))"
                    />
                  </div>
                </div>
              </div>

              <!-- unit_reinforce + target units -->
              <div class="subtable-box mb-2">
                <div class="subtable-head">
                  <label class="checkbox is-size-7 has-text-weight-bold">
                    <input
                      type="checkbox"
                      :checked="!!draft.unit_reinforce"
                      @change="setUnitReinforceEnabled(($event.target as HTMLInputElement).checked)"
                    />
                    社员强化 (unit_reinforce)
                  </label>
                  <button
                    v-if="draft.unit_reinforce"
                    type="button"
                    class="button is-small is-white"
                    @click="toggleSubtablePanel('unit_reinforce')"
                  >
                    {{ openSubtables.has('unit_reinforce') ? '收起' : '展开' }}
                  </button>
                </div>
                <div v-if="draft.unit_reinforce && openSubtables.has('unit_reinforce')" class="mt-2">
                  <div class="columns is-multiline is-variable is-2">
                    <div class="column is-4">
                      <label class="field-label-sm">reinforce_type</label>
                      <input
                        class="input is-small"
                        :class="{ 'is-danger': 'unit_reinforce.reinforce_type' in rawNumericText }"
                        type="text"
                        inputmode="numeric"
                        :value="numericDisplay('unit_reinforce.reinforce_type', draft.unit_reinforce.reinforce_type)"
                        @input="onStrictIntInput('unit_reinforce.reinforce_type', 'unit_reinforce.reinforce_type', ($event.target as HTMLInputElement).value, false, (v) => (draft!.unit_reinforce!.reinforce_type = v ?? 0))"
                      />
                    </div>
                    <div class="column is-4">
                      <label class="field-label-sm">addition_value</label>
                      <input
                        class="input is-small"
                        :class="{ 'is-danger': 'unit_reinforce.addition_value' in rawNumericText }"
                        type="text"
                        inputmode="numeric"
                        :value="numericDisplay('unit_reinforce.addition_value', draft.unit_reinforce.addition_value)"
                        @input="onStrictIntInput('unit_reinforce.addition_value', 'unit_reinforce.addition_value', ($event.target as HTMLInputElement).value, false, (v) => (draft!.unit_reinforce!.addition_value = v ?? 0))"
                      />
                    </div>
                    <div class="column is-4">
                      <label class="field-label-sm">event_id (可选)</label>
                      <input
                        class="input is-small"
                        :class="{ 'is-danger': 'unit_reinforce.event_id' in rawNumericText }"
                        type="text"
                        inputmode="numeric"
                        :value="numericDisplay('unit_reinforce.event_id', draft.unit_reinforce.event_id)"
                        @input="onStrictIntInput('unit_reinforce.event_id', 'unit_reinforce.event_id', ($event.target as HTMLInputElement).value, true, (v) => (draft!.unit_reinforce!.event_id = v))"
                      />
                    </div>
                  </div>
                  <div class="mt-2">
                    <div class="is-flex is-align-items-center is-justify-content-space-between mb-1">
                      <span class="is-size-7 has-text-grey">目标社员 (unit_reinforce_target_units，不可重复)</span>
                      <button type="button" class="button is-small is-light" @click="addTargetUnit">＋ 添加社员 ID</button>
                    </div>
                    <div class="is-flex is-flex-wrap-wrap" style="gap: 0.4rem">
                      <div
                        v-for="(t, idx) in draft.unit_reinforce_target_units ?? []"
                        :key="idx"
                        class="field has-addons mb-0"
                      >
                        <p class="control">
                          <input
                            class="input is-small"
                            :class="{ 'is-danger': `unit_reinforce.target.${idx}` in rawNumericText }"
                            type="text"
                            inputmode="numeric"
                            style="width: 100px"
                            :aria-label="`目标社员 ID #${idx + 1}`"
                            :value="numericDisplay(`unit_reinforce.target.${idx}`, t.unit_id)"
                            @input="onStrictIntInput(`unit_reinforce.target.${idx}`, `unit_reinforce.target.${idx + 1}`, ($event.target as HTMLInputElement).value, false, (v) => (t.unit_id = v ?? 0))"
                          />
                        </p>
                        <p class="control">
                          <button
                            type="button"
                            class="button is-small is-danger is-light"
                            :aria-label="`移除目标社员 #${idx + 1}`"
                            @click="removeTargetUnit(idx)"
                          >
                            ✕
                          </button>
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- unit_enhance -->
              <div class="subtable-box mb-2">
                <div class="subtable-head">
                  <label class="checkbox is-size-7 has-text-weight-bold">
                    <input
                      type="checkbox"
                      :checked="!!draft.unit_enhance"
                      @change="setUnitEnhanceEnabled(($event.target as HTMLInputElement).checked)"
                    />
                    社员养成 (unit_enhance)
                  </label>
                  <button
                    v-if="draft.unit_enhance"
                    type="button"
                    class="button is-small is-white"
                    @click="toggleSubtablePanel('unit_enhance')"
                  >
                    {{ openSubtables.has('unit_enhance') ? '收起' : '展开' }}
                  </button>
                </div>
                <div v-if="draft.unit_enhance && openSubtables.has('unit_enhance')" class="columns is-multiline is-variable is-2 mt-2">
                  <div class="column is-3">
                    <label class="field-label-sm">unit_id (可选)</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'unit_enhance.unit_id' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('unit_enhance.unit_id', draft.unit_enhance.unit_id)"
                      @input="onStrictIntInput('unit_enhance.unit_id', 'unit_enhance.unit_id', ($event.target as HTMLInputElement).value, true, (v) => (draft!.unit_enhance!.unit_id = v))"
                    />
                  </div>
                  <div class="column is-3">
                    <label class="field-label-sm">rarity (可选)</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'unit_enhance.rarity' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('unit_enhance.rarity', draft.unit_enhance.rarity)"
                      @input="onStrictIntInput('unit_enhance.rarity', 'unit_enhance.rarity', ($event.target as HTMLInputElement).value, true, (v) => (draft!.unit_enhance!.rarity = v))"
                    />
                  </div>
                  <div class="column is-3">
                    <label class="field-label-sm">enhance_type</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'unit_enhance.enhance_type' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('unit_enhance.enhance_type', draft.unit_enhance.enhance_type)"
                      @input="onStrictIntInput('unit_enhance.enhance_type', 'unit_enhance.enhance_type', ($event.target as HTMLInputElement).value, false, (v) => (draft!.unit_enhance!.enhance_type = v ?? 0))"
                    />
                  </div>
                  <div class="column is-3">
                    <label class="field-label-sm">enhance_amount</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'unit_enhance.enhance_amount' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('unit_enhance.enhance_amount', draft.unit_enhance.enhance_amount)"
                      @input="onStrictIntInput('unit_enhance.enhance_amount', 'unit_enhance.enhance_amount', ($event.target as HTMLInputElement).value, false, (v) => (draft!.unit_enhance!.enhance_amount = v ?? 0))"
                    />
                  </div>
                </div>
              </div>

              <!-- change_delegate -->
              <div class="subtable-box mb-2">
                <div class="subtable-head">
                  <label class="checkbox is-size-7 has-text-weight-bold">
                    <input
                      type="checkbox"
                      :checked="!!draft.change_delegate"
                      @change="setChangeDelegateEnabled(($event.target as HTMLInputElement).checked)"
                    />
                    看板切换 (change_delegate)
                  </label>
                  <button
                    v-if="draft.change_delegate"
                    type="button"
                    class="button is-small is-white"
                    @click="toggleSubtablePanel('change_delegate')"
                  >
                    {{ openSubtables.has('change_delegate') ? '收起' : '展开' }}
                  </button>
                </div>
                <div v-if="draft.change_delegate && openSubtables.has('change_delegate')" class="columns is-multiline is-variable is-2 mt-2">
                  <div class="column is-6">
                    <label class="field-label-sm">unit_type_id</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'change_delegate.unit_type_id' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('change_delegate.unit_type_id', draft.change_delegate.unit_type_id)"
                      @input="onStrictIntInput('change_delegate.unit_type_id', 'change_delegate.unit_type_id', ($event.target as HTMLInputElement).value, false, (v) => (draft!.change_delegate!.unit_type_id = v ?? 0))"
                    />
                  </div>
                  <div class="column is-6">
                    <label class="field-label-sm">rarity</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'change_delegate.rarity' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('change_delegate.rarity', draft.change_delegate.rarity)"
                      @input="onStrictIntInput('change_delegate.rarity', 'change_delegate.rarity', ($event.target as HTMLInputElement).value, false, (v) => (draft!.change_delegate!.rarity = v ?? 0))"
                    />
                  </div>
                </div>
              </div>

              <!-- user_rank_up -->
              <div class="subtable-box mb-2">
                <div class="subtable-head">
                  <label class="checkbox is-size-7 has-text-weight-bold">
                    <input
                      type="checkbox"
                      :checked="!!draft.user_rank_up"
                      @change="setUserRankUpEnabled(($event.target as HTMLInputElement).checked)"
                    />
                    等级提升 (user_rank_up)
                  </label>
                  <button
                    v-if="draft.user_rank_up"
                    type="button"
                    class="button is-small is-white"
                    @click="toggleSubtablePanel('user_rank_up')"
                  >
                    {{ openSubtables.has('user_rank_up') ? '收起' : '展开' }}
                  </button>
                </div>
                <div v-if="draft.user_rank_up && openSubtables.has('user_rank_up')" class="columns is-multiline is-variable is-2 mt-2">
                  <div class="column is-6">
                    <label class="field-label-sm">use_limit_rank (可选)</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'user_rank_up.use_limit_rank' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('user_rank_up.use_limit_rank', draft.user_rank_up.use_limit_rank)"
                      @input="onStrictIntInput('user_rank_up.use_limit_rank', 'user_rank_up.use_limit_rank', ($event.target as HTMLInputElement).value, true, (v) => (draft!.user_rank_up!.use_limit_rank = v))"
                    />
                  </div>
                  <div class="column is-6">
                    <label class="field-label-sm">use_limit_rank_min (可选)</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'user_rank_up.use_limit_rank_min' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('user_rank_up.use_limit_rank_min', draft.user_rank_up.use_limit_rank_min)"
                      @input="onStrictIntInput('user_rank_up.use_limit_rank_min', 'user_rank_up.use_limit_rank_min', ($event.target as HTMLInputElement).value, true, (v) => (draft!.user_rank_up!.use_limit_rank_min = v))"
                    />
                  </div>
                </div>
              </div>

              <!-- item_exchange -->
              <div class="subtable-box mb-2">
                <div class="subtable-head">
                  <label class="checkbox is-size-7 has-text-weight-bold">
                    <input
                      type="checkbox"
                      :checked="!!draft.item_exchange"
                      @change="setItemExchangeEnabled(($event.target as HTMLInputElement).checked)"
                    />
                    道具兑换 (item_exchange)
                  </label>
                  <button
                    v-if="draft.item_exchange"
                    type="button"
                    class="button is-small is-white"
                    @click="toggleSubtablePanel('item_exchange')"
                  >
                    {{ openSubtables.has('item_exchange') ? '收起' : '展开' }}
                  </button>
                </div>
                <div v-if="draft.item_exchange && openSubtables.has('item_exchange')" class="columns is-multiline is-variable is-2 mt-2">
                  <div class="column is-4">
                    <label class="field-label-sm">next_item_id *</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'item_exchange.next_item_id' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('item_exchange.next_item_id', draft.item_exchange.next_item_id)"
                      @input="onStrictIntInput('item_exchange.next_item_id', 'item_exchange.next_item_id', ($event.target as HTMLInputElement).value, false, (v) => (draft!.item_exchange!.next_item_id = v ?? 0))"
                    />
                  </div>
                  <div class="column is-4">
                    <label class="field-label-sm">amount *</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'item_exchange.amount' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('item_exchange.amount', draft.item_exchange.amount)"
                      @input="onStrictIntInput('item_exchange.amount', 'item_exchange.amount', ($event.target as HTMLInputElement).value, false, (v) => (draft!.item_exchange!.amount = v ?? 0))"
                    />
                  </div>
                  <div class="column is-4">
                    <label class="field-label-sm">game_coin_amount</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'item_exchange.game_coin_amount' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('item_exchange.game_coin_amount', draft.item_exchange.game_coin_amount)"
                      @input="onStrictIntInput('item_exchange.game_coin_amount', 'item_exchange.game_coin_amount', ($event.target as HTMLInputElement).value, false, (v) => (draft!.item_exchange!.game_coin_amount = v ?? 0))"
                    />
                  </div>
                </div>
              </div>

              <!-- lottery_ticket -->
              <div class="subtable-box mb-2">
                <div class="subtable-head">
                  <label class="checkbox is-size-7 has-text-weight-bold">
                    <input
                      type="checkbox"
                      :checked="!!draft.lottery_ticket"
                      @change="setLotteryTicketEnabled(($event.target as HTMLInputElement).checked)"
                    />
                    抽奖券 (lottery_ticket)
                  </label>
                  <button
                    v-if="draft.lottery_ticket"
                    type="button"
                    class="button is-small is-white"
                    @click="toggleSubtablePanel('lottery_ticket')"
                  >
                    {{ openSubtables.has('lottery_ticket') ? '收起' : '展开' }}
                  </button>
                </div>
                <div v-if="draft.lottery_ticket && openSubtables.has('lottery_ticket')" class="columns is-multiline is-variable is-2 mt-2">
                  <div class="column is-6">
                    <label class="field-label-sm">lottery_ticket_id</label>
                    <input
                      class="input is-small"
                      :class="{ 'is-danger': 'lottery_ticket.lottery_ticket_id' in rawNumericText }"
                      type="text"
                      inputmode="numeric"
                      :value="numericDisplay('lottery_ticket.lottery_ticket_id', draft.lottery_ticket.lottery_ticket_id)"
                      @input="onStrictIntInput('lottery_ticket.lottery_ticket_id', 'lottery_ticket.lottery_ticket_id', ($event.target as HTMLInputElement).value, false, (v) => (draft!.lottery_ticket!.lottery_ticket_id = v ?? 0))"
                    />
                  </div>
                </div>
              </div>
            </template>

            <!-- expire (both general and recovery) -->
            <div class="subtable-box">
              <div class="subtable-head">
                <label class="checkbox is-size-7 has-text-weight-bold">
                  <input type="checkbox" :checked="!!draft.expire" @change="setExpireEnabled(($event.target as HTMLInputElement).checked)" />
                  过期时间 (expire · add_type={{ EXPIRE_ADD_TYPE[kind] }})
                </label>
                <button v-if="draft.expire" type="button" class="button is-small is-white" @click="toggleSubtablePanel('expire')">
                  {{ openSubtables.has('expire') ? '收起' : '展开' }}
                </button>
              </div>
              <div v-if="draft.expire && openSubtables.has('expire')" class="columns is-multiline is-variable is-2 mt-2">
                <div class="column is-8">
                  <label class="field-label-sm">expire_date *</label>
                  <input v-model="draft.expire.expire_date" class="input is-small" placeholder="YYYY-MM-DD HH:MM:SS" />
                </div>
                <div class="column is-4">
                  <label class="field-label-sm">add_type (自动)</label>
                  <input class="input is-small" :value="EXPIRE_ADD_TYPE[kind]" disabled />
                </div>
              </div>
            </div>
          </section>
        </div>
        </div>
      </fieldset>

      <!-- Validation / Save Errors -->
      <div v-if="saveProblems.length" class="notification is-warning is-light py-2 mt-3">
        <p class="has-text-weight-bold is-size-7 mb-1">请先修正以下问题：</p>
        <ul class="is-size-7" style="list-style: disc; padding-left: 1.2rem">
          <li v-for="(p, i) in saveProblems" :key="i">{{ p }}</li>
        </ul>
      </div>

      <div v-if="saveError" class="notification is-danger is-light py-2 mt-3">
        <p class="has-text-weight-bold is-size-7">{{ saveError.message }}</p>
        <ul v-if="saveError.lines.length" class="is-size-7 mt-1" style="list-style: disc; padding-left: 1.2rem">
          <li v-for="(l, i) in saveError.lines" :key="i">{{ l }}</li>
        </ul>
      </div>

      <!-- Sticky Save Bar -->
      <div class="sticky-save-bar">
        <div class="is-flex is-flex-wrap-wrap is-align-items-center" style="gap: 0.65rem">
          <input
            v-model="commitMessage"
            class="input is-small"
            style="max-width: 340px"
            :disabled="saving || restoring"
            aria-label="提交说明"
            placeholder="提交说明（可选，默认 feat(items): update item）"
          />
          <span v-if="readingFilesCount > 0" class="tag is-info is-light">正在读取 PNG…</span>
          <span v-else-if="isDirty" class="tag is-warning is-light">有未保存的更改</span>
          <span v-else class="tag is-light">未修改</span>

          <div class="ml-auto is-flex" style="gap: 0.5rem">
            <router-link to="/items" class="button is-small is-light">取消</router-link>
            <button
              type="button"
              class="button is-small is-primary"
              :class="{ 'is-loading': saving }"
              :disabled="saving || restoring || readingFilesCount > 0"
              @click="submit"
            >
              {{ isNew ? '创建并提交到 GitHub' : '保存并提交到 GitHub' }}
            </button>
          </div>
        </div>
      </div>

      <ItemDeleteModal
        v-if="showDeleteModal && itemIdParam !== null"
        :kind="kind"
        :item-id="itemIdParam"
        :name="draft.item.name || draft.item.name_en || `#${itemIdParam}`"
        :origin="draft.origin"
        :archived="draft.archived"
        :protected-item="isProtected"
        @close="showDeleteModal = false"
        @changed="onModalChanged"
      />
    </template>
  </AppLayout>
</template>

<style scoped>
.editor-fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
.editor-left {
  position: sticky;
  top: 1rem;
  align-self: start;
}
.slot-card {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 0.65rem;
  background: var(--cream);
}
.slot-head {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}
.slot-thumb {
  width: 48px;
  height: 48px;
  flex: 0 0 48px;
  border-radius: 10px;
  background: #fff;
  border: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.slot-thumb img {
  width: 42px;
  height: 42px;
  object-fit: contain;
}
.slot-empty {
  font-size: 0.68rem;
  color: var(--ink-soft);
  text-transform: uppercase;
  font-weight: 700;
}
.slot-meta {
  min-width: 0;
  flex: 1 1 auto;
}
.en-slot {
  border-top: 1px dashed var(--border);
}
.subtable-box {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 0.6rem 0.8rem;
  background: #fffdfa;
}
.subtable-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
@media (max-width: 1023px) {
  .editor-left {
    position: static;
  }
}
</style>
