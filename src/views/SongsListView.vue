<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppLayout from '../components/AppLayout.vue'
import AssetsSyncBar from '../components/AssetsSyncBar.vue'
import RotationsModal from '../components/RotationsModal.vue'
import SongDeleteModal from '../components/SongDeleteModal.vue'
import {
  ATTRIBUTES,
  MEMBER_CATEGORIES,
  attributeOf,
  describeError,
  difficultyCode,
  listSongs,
  memberCategoryLabel,
  patchSongStatus,
  previewAssetUrl,
  type SongListItem,
  type SongListQuery,
  type SongOrigin,
  type SongStatusFilter,
} from '../api/songs'

const STORAGE_KEY = 'npps4.songs.filters.v1'

interface Filters {
  q: string
  group: 'all' | number
  attribute: number | null
  origin: 'all' | SongOrigin
  random: 'all' | 'enabled' | 'disabled'
  status: SongStatusFilter
  page: number
  pageSize: number
}
const defaults: Filters = { q: '', group: 'all', attribute: null, origin: 'all', status: 'all', random: 'all', page: 1, pageSize: 25 }

function restore(): Filters {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (raw) return { ...defaults, ...(JSON.parse(raw) as Partial<Filters>) }
  } catch {
    /* ignore */
  }
  return { ...defaults }
}

const router = useRouter()
const filters = reactive<Filters>(restore())
const keyword = ref(filters.q)
const items = ref<SongListItem[]>([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
const notice = ref<{ kind: 'success' | 'danger'; text: string } | null>(null)
const syncBar = ref<InstanceType<typeof AssetsSyncBar> | null>(null)
const showRotations = ref(false)
const deleting = ref<SongListItem | null>(null)
const togglingIds = reactive(new Set<number>())
const coverFailed = reactive(new Set<number>())
let seq = 0
let debounce: number | null = null

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / filters.pageSize)))
const pageWindow = computed(() => {
  const cur = filters.page
  const last = pageCount.value
  const pages: (number | '…')[] = []
  const add = (p: number | '…') => pages.push(p)
  const set = new Set([1, last, cur - 1, cur, cur + 1, cur - 2, cur + 2].filter((p) => p >= 1 && p <= last))
  let prev = 0
  for (const p of [...set].sort((a, b) => a - b)) {
    if (p - prev > 1) add('…')
    add(p)
    prev = p
  }
  return pages
})

function buildQuery(): SongListQuery {
  return {
    q: filters.q.trim() || undefined,
    member_category: filters.group === 'all' ? undefined : filters.group,
    attribute: filters.attribute ?? undefined,
    origin: filters.origin === 'all' ? undefined : filters.origin,
    status: filters.status,
    random_enabled: filters.random === 'all' ? undefined : filters.random === 'enabled' ? 1 : 0,
    page: filters.page,
    page_size: filters.pageSize,
  }
}

async function load() {
  const my = ++seq
  loading.value = true
  try {
    const r = await listSongs(buildQuery())
    if (my !== seq) return
    items.value = r.items
    total.value = r.total
    error.value = ''
    if (r.items.length === 0 && r.total > 0 && filters.page > 1) {
      filters.page = Math.max(1, Math.ceil(r.total / filters.pageSize))
    }
  } catch (e) {
    if (my !== seq) return
    error.value = describeError(e, '加载歌曲列表失败').message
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
  () => [filters.group, filters.attribute, filters.origin, filters.status, filters.random, filters.pageSize],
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

function toggleAttr(id: number) {
  filters.attribute = filters.attribute === id ? null : id
}
function resetFilters() {
  keyword.value = ''
  Object.assign(filters, defaults)
}
const hasFilters = computed(
  () => !!filters.q || filters.group !== 'all' || filters.attribute !== null || filters.origin !== 'all' || filters.status !== 'all' || filters.random !== 'all',
)

function goPage(p: number) {
  if (p < 1 || p > pageCount.value || p === filters.page) return
  filters.page = p
}

function showNotice(kind: 'success' | 'danger', text: string) {
  notice.value = { kind, text }
  if (kind === 'success') syncBar.value?.notifyChanged()
}

async function toggleEnabled(it: SongListItem) {
  if (togglingIds.has(it.live_track_id)) return
  togglingIds.add(it.live_track_id)
  const next = !it.enabled
  try {
    const r = await patchSongStatus(it.live_track_id, { enabled: next, archived: next ? false : it.archived })
    it.enabled = r.enabled
    it.archived = r.archived
    showNotice('success', `#${it.live_track_id} 已${r.enabled ? '启用' : '禁用'}，已提交到 GitHub（${r.commit_sha.slice(0, 8)}），稍后同步到服务器。`)
    if (filters.status !== 'all') void load()
  } catch (e) {
    showNotice('danger', `#${it.live_track_id} 状态切换失败：${describeError(e).message}`)
  } finally {
    togglingIds.delete(it.live_track_id)
  }
}

function onDeleteChanged(p: { kind: 'disabled' | 'deleted'; trackId: number; commitSha: string }) {
  showNotice('success', `#${p.trackId} 已${p.kind === 'deleted' ? '永久删除' : '软下架'}，已提交到 GitHub（${p.commitSha.slice(0, 8)}）。`)
  void load()
}
function onRotationsSaved(p: { commitSha: string }) {
  showNotice('success', `日替曲目轮换已保存并提交到 GitHub（${p.commitSha.slice(0, 8)}）。`)
}

function sortedDiffs(it: SongListItem) {
  return [...it.difficulties].sort((a, b) => a.difficulty - b.difficulty)
}
function fmtTime(sec: number | null): string {
  if (sec == null) return ''
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}
function fallbackColor(it: SongListItem): string {
  return attributeOf(it.attributes[0])?.color ?? '#9aa0b5'
}
function fallbackSoft(it: SongListItem): string {
  return attributeOf(it.attributes[0])?.soft ?? '#eef0f6'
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
      <button class="delete" @click="notice = null"></button>{{ notice.text }}
    </div>

    <section class="panel-card mb-4">
      <div class="is-flex is-flex-wrap-wrap is-align-items-center" style="gap: 0.6rem">
        <input v-model="keyword" class="input is-small" style="max-width: 260px" placeholder="搜索 ID / 日文名 / 假名 / 英文名" />
        <div class="select is-small">
          <select v-model="filters.group" aria-label="团体">
            <option value="all">全部团体</option>
            <option v-for="c in MEMBER_CATEGORIES" :key="c.value" :value="c.value">{{ c.label }}</option>
          </select>
        </div>
        <div class="buttons has-addons mb-0">
          <button
            v-for="a in ATTRIBUTES"
            :key="a.id"
            class="button is-small attr-toggle mb-0"
            :class="{ 'is-active': filters.attribute === a.id }"
            :style="{ '--attr': a.color, '--attr-soft': a.soft }"
            @click="toggleAttr(a.id)"
          >
            {{ a.label }}
          </button>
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
            <option value="enabled">启用</option>
            <option value="disabled">已下架</option>
            <option value="archived">已归档</option>
          </select>
        </div>
        <div class="select is-small">
          <select v-model="filters.random" aria-label="随机谱面">
            <option value="all">全部随机谱面状态</option>
            <option value="enabled">已启用随机谱面</option>
            <option value="disabled">未启用随机谱面</option>
          </select>
        </div>
        <button v-if="hasFilters" class="button is-small is-light" @click="resetFilters">清除筛选</button>

        <div class="ml-auto is-flex" style="gap: 0.5rem">
          <button class="button is-small is-light" @click="showRotations = true">日替曲目轮换管理</button>
          <button class="button is-small is-primary" @click="router.push('/songs/new')">＋ 新增自制曲</button>
        </div>
      </div>
    </section>

    <div v-if="error" class="notification is-danger is-light py-2">{{ error }} <button class="button is-small ml-2" @click="load">重试</button></div>

    <section class="panel-card" style="padding: 0.5rem 0.75rem">
      <div class="table-container">
        <table class="table is-fullwidth is-hoverable song-table">
          <thead>
            <tr>
              <th style="width: 64px"></th>
              <th>曲目</th>
              <th>难度</th>
              <th>模式</th>
              <th class="has-text-centered">启用</th>
              <th style="width: 130px"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="it in items" :key="it.live_track_id" :class="{ 'is-dim': !it.enabled || it.archived }">
              <td>
                <img
                  v-if="it.cover_asset && !coverFailed.has(it.live_track_id)"
                  class="cover"
                  :src="previewAssetUrl(it.cover_asset)"
                  loading="lazy"
                  alt=""
                  @error="coverFailed.add(it.live_track_id)"
                />
                <div v-else class="cover cover-fallback" :style="{ background: fallbackSoft(it), color: fallbackColor(it) }">♪</div>
              </td>
              <td>
                <div class="is-flex is-align-items-center is-flex-wrap-wrap" style="gap: 0.3rem">
                  <span class="tag is-light">#{{ it.live_track_id }}</span>
                  <router-link :to="`/songs/${it.live_track_id}`" class="has-text-weight-bold song-name">{{ it.name }}</router-link>
                  <span class="tag" :class="it.origin === 'official' ? 'is-info is-light' : 'is-primary is-light'">{{ it.origin === 'official' ? '官方' : '自制' }}</span>
                  <span v-if="it.has_custom_assets" class="tag is-warning is-light" title="包含自定义音频/图片资源">🎨 自定义资源</span>
                  <span v-if="it.archived" class="tag is-dark is-light">已归档</span>
                </div>
                <div class="is-size-7 has-text-grey">
                  <span v-if="it.name_en">{{ it.name_en }} · </span>{{ memberCategoryLabel(it.member_category) }}
                  <span v-if="it.live_time"> · {{ fmtTime(it.live_time) }}</span>
                </div>
              </td>
              <td>
                <div class="is-flex is-flex-wrap-wrap" style="gap: 0.25rem">
                  <span
                    v-for="d in sortedDiffs(it)"
                    :key="it.difficulties.indexOf(d)"
                    class="diff-badge"
                    :style="{ '--attr': attributeOf(d.attribute_icon_id)?.color ?? '#9aa0b5' }"
                    :title="`${difficultyCode(d.difficulty)} ★${d.stage_level} · ${attributeOf(d.attribute_icon_id)?.label ?? '属性 ' + d.attribute_icon_id} · ${d.modes.join('/')}`"
                  >
                    {{ difficultyCode(d.difficulty) }}<span class="star">★{{ d.stage_level }}</span>
                    <span v-if="d.random_chart?.enabled" class="ml-1 has-text-link" title="随机谱面">R★{{ d.random_chart.stage_level }}</span>
                  </span>
                </div>
              </td>
              <td>
                <div class="is-flex is-flex-wrap-wrap" style="gap: 0.25rem">
                  <span v-if="it.has_normal" class="tag is-success is-light">常规曲</span>
                  <span v-if="it.has_special" class="tag is-link is-light">特别曲</span>
                  <span v-if="it.in_rotation" class="tag is-warning is-light">轮换</span>
                </div>
              </td>
              <td class="has-text-centered">
                <label class="switch" :title="it.enabled ? '点击禁用' : '点击启用'">
                  <input type="checkbox" :checked="it.enabled" :disabled="togglingIds.has(it.live_track_id)" @click.prevent="toggleEnabled(it)" />
                  <span class="slider" :class="{ busy: togglingIds.has(it.live_track_id) }"></span>
                </label>
              </td>
              <td>
                <div class="buttons is-flex-wrap-nowrap">
                  <button class="button is-small is-primary is-light" @click="router.push(`/songs/${it.live_track_id}`)">编辑</button>
                  <button class="button is-small is-danger is-light" @click="deleting = it">删除</button>
                </div>
              </td>
            </tr>
            <tr v-if="!items.length">
              <td colspan="6" class="has-text-centered has-text-grey py-6">{{ loading ? '加载中…' : '没有符合条件的歌曲' }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="is-flex is-flex-wrap-wrap is-align-items-center is-justify-content-space-between px-2 pb-2" style="gap: 0.5rem">
        <span class="is-size-7 has-text-grey">共 {{ total }} 首 · 第 {{ filters.page }} / {{ pageCount }} 页</span>
        <nav class="pagination is-small mb-0" role="navigation" aria-label="pagination" style="margin: 0">
          <ul class="pagination-list">
            <li><button class="pagination-link" :disabled="filters.page <= 1" @click="goPage(filters.page - 1)">‹</button></li>
            <li v-for="(p, i) in pageWindow" :key="i">
              <span v-if="p === '…'" class="pagination-ellipsis">&hellip;</span>
              <button v-else class="pagination-link" :class="{ 'is-current': p === filters.page }" @click="goPage(p)">{{ p }}</button>
            </li>
            <li><button class="pagination-link" :disabled="filters.page >= pageCount" @click="goPage(filters.page + 1)">›</button></li>
          </ul>
        </nav>
        <div class="select is-small">
          <select v-model.number="filters.pageSize" aria-label="每页数量">
            <option :value="25">25 / 页</option>
            <option :value="50">50 / 页</option>
            <option :value="100">100 / 页</option>
          </select>
        </div>
      </div>
    </section>

    <RotationsModal v-if="showRotations" @close="showRotations = false" @saved="onRotationsSaved" />
    <SongDeleteModal
      v-if="deleting"
      :track-id="deleting.live_track_id"
      :name="deleting.name"
      :origin="deleting.origin"
      :enabled="deleting.enabled"
      @close="deleting = null"
      @changed="onDeleteChanged"
    />
  </AppLayout>
</template>

<style scoped>
.song-table td { vertical-align: middle; }
.song-table tr.is-dim td { opacity: 0.6; }
.song-name { color: var(--ink); }
.song-name:hover { color: var(--smile); }
.cover { width: 52px; height: 52px; border-radius: 10px; object-fit: cover; display: block; background: #f3ece8; }
.cover-fallback { display: flex; align-items: center; justify-content: center; font-size: 1.4rem; font-weight: 800; }
.attr-toggle { border-color: var(--attr); color: var(--attr); background: #fff; }
.attr-toggle.is-active { background: var(--attr); color: #fff; border-color: var(--attr); }
.attr-toggle:hover { background: var(--attr-soft); color: var(--attr); }
.attr-toggle.is-active:hover { background: var(--attr); color: #fff; }
.pagination-link.is-current { background: var(--smile); border-color: var(--smile); color: #fff; }
</style>
