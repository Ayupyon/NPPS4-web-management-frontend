<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ApiError } from '../api/client'
import { getSyncStatus, triggerSyncNow, type ModuleDeployment } from '../api/songs'

// Edits reach GitHub first. The installed catalog changes only after CI builds and deploy activates it.
const props = defineProps<{
  module: 'units' | 'events'
  /** The browser holds unsaved or uncommitted local drafts. */
  draft?: boolean
  /** Changes whenever a save commits, so the status is read again. */
  committed?: string
}>()
const state = ref<ModuleDeployment | null>(null)
const failed = ref('')
const loading = ref(false)
const syncing = ref(false)
const notice = ref('')
const short = (sha: string | null | undefined) => sha ? sha.slice(0, 8) : '—'

async function refresh() {
  loading.value = true
  failed.value = ''
  try {
    const status = await getSyncStatus()
    state.value = status.modules?.[props.module] ?? (status.github_head_sha ? {
      active_revision: status.active_revision, github_head_sha: status.github_head_sha,
      in_sync: !!status.in_sync, pending_deployment: status.in_sync === false,
    } : null)
  } catch (error) {
    state.value = null
    failed.value = error instanceof ApiError ? error.message : '无法读取部署状态'
  } finally { loading.value = false }
}

async function syncNow() {
  if (syncing.value) return
  syncing.value = true
  notice.value = ''
  try {
    const result = await triggerSyncNow()
    notice.value = result.triggered ? '已通知服务器同步，请稍后刷新状态' : '服务器未接受同步请求'
    await refresh()
  } catch (error) {
    notice.value = error instanceof ApiError ? error.message : '触发同步失败'
  } finally { syncing.value = false }
}

onMounted(refresh)
watch(() => props.committed, () => void refresh())
const label = computed(() => {
  if (failed.value) return failed.value
  if (!state.value) return loading.value ? '正在读取部署状态…' : '部署状态不可用'
  if (state.value.pending_deployment) {
    return `待部署 · GitHub ${short(state.value.github_head_sha)} · 已安装 ${short(state.value.active_revision)}`
  }
  return `已部署 · ${short(state.value.active_revision)}`
})
defineExpose({ refresh })
</script>

<template>
  <div class="deployment line" role="status" :data-module="module" :aria-busy="loading || syncing">
    <span class="tag" :class="state?.pending_deployment ? 'is-warning is-light' : state ? 'is-success is-light' : 'is-light'"
      data-deployment>{{ label }}</span>
    <span v-if="draft" class="tag is-info is-light" data-draft>本机草稿未提交</span>
    <button class="button is-small is-ghost" type="button" :disabled="loading || syncing" @click="refresh">刷新</button>
    <button v-if="state?.pending_deployment" class="button is-small is-primary is-light" type="button"
      :class="{ 'is-loading': syncing }" :disabled="syncing" @click="syncNow">立即同步</button>
    <span v-if="notice" class="is-size-7 muted">{{ notice }}</span>
  </div>
</template>

<style scoped>
.deployment { gap: .4rem; flex-wrap: wrap; }
</style>
