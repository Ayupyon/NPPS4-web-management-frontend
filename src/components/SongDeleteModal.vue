<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { requireRevision } from '../api/overlays'
import {
  deleteSong,
  describeError,
  getSongDetail,
  patchSongStatus,
  type SongDetail,
} from '../api/songs'

const props = defineProps<{
  trackId: number
  name: string
  origin: 'official' | 'custom'
  enabled: boolean
}>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'changed', payload: { kind: 'disabled' | 'deleted'; trackId: number; revision: number }): void
}>()

const detail = ref<SongDetail | null>(null)
const loading = ref(true)
const loadError = ref('')
const busy = ref<'' | 'soft' | 'hard'>('')
const actionError = ref('')
const stale = ref(false)
const alsoArchive = ref(false)
const confirmText = ref('')

const refs = computed(() => detail.value?.references ?? null)
const canHard = computed(() => refs.value?.can_hard_delete === true)
const confirmOk = computed(() => {
  const t = confirmText.value.trim()
  const trackName = (detail.value?.track.name ?? props.name).trim()
  return t !== '' && (t === trackName || t === String(props.trackId))
})

async function load() {
  loading.value = true
  loadError.value = ''
  stale.value = false
  try {
    detail.value = await getSongDetail(props.trackId)
  } catch (e) {
    loadError.value = describeError(e, '加载引用信息失败').message
  } finally {
    loading.value = false
  }
}

async function softDisable() {
  if (busy.value) return
  busy.value = 'soft'
  actionError.value = ''
  try {
    const r = await patchSongStatus(props.trackId, {
      enabled: false,
      archived: alsoArchive.value ? true : (detail.value?.track.archived ?? false),
      expected_revision: requireRevision(detail.value?.revision),
    })
    emit('changed', { kind: 'disabled', trackId: props.trackId, revision: r.revision })
    emit('close')
  } catch (e) {
    const result = describeError(e, '下架失败', detail.value?.revision)
    actionError.value = result.message; stale.value = !!result.stale
  } finally {
    busy.value = ''
  }
}

async function hardDelete() {
  if (busy.value || !canHard.value || !confirmOk.value) return
  busy.value = 'hard'
  actionError.value = ''
  try {
    const r = await deleteSong(props.trackId, requireRevision(detail.value?.revision))
    emit('changed', { kind: 'deleted', trackId: props.trackId, revision: r.revision })
    emit('close')
  } catch (e) {
    const result = describeError(e, '删除失败', detail.value?.revision)
    actionError.value = result.message; stale.value = !!result.stale
  } finally {
    busy.value = ''
  }
}

onMounted(load)
</script>

<template>
  <div class="modal is-active">
    <div class="modal-background" @click="emit('close')"></div>
    <div class="modal-card" style="max-width: 560px">
      <header class="modal-card-head">
        <p class="modal-card-title is-size-5">删除 / 下架歌曲</p>
        <button class="delete" aria-label="close" @click="emit('close')"></button>
      </header>
      <section class="modal-card-body">
        <p class="mb-3">
          <span class="tag is-light mr-1">#{{ trackId }}</span>
          <strong>{{ name }}</strong>
          <span class="tag ml-2" :class="origin === 'official' ? 'is-info is-light' : 'is-primary is-light'">{{ origin === 'official' ? '官方' : '自制' }}</span>
        </p>

        <p v-if="loading" class="has-text-grey">正在读取引用情况…</p>
        <div v-else-if="loadError" class="notification is-danger is-light py-2">{{ loadError }}</div>
        <template v-else-if="refs">
          <table class="table is-narrow is-fullwidth is-size-7">
            <tbody>
              <tr><th>已有通关记录 (live_clear_count)</th><td>{{ refs.live_clear_count }}</td></tr>
              <tr><th>已解锁玩家 (normal_unlock_count)</th><td>{{ refs.normal_unlock_count }}</td></tr>
              <tr><th>回放记录 (live_replay_count)</th><td>{{ refs.live_replay_count }}</td></tr>
              <tr>
                <th>活动引用 (event_references)</th>
                <td>{{ refs.event_references.length ? refs.event_references.length + ' 项' : '无' }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="refs.event_references.length" class="is-size-7 has-text-grey mb-2" style="word-break: break-all">
            {{ JSON.stringify(refs.event_references) }}
          </p>
        </template>

        <div class="box delete-option mt-4">
          <p class="has-text-weight-bold">软下架 / 禁用（推荐，可恢复）</p>
          <p class="is-size-7 has-text-grey mb-2">保留数据与玩家记录，仅从曲目列表中隐藏。随时可在编辑页重新启用。</p>
          <label class="checkbox is-size-7 mb-2"><input v-model="alsoArchive" type="checkbox" /> 同时标记为「已归档」</label>
          <div>
            <button class="button is-warning is-small" :class="{ 'is-loading': busy === 'soft' }" :disabled="!!busy || loading" @click="softDisable">
              {{ enabled ? '软下架 / 禁用' : '更新为已下架' }}
            </button>
          </div>
        </div>

        <div class="box delete-option danger mt-3">
          <p class="has-text-weight-bold has-text-danger">物理硬删除（不可恢复）</p>
          <template v-if="loading"><p class="is-size-7 has-text-grey">加载中…</p></template>
          <template v-else-if="!canHard">
            <p class="is-size-7 has-text-grey">
              🔒 不可硬删除：{{ refs?.hard_delete_block_reason || '该曲目仍被引用或为官方曲目' }}
            </p>
          </template>
          <template v-else>
            <p class="is-size-7 has-text-grey mb-2">将删除本地覆盖中的曲目。请输入曲名或曲目 ID 以确认：</p>
            <input v-model="confirmText" class="input is-small mb-2" :placeholder="`输入「${detail?.track.name ?? name}」或 ${trackId}`" />
            <button class="button is-danger is-small" :class="{ 'is-loading': busy === 'hard' }" :disabled="!confirmOk || !!busy" @click="hardDelete">
              永久删除
            </button>
          </template>
        </div>

        <div v-if="actionError" class="notification is-danger is-light py-2 mt-3">{{ actionError }}</div>
        <button v-if="stale" class="button is-small" @click="load">重新加载引用并复核</button>
      </section>
      <footer class="modal-card-foot">
        <button class="button is-light" @click="emit('close')">取消</button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.delete-option { box-shadow: none; border: 1px solid var(--border); padding: 0.85rem 1rem; }
.delete-option.danger { border-color: #f3b4c8; background: #fff8fa; }
</style>
