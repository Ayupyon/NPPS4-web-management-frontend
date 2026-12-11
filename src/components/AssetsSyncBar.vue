<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ApiError } from '../api/client'
import { getSyncStatus, triggerSyncNow, type SyncStatus } from '../api/songs'

const POLL_MS = 5000
const WATCH_AFTER_TRIGGER_MS = 90_000

const status = ref<SyncStatus | null>(null)
const loadError = ref('')
const loading = ref(false)
const syncing = ref(false)
const toast = ref<{ kind: 'success' | 'danger'; text: string } | null>(null)
let timer: number | null = null
let toastTimer: number | null = null
let watchUntil = 0
let unmounted = false

const workflow = computed(() => status.value?.latest_workflow ?? null)
const workflowActive = computed(() => workflow.value?.status === 'queued' || workflow.value?.status === 'in_progress')

type BadgeKind = 'queued' | 'in_progress' | 'success' | 'failure' | 'unknown'
const badge = computed<{ kind: BadgeKind; text: string }>(() => {
  const w = workflow.value
  if (!w) return { kind: 'unknown', text: '无工作流信息' }
  if (w.status === 'queued') return { kind: 'queued', text: 'queued 排队中' }
  if (w.status === 'in_progress') return { kind: 'in_progress', text: 'in_progress 构建中' }
  if (w.conclusion === 'success') return { kind: 'success', text: 'success 构建成功' }
  if (w.conclusion) return { kind: 'failure', text: `failure 构建失败（${w.conclusion}）` }
  return { kind: 'unknown', text: w.status }
})
const badgeClass = computed(
  () =>
    ({
      queued: 'is-warning is-light',
      in_progress: 'is-info is-light',
      success: 'is-success is-light',
      failure: 'is-danger is-light',
      unknown: 'is-light',
    })[badge.value.kind],
)

function short(sha: string | null | undefined): string {
  return sha ? sha.slice(0, 8) : '—'
}
function fmtIso(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString()
}
const commitUrl = computed(() => {
  const s = status.value
  return s?.github_repo && s.github_head_sha ? `https://github.com/${s.github_repo}/commit/${s.github_head_sha}` : null
})

function clearTimer() {
  if (timer !== null) {
    window.clearTimeout(timer)
    timer = null
  }
}
function shouldPoll(): boolean {
  return workflowActive.value || Date.now() < watchUntil
}
function schedule() {
  clearTimer()
  if (unmounted || document.hidden || !shouldPoll()) return
  timer = window.setTimeout(() => void refresh(true), POLL_MS)
}

async function refresh(silent = false) {
  if (!silent) loading.value = true
  try {
    status.value = await getSyncStatus()
    loadError.value = ''
  } catch (e) {
    loadError.value = e instanceof ApiError ? e.message : '获取同步状态失败'
  } finally {
    loading.value = false
    schedule()
  }
}

function showToast(kind: 'success' | 'danger', text: string) {
  toast.value = { kind, text }
  if (toastTimer !== null) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toast.value = null), 8000)
}

async function syncNow() {
  if (syncing.value) return
  syncing.value = true
  try {
    const r = await triggerSyncNow()
    showToast(r.triggered ? 'success' : 'danger', r.triggered ? `已通知服务器同步（${fmtIso(r.triggered_at)}），稍后刷新状态…` : '服务器未接受同步请求')
    watchUntil = Date.now() + WATCH_AFTER_TRIGGER_MS
    await refresh(true)
  } catch (e) {
    showToast('danger', e instanceof ApiError ? e.message : '触发同步失败')
  } finally {
    syncing.value = false
  }
}

function onVisibility() {
  if (document.hidden) clearTimer()
  else void refresh(true)
}

/** Called by parents (e.g. after saving a song) so the bar picks up the new GitHub commit / workflow quickly. */
function notifyChanged() {
  watchUntil = Date.now() + 60_000
  void refresh(true)
}

defineExpose({ refresh: () => refresh(false), notifyChanged })

onMounted(() => {
  void refresh(false)
  document.addEventListener('visibilitychange', onVisibility)
})
onBeforeUnmount(() => {
  unmounted = true
  clearTimer()
  if (toastTimer !== null) window.clearTimeout(toastTimer)
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<template>
  <section id="assets-sync-bar" class="panel-card sync-bar mb-4">
    <div class="is-flex is-flex-wrap-wrap is-align-items-center" style="gap: 0.75rem 1.5rem">
      <div class="sync-block">
        <div class="sync-label">服务器当前版本</div>
        <div v-if="status">
          <code class="sync-hash" :title="status.active_revision ?? ''">{{ short(status.active_revision) }}</code>
          <span class="is-size-7 has-text-grey ml-2">构建于 {{ fmtIso(status.active_built_at) }}</span>
          <span v-if="status.active_track_count != null" class="tag is-light ml-2">{{ status.active_track_count }} 首</span>
        </div>
        <div v-else class="has-text-grey is-size-7">{{ loading ? '加载中…' : '—' }}</div>
      </div>

      <div class="sync-block">
        <div class="sync-label">
          GitHub {{ status?.github_repo ?? '' }}<template v-if="status?.github_branch"> @ {{ status.github_branch }}</template>
        </div>
        <div v-if="status" class="is-flex is-align-items-center is-flex-wrap-wrap" style="gap: 0.4rem">
          <template v-if="status.github_head_sha">
            <a v-if="commitUrl" :href="commitUrl" target="_blank" rel="noopener" class="sync-hash"><code>{{ short(status.github_head_sha) }}</code></a>
            <code v-else class="sync-hash">{{ short(status.github_head_sha) }}</code>
            <span class="is-size-7 has-text-grey sync-msg" :title="status.github_head_message ?? ''">{{ status.github_head_message }}</span>
          </template>
          <span v-else class="is-size-7 has-text-grey">{{ status.github_configured ? 'HEAD 不可用' : 'GitHub 未配置（只读）' }}</span>
          <span v-if="status.in_sync === true" class="tag is-success is-light">已与服务器同步</span>
          <span v-else-if="status.in_sync === false" class="tag is-warning is-light">服务器落后于 GitHub</span>
        </div>
      </div>

      <div class="sync-block">
        <div class="sync-label">最近构建</div>
        <div class="is-flex is-align-items-center" style="gap: 0.4rem">
          <a v-if="workflow?.html_url" :href="workflow.html_url" target="_blank" rel="noopener" class="tag" :class="badgeClass" :data-kind="badge.kind">
            <span v-if="workflowActive" class="spin-dot"></span>{{ badge.text }} ↗
          </a>
          <span v-else class="tag" :class="badgeClass" :data-kind="badge.kind"><span v-if="workflowActive" class="spin-dot"></span>{{ badge.text }}</span>
          <span v-if="workflow?.updated_at" class="is-size-7 has-text-grey">{{ fmtIso(workflow.updated_at) }}</span>
        </div>
      </div>

      <div class="ml-auto is-flex" style="gap: 0.5rem">
        <button class="button is-small is-light" :class="{ 'is-loading': loading }" title="刷新状态" @click="refresh(false)">刷新</button>
        <button class="button is-small is-primary" :class="{ 'is-loading': syncing }" :disabled="syncing" @click="syncNow">立即同步到服务器</button>
      </div>
    </div>

    <p v-if="status?.error" class="help is-warning mt-2">⚠ {{ status.error }}</p>
    <p v-if="loadError" class="help is-danger mt-2">{{ loadError }}</p>
    <div v-if="toast" class="notification py-2 mt-3 mb-0" :class="toast.kind === 'success' ? 'is-success is-light' : 'is-danger is-light'">
      <button class="delete" @click="toast = null"></button>{{ toast.text }}
    </div>
  </section>
</template>

<style scoped>
.sync-bar { padding: 0.85rem 1.25rem; }
.sync-label { color: var(--ink-soft); font-size: 0.75rem; margin-bottom: 0.15rem; }
.sync-hash { background: #f6f1ee; border-radius: 6px; padding: 0.1rem 0.45rem; color: var(--ink); font-size: 0.85rem; }
.sync-msg { max-width: 22rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.spin-dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; margin-right: 0.4rem; animation: pulse 1s infinite ease-in-out; }
@keyframes pulse { 0%, 100% { opacity: 0.25; } 50% { opacity: 1; } }
</style>
