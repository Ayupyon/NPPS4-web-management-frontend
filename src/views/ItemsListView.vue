<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppLayout from '../components/AppLayout.vue'
import AssetsSyncBar from '../components/AssetsSyncBar.vue'
import ItemCard from '../components/ItemCard.vue'
import ItemDeleteModal from '../components/ItemDeleteModal.vue'
import { describeError } from '../api/songs'
import {
  DEFAULT_ITEM_FILTERS,
  PAGE_SIZE_OPTIONS,
  archiveItem,
  buildPageWindow,
  formatSubtypeLabel,
  getItemDetail,
  listItems,
  normalizePersistedFilters,
  reconcileSubtypeFilter,
  type ItemKind,
  type ItemListQuery,
  type ItemSummary,
  type ItemsFilterState,
  type SubtypeOption,
} from '../api/items'

const STORAGE_KEY = 'npps4.items.filters.v1'

function restore(): ItemsFilterState {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (raw) return normalizePersistedFilters(JSON.parse(raw))
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_ITEM_FILTERS }
}

const router = useRouter()
const filters = reactive<ItemsFilterState>(restore())
const keyword = ref(filters.q)
const items = ref<ItemSummary[]>([])
const subtypes = ref<SubtypeOption[]>([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
const notice = ref<{ kind: 'success' | 'danger'; text: string } | null>(null)
const syncBar = ref<InstanceType<typeof AssetsSyncBar> | null>(null)
const deleting = ref<ItemSummary | null>(null)
const archivingIds = reactive(new Set<string>())
let seq = 0
let debounce: number | null = null

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / filters.pageSize)))
const pageWindow = computed(() => buildPageWindow(filters.page, pageCount.value))
const hasFilters = computed(
  () =>
    !!filters.q.trim() ||
    filters.subtype !== '' ||
    filters.origin !== 'all' ||
    filters.status !== 'all',
)

function buildQuery(): ItemListQuery {
  return {
    kind: filters.kind,
    q: filters.q.trim() || undefined,
    subtype: filters.subtype || undefined,
    origin: filters.origin === 'all' ? undefined : filters.origin,
    status: filters.status,
    page: filters.page,
    page_size: filters.pageSize,
  }
}

async function load() {
  const my = ++seq
  loading.value = true
  try {
    const r = await listItems(buildQuery())
    if (my !== seq) return
    subtypes.value = r.subtypes
    const validSubtype = reconcileSubtypeFilter(filters.subtype, r.subtypes)
    if (validSubtype !== filters.subtype) {
      filters.subtype = validSubtype
      filters.page = 1
      return
    }
    items.value = r.items
    total.value = r.total
    error.value = ''
    if (r.total === 0 && filters.page > 1) {
      filters.page = 1
    } else if (r.items.length === 0 && r.total > 0 && filters.page > 1) {
      filters.page = Math.max(1, Math.ceil(r.total / filters.pageSize))
    }
  } catch (e) {
    if (my !== seq) return
    items.value = []
    total.value = 0
    error.value = describeError(e, '加载道具列表失败').message
  } finally {
    if (my === seq) loading.value = false
  }
}

watch(keyword, (v) => {
  if (debounce !== null) window.clearTimeout(debounce)
  debounce = window.setTimeout(() => {
    if (filters.q !== v) {
      filters.q = v
      filters.page = 1
    }
  }, 300)
})

watch(
  () => [filters.subtype, filters.origin, filters.status, filters.pageSize],
  () => {
    filters.page = 1
  },
)

watch(
  () => ({ ...filters }),
  (f) => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(f))
    } catch {
      /* ignore */
    }
    void load()
  },
)

function switchKind(kind: ItemKind) {
  if (filters.kind === kind) return
  items.value = []
  subtypes.value = []
  total.value = 0
  filters.kind = kind
  filters.subtype = ''
  filters.page = 1
}

function resetFilters() {
  keyword.value = ''
  filters.q = ''
  filters.subtype = ''
  filters.origin = 'all'
  filters.status = 'all'
  filters.page = 1
}

function goPage(p: number) {
  if (p < 1 || p > pageCount.value || p === filters.page) return
  filters.page = p
}

function showNotice(kind: 'success' | 'danger', text: string) {
  notice.value = { kind, text }
  if (kind === 'success') syncBar.value?.notifyChanged()
}

function keyOf(it: ItemSummary): string {
  return `${it.kind}:${it.item_id}`
}

async function toggleArchive(it: ItemSummary) {
  if (it.protected || loading.value) return
  const k = keyOf(it)
  if (archivingIds.has(k)) return
  archivingIds.add(k)
  try {
    const detail = await getItemDetail(it.kind, it.item_id)
    if (!detail.base_commit_sha) {
      showNotice('danger', `#${it.item_id} 归档失败：服务端未返回仓库提交基准（GitHub 写入可能未配置）。`)
      return
    }
    const nextArchived = !it.archived
    const r = await archiveItem(it.kind, it.item_id, {
      archived: nextArchived,
      base_commit_sha: detail.base_commit_sha,
    })
    it.archived = nextArchived
    showNotice(
      'success',
      `#${it.item_id} 已${nextArchived ? '归档' : '取消归档'}，已提交到 GitHub（${r.commit_sha.slice(0, 8)}），稍后同步到服务器。`,
    )
    if (filters.status !== 'all') void load()
  } catch (e) {
    showNotice('danger', `#${it.item_id} 归档状态切换失败：${describeError(e).message}`)
  } finally {
    archivingIds.delete(k)
  }
}

function onModalChanged(p: { action: 'archived' | 'unarchived' | 'deleted'; itemId: number; commitSha: string }) {
  const label = p.action === 'deleted' ? '永久删除' : p.action === 'archived' ? '归档' : '取消归档'
  showNotice('success', `#${p.itemId} 已${label}，已提交到 GitHub（${p.commitSha.slice(0, 8)}）。`)
  void load()
}

onMounted(() => void load())
onBeforeUnmount(() => {
  if (debounce !== null) window.clearTimeout(debounce)
})
</script>

<template>
  <AppLayout>
    <AssetsSyncBar ref="syncBar" />

    <div v-if="notice" class="notification py-2" :class="notice.kind === 'success' ? 'is-success is-light' : 'is-danger is-light'">
      <button type="button" class="delete" aria-label="关闭提示" @click="notice = null"></button>{{ notice.text }}
    </div>

    <section class="panel-card mb-4">
      <div class="is-flex is-flex-wrap-wrap is-align-items-center is-justify-content-space-between mb-3" style="gap: 0.75rem">
        <div class="buttons has-addons mb-0 kind-tabs" role="tablist" aria-label="道具分类">
          <button
            type="button"
            role="tab"
            :aria-selected="filters.kind === 'general'"
            class="button is-small mb-0"
            :class="{ 'is-active': filters.kind === 'general' }"
            @click="switchKind('general')"
          >
            常规道具 (general)
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="filters.kind === 'recovery'"
            class="button is-small mb-0"
            :class="{ 'is-active': filters.kind === 'recovery' }"
            @click="switchKind('recovery')"
          >
            LP 回复道具 (recovery)
          </button>
        </div>

        <button
          type="button"
          class="button is-small is-primary"
          @click="router.push(`/items/new/${filters.kind}`)"
        >
          ＋ 新建自制道具
        </button>
      </div>

      <div class="is-flex is-flex-wrap-wrap is-align-items-center" style="gap: 0.6rem">
        <input
          v-model="keyword"
          class="input is-small"
          style="max-width: 260px"
          aria-label="搜索道具"
          placeholder="搜索 ID / 日文名 / 英文名 / 描述"
        />

        <div class="select is-small">
          <select v-model="filters.subtype" aria-label="子类型">
            <option value="">全部子类型</option>
            <option v-for="s in subtypes" :key="s.value" :value="s.value">
              {{ formatSubtypeLabel(s.value, s.label) }}
            </option>
          </select>
        </div>

        <div class="select is-small">
          <select v-model="filters.origin" aria-label="来源">
            <option value="all">全部来源</option>
            <option value="official">官方</option>
            <option value="custom">自制</option>
          </select>
        </div>

        <div class="select is-small">
          <select v-model="filters.status" aria-label="状态">
            <option value="all">全部状态</option>
            <option value="active">活跃</option>
            <option value="archived">已归档</option>
          </select>
        </div>

        <button v-if="hasFilters" type="button" class="button is-small is-light" @click="resetFilters">清除筛选</button>

        <span class="is-size-7 has-text-grey ml-auto">共 {{ total }} 项</span>
      </div>
    </section>

    <div v-if="error" class="notification is-danger is-light py-2">
      {{ error }}
      <button type="button" class="button is-small ml-2" @click="load">重试</button>
    </div>

    <div v-if="loading && !items.length" class="panel-card has-text-centered has-text-grey py-6">
      正在加载道具列表…
    </div>

    <div v-else-if="!items.length" class="panel-card has-text-centered has-text-grey py-6">
      没有符合条件的道具
    </div>

    <section v-else class="item-grid mb-4" :class="{ 'is-loading-grid': loading }">
      <ItemCard
        v-for="it in items"
        :key="keyOf(it)"
        :item="it"
        :archiving="archivingIds.has(keyOf(it))"
        :disabled="loading"
        @edit="router.push(`/items/${it.kind}/${it.item_id}`)"
        @toggle-archive="toggleArchive(it)"
        @delete="deleting = it"
      />
    </section>

    <section class="panel-card py-3 px-4">
      <div class="is-flex is-flex-wrap-wrap is-align-items-center is-justify-content-space-between" style="gap: 0.5rem">
        <span class="is-size-7 has-text-grey">共 {{ total }} 项 · 第 {{ filters.page }} / {{ pageCount }} 页</span>
        <nav class="pagination is-small mb-0" role="navigation" aria-label="道具列表分页" style="margin: 0">
          <ul class="pagination-list">
            <li>
              <button
                type="button"
                class="pagination-link"
                aria-label="上一页"
                :disabled="filters.page <= 1"
                @click="goPage(filters.page - 1)"
              >
                ‹
              </button>
            </li>
            <li v-for="(p, i) in pageWindow" :key="i">
              <span v-if="p === '…'" class="pagination-ellipsis" aria-hidden="true">&hellip;</span>
              <button
                v-else
                type="button"
                class="pagination-link"
                :class="{ 'is-current': p === filters.page }"
                :aria-label="`第 ${p} 页`"
                :aria-current="p === filters.page ? 'page' : undefined"
                @click="goPage(p)"
              >
                {{ p }}
              </button>
            </li>
            <li>
              <button
                type="button"
                class="pagination-link"
                aria-label="下一页"
                :disabled="filters.page >= pageCount"
                @click="goPage(filters.page + 1)"
              >
                ›
              </button>
            </li>
          </ul>
        </nav>
        <div class="select is-small">
          <select v-model.number="filters.pageSize" aria-label="每页数量">
            <option v-for="n in PAGE_SIZE_OPTIONS" :key="n" :value="n">{{ n }} / 页</option>
          </select>
        </div>
      </div>
    </section>

    <ItemDeleteModal
      v-if="deleting"
      :kind="deleting.kind"
      :item-id="deleting.item_id"
      :name="deleting.name || deleting.name_en || `#${deleting.item_id}`"
      :origin="deleting.origin"
      :archived="deleting.archived"
      :protected-item="deleting.protected"
      @close="deleting = null"
      @changed="onModalChanged"
    />
  </AppLayout>
</template>

<style scoped>
.kind-tabs .button.is-active {
  background: var(--smile);
  border-color: var(--smile);
  color: #fff;
  font-weight: 700;
}
.is-loading-grid {
  opacity: 0.65;
  transition: opacity 0.15s ease;
}
.pagination-link.is-current {
  background: var(--smile);
  border-color: var(--smile);
  color: #fff;
}
</style>
