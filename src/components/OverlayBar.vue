<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { subscribeMutations } from '../api/client'
import { countChanges, exportOverlay, overlayAction, requireRevision, staleRevision } from '../api/overlays'
import { useOverlayStore } from '../stores/overlays'

const store = useOverlayStore()
const busy = ref(false)
const message = ref('')
const snapshot = ref<number | undefined>()
const count = computed(() => countChanges(store.status ?? { diff_summary: {} }))
let timer: ReturnType<typeof setInterval> | undefined
let unsubscribe = () => {}
onMounted(() => {
  void store.refresh()
  unsubscribe = subscribeMutations(() => void store.refresh())
  timer = setInterval(() => { if (!document.hidden) void store.refresh() }, 15000)
})
onBeforeUnmount(() => { unsubscribe(); if (timer) clearInterval(timer) })

async function act(action: 'apply' | 'discard' | 'rollback') {
  if (busy.value || !store.status || store.error) return
  const revision = requireRevision(store.status.revision)
  const label = { apply: '应用', discard: '放弃', rollback: '回滚' }[action]
  const scope = `${count.value} 项未应用变更（${store.status.dirty_domains.join('、') || '无脏域'}）`
  const selected = store.status.snapshots.find(item => item.snapshot_id === snapshot.value)
  const target = action === 'rollback' ? (selected ? `目标快照 #${selected.snapshot_id}，版本 ${selected.revision}。` : '目标为上一份快照。') : ''
  if (!window.confirm(`${label}将影响所有域。当前版本 ${revision}，${scope}。${target}确定继续吗？`)) return
  busy.value = true; message.value = ''
  try {
    await overlayAction(action, revision, action === 'rollback' ? snapshot.value : undefined)
    message.value = action === 'discard' ? '未应用变更已放弃。' : action === 'rollback' ? '快照已回滚并应用。' : '变更已应用。'
  } catch (error) {
    const current = staleRevision(error)
    message.value = current !== null
      ? `版本冲突：操作基准 ${revision}，当前版本 ${current}。请刷新并重新确认。`
      : error instanceof Error ? error.message : `${label}失败`
  } finally { await store.refresh(); busy.value = false }
}
async function download() {
  try { await exportOverlay(); message.value = '备份已下载。' }
  catch (error) { message.value = error instanceof Error ? error.message : '备份下载失败' }
}
</script>

<template>
  <section id="overlay-bar" class="box overlay-bar" aria-label="全局覆盖状态">
    <div v-if="store.status" class="is-flex is-flex-wrap-wrap is-align-items-center" style="gap: .5rem">
      <strong>覆盖版本 {{ store.status.revision }}</strong>
      <span>已应用 {{ store.status.applied_revision }}</span>
      <span class="tag" :class="store.status.pending_apply ? 'is-warning' : 'is-success is-light'">
        {{ store.status.pending_apply ? `${count} 项待应用 · ${store.status.dirty_domains.join('、')}` : '无待应用差异' }}
      </span>
      <button class="button is-small is-primary" :disabled="busy || !!store.error" @click="act('apply')">应用变更</button>
      <button class="button is-small is-warning is-light" :disabled="busy || !!store.error || !store.status.pending_apply" @click="act('discard')">放弃未应用变更</button>
      <select v-model="snapshot" class="select is-small" aria-label="回滚快照">
        <option :value="undefined">上一快照</option>
        <option v-for="item in store.status.snapshots" :key="item.snapshot_id" :value="item.snapshot_id">
          #{{ item.snapshot_id }} · 版本 {{ item.revision }} · {{ item.created_at }}
        </option>
      </select>
      <button class="button is-small" :disabled="busy || !!store.error || (snapshot === undefined ? store.status.snapshots.length < 2 : !store.status.snapshots.some(item => item.snapshot_id === snapshot))" @click="act('rollback')">回滚快照</button>
      <button class="button is-small" :disabled="busy" @click="download">下载 SQLite 备份</button>
      <button class="button is-small is-ghost" :disabled="busy" @click="store.refresh()">刷新</button>
    </div>
    <p v-if="store.error" class="has-text-danger">{{ store.error }} <button class="button is-small" @click="store.refresh()">重试</button></p>
    <p v-if="store.status?.apply_status?.error" class="has-text-danger" role="alert">
      应用状态：{{ store.status.apply_status.state }} · {{ store.status.apply_status.error }}
    </p>
    <p v-if="message" role="status">{{ message }}</p>
    <details v-if="store.status && count" class="mt-2">
      <summary>查看差异</summary>
      <div v-for="(diff, domain) in store.status.diff_summary" :key="domain">
        <strong>{{ domain }}</strong>
        <ul><li v-for="kind in (['added', 'updated', 'deleted'] as const)" :key="kind">
          {{ { added: '新增', updated: '更新', deleted: '删除' }[kind] }}：
          {{ (diff[kind] || []).map(item => `${item.kind}/${item.entry_key}${item.gameplay_affecting ? '（影响游戏）' : '（不影响游戏）'}`).join('、') || '无' }}
        </li></ul>
      </div>
    </details>
  </section>
</template>
