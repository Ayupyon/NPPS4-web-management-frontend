<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { describeError } from '../api/songs'
import { requireRevision, validRevision } from '../api/overlays'
import {
  archiveItem,
  deleteItem,
  getItemDetail,
  parseDeleteConflict,
  type DeleteConflict,
  type ItemDetail,
  type ItemKind,
  type ItemOrigin,
  type UsageStats,
} from '../api/items'

const props = defineProps<{
  kind: ItemKind
  itemId: number
  name: string
  origin: ItemOrigin
  archived: boolean
  protectedItem: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'changed', payload: { action: 'archived' | 'unarchived' | 'deleted'; itemId: number; revision: number }): void
}>()

const detail = ref<ItemDetail | null>(null)
const stats = ref<UsageStats | null>(null)
const conflict = ref<DeleteConflict | null>(null)
const loading = ref(true)
const loadError = ref('')
const busy = ref<'' | 'archive' | 'delete' | 'force-delete'>('')
const actionError = ref('')
const stale = ref(false)
const confirmText = ref('')

const detailReady = computed(() => !loading.value && !loadError.value && detail.value !== null)
const hasRevision = computed(() => validRevision(detail.value?.revision))
const isCustom = computed(() => (detail.value?.origin ?? props.origin) === 'custom')
const isProtected = computed(() => (detail.value?.protected ?? props.protectedItem) === true)
const isArchived = computed(() => detail.value?.archived ?? props.archived)
const displayName = computed(() => {
  const item = detail.value?.item
  return (item?.name?.trim() || item?.name_en?.trim() || props.name || `#${props.itemId}`).trim()
})
const hasUsageOrRefs = computed(() => {
  const s = stats.value
  return !!s && (s.owner_count > 0 || s.static_references.length > 0)
})
const isUnforceableConflict = computed(() => conflict.value?.forceable === false)
const needsForceConfirm = computed(() => conflict.value !== null && conflict.value.forceable !== false)
const canHardDelete = computed(
  () => detailReady.value && hasRevision.value && isCustom.value && !isProtected.value && !isUnforceableConflict.value,
)
const confirmOk = computed(() => {
  const t = confirmText.value.trim()
  return t !== '' && (t === displayName.value || t === String(props.itemId))
})

async function load() {
  loading.value = true
  loadError.value = ''
  actionError.value = ''
  stale.value = false
  conflict.value = null
  try {
    const d = await getItemDetail(props.kind, props.itemId)
    detail.value = d
    stats.value = d.usage_stats
  } catch (e) {
    detail.value = null
    stats.value = null
    loadError.value = describeError(e, '加载道具持有与引用信息失败').message
  } finally {
    loading.value = false
  }
}

async function toggleArchive() {
  if (busy.value || isProtected.value || !detailReady.value) return
  if (!validRevision(detail.value?.revision)) {
    actionError.value = '缺少覆盖版本，请刷新重试。'
    return
  }
  busy.value = 'archive'
  actionError.value = ''
  try {
    const nextArchived = !isArchived.value
    const r = await archiveItem(props.kind, props.itemId, {
      archived: nextArchived,
      expected_revision: requireRevision(detail.value?.revision),
    })
    emit('changed', {
      action: nextArchived ? 'archived' : 'unarchived',
      itemId: props.itemId,
      revision: r.revision,
    })
    emit('close')
  } catch (e) {
    const result = describeError(e, '归档操作失败', detail.value?.revision)
    actionError.value = result.message; stale.value = !!result.stale
  } finally {
    busy.value = ''
  }
}

async function hardDelete(force = false) {
  if (busy.value || !canHardDelete.value || !confirmOk.value) return
  if (force && isUnforceableConflict.value) return
  busy.value = force ? 'force-delete' : 'delete'
  actionError.value = ''
  try {
    const r = await deleteItem(props.kind, props.itemId, {
      force,
      expected_revision: requireRevision(detail.value?.revision),
    })
    emit('changed', { action: 'deleted', itemId: props.itemId, revision: r.revision })
    emit('close')
  } catch (e) {
    const parsed = parseDeleteConflict(e)
    if (parsed) {
      stats.value = {
        owner_count: parsed.owner_count,
        total_amount: parsed.total_amount,
        static_references: parsed.static_references,
      }
      conflict.value = parsed
      actionError.value = ''
    } else {
      const result = describeError(e, '删除道具失败', detail.value?.revision)
      actionError.value = result.message; stale.value = !!result.stale
    }
  } finally {
    busy.value = ''
  }
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && !busy.value) {
    emit('close')
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void load()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="modal is-active" role="dialog" aria-modal="true" aria-labelledby="item-delete-modal-title">
    <div class="modal-background" @click="!busy && emit('close')"></div>
    <div class="modal-card" style="max-width: 580px">
      <header class="modal-card-head">
        <p id="item-delete-modal-title" class="modal-card-title is-size-5">归档 / 删除道具</p>
        <button type="button" class="delete" aria-label="关闭弹窗" :disabled="!!busy" @click="emit('close')"></button>
      </header>

      <section class="modal-card-body">
        <p class="mb-3 is-flex is-align-items-center is-flex-wrap-wrap" style="gap: 0.4rem">
          <span class="tag is-light">#{{ itemId }}</span>
          <span class="tag is-light">{{ kind === 'general' ? '常规道具' : 'LP 回复道具' }}</span>
          <strong>{{ displayName }}</strong>
          <span v-if="isProtected" class="tag is-link is-light">核心货币</span>
          <span v-else class="tag" :class="isCustom ? 'is-primary is-light' : 'is-info is-light'">
            {{ isCustom ? '自制' : '官方' }}
          </span>
        </p>

        <p v-if="loading" class="has-text-grey is-size-7">正在读取玩家持有与静态引用统计…</p>
        <div v-else-if="loadError" class="notification is-danger is-light py-2 is-flex is-align-items-center is-justify-content-space-between" style="gap: 0.5rem">
          <span>{{ loadError }}</span>
          <button type="button" class="button is-small is-danger is-light" @click="load">重试</button>
        </div>
        <template v-else-if="stats">
          <table class="table is-narrow is-fullwidth is-size-7 mb-2">
            <tbody>
              <tr>
                <th>持有玩家数 (owner_count)</th>
                <td><strong>{{ stats.owner_count }}</strong></td>
              </tr>
              <tr>
                <th>玩家持有总量 (total_amount)</th>
                <td><strong>{{ stats.total_amount }}</strong></td>
              </tr>
              <tr>
                <th>静态配置引用 (static_references)</th>
                <td>{{ stats.static_references.length ? `${stats.static_references.length} 处` : '无' }}</td>
              </tr>
            </tbody>
          </table>
          <ul v-if="stats.static_references.length" class="ref-list is-size-7 mb-3">
            <li v-for="refPath in stats.static_references" :key="refPath"><code>{{ refPath }}</code></li>
          </ul>
        </template>

        <div class="box delete-option mt-3">
          <p class="has-text-weight-bold">{{ isArchived ? '取消归档' : '归档道具（推荐，可随时恢复）' }}</p>
          <p class="is-size-7 has-text-grey mb-2">
            归档仅标记目录状态，保留 SQLite 主表记录与玩家背包数据，不破坏客户端与存档兼容性。
          </p>
          <p v-if="isProtected" class="is-size-7 has-text-grey">🔒 核心货币 (ID 2/3/4) 受保护，不可归档。</p>
          <p v-else-if="!detailReady" class="is-size-7 has-text-grey">等待道具详情加载完成后可操作。</p>
          <p v-else-if="!hasRevision" class="is-size-7 has-text-grey">🔒 缺少覆盖版本，暂不可归档。</p>
          <button
            v-else
            type="button"
            class="button is-warning is-small"
            :class="{ 'is-loading': busy === 'archive' }"
            :disabled="!!busy"
            @click="toggleArchive"
          >
            {{ isArchived ? '恢复为活跃状态' : '标记为已归档' }}
          </button>
        </div>

        <div class="box delete-option danger mt-3">
          <p class="has-text-weight-bold has-text-danger">物理硬删除（不可恢复）</p>
          <template v-if="loading">
            <p class="is-size-7 has-text-grey">加载中…</p>
          </template>
          <template v-else-if="loadError || !detailReady">
            <p class="is-size-7 has-text-grey">🔒 无法读取道具持有与引用信息，为保证安全已禁止硬删除，请先重试加载。</p>
          </template>
          <template v-else-if="isProtected">
            <p class="is-size-7 has-text-grey">🔒 核心货币 (ID 2/3/4) 禁止删除。</p>
          </template>
          <template v-else-if="!isCustom">
            <p class="is-size-7 has-text-grey">🔒 官方道具不可硬删除，请使用「归档」或「还原官方」。</p>
          </template>
          <template v-else-if="!hasRevision">
            <p class="is-size-7 has-text-grey">🔒 缺少覆盖版本，不可硬删除。</p>
          </template>
          <template v-else-if="isUnforceableConflict">
            <div class="notification is-danger is-light py-2 px-3 mb-0 is-size-7">
              <p class="has-text-weight-bold mb-1">🔒 无法删除该道具（存在不可强制忽略的引用）</p>
              <p class="mb-1">{{ conflict?.reason || '其他道具的兑换配置 (item_exchange.next_item_id) 正在引用此道具，请先解除引用后再删除，或使用上方的「归档」功能。' }}</p>
              <ul v-if="conflict?.static_references.length" class="ref-list mt-1">
                <li v-for="refPath in conflict.static_references" :key="refPath"><code>{{ refPath }}</code></li>
              </ul>
            </div>
          </template>
          <template v-else>
            <p class="is-size-7 has-text-grey mb-2">
              将删除自制道具及其自定义 PNG 资源。请输入道具名称或 ID 以确认：
            </p>
            <input
              v-model="confirmText"
              class="input is-small mb-2"
              :placeholder="`输入「${displayName}」或 ${itemId}`"
            />

            <div v-if="needsForceConfirm" class="notification is-warning is-light py-2 px-3 mb-2 is-size-7">
              <p class="has-text-weight-bold mb-1">⚠ 服务端检测到玩家持有或静态配置引用（HTTP 409）</p>
              <p v-if="conflict?.reason" class="mb-1">{{ conflict.reason }}</p>
              <p class="mb-2">
                当前有 <strong>{{ stats?.owner_count ?? 0 }}</strong> 名玩家共持有
                <strong>{{ stats?.total_amount ?? 0 }}</strong> 个该道具，静态引用
                <strong>{{ stats?.static_references.length ?? 0 }}</strong> 处。强制删除不会修改玩家背包或引用配置，请确认后果后继续。
              </p>
              <button
                type="button"
                class="button is-danger is-small"
                :class="{ 'is-loading': busy === 'force-delete' }"
                :disabled="!confirmOk || !!busy"
                @click="hardDelete(true)"
              >
                确认强制删除 (force=true)
              </button>
            </div>

            <div v-else class="is-flex is-align-items-center" style="gap: 0.5rem">
              <button
                type="button"
                class="button is-danger is-small"
                :class="{ 'is-loading': busy === 'delete' }"
                :disabled="!confirmOk || !!busy"
                @click="hardDelete(false)"
              >
                永久删除
              </button>
              <span v-if="hasUsageOrRefs" class="is-size-7 has-text-warning-dark">
                存在持有或引用，点击后需再次确认强制删除
              </span>
            </div>
          </template>
        </div>

        <div v-if="actionError" class="notification is-danger is-light py-2 mt-3">{{ actionError }}</div>
        <button v-if="stale" class="button is-small" @click="load">重新加载引用并复核</button>
      </section>

      <footer class="modal-card-foot">
        <button type="button" class="button is-light" :disabled="!!busy" @click="emit('close')">关闭</button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.delete-option {
  box-shadow: none;
  border: 1px solid var(--border);
  padding: 0.85rem 1rem;
}
.delete-option.danger {
  border-color: #f3b4c8;
  background: #fff8fa;
}
.ref-list {
  max-height: 110px;
  overflow: auto;
  padding-left: 1.1rem;
  list-style: disc;
  color: var(--ink-soft);
}
</style>
