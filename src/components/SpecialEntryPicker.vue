<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import type { SpecialEntry } from '../api/songs'
import { difficultyCode } from '../api/songs'
import { difficultyTagClass, entryMatches, entryTitle } from '../rotationEntries'

const props = defineProps<{
  modelValue: number
  entries: SpecialEntry[]
  current: SpecialEntry | null
}>()
const emit = defineEmits<{ (e: 'update:modelValue', v: number): void }>()

const MAX_RESULTS = 80
const open = ref(false)
const query = ref('')
const root = ref<HTMLElement | null>(null)
const input = ref<HTMLInputElement | null>(null)
const panelStyle = ref<Record<string, string>>({})

const results = computed(() => props.entries.filter((e) => entryMatches(e, query.value)))
const shown = computed(() => results.value.slice(0, MAX_RESULTS))
/** A typed positive integer that is not a known entry can still be used (new songs not yet synced locally). */
const manualId = computed(() => {
  const q = query.value.trim().replace(/^#/, '')
  if (!/^[0-9]{1,9}$/.test(q)) return null
  const id = Number(q)
  return id > 0 && !props.entries.some((e) => e.live_difficulty_id === id) ? id : null
})

/** The visible area: the visual viewport on mobile (pinch zoom, on-screen keyboard), else the window. */
function viewport() {
  const visual = window.visualViewport
  return visual
    ? { left: visual.offsetLeft, top: visual.offsetTop, width: visual.width, height: visual.height }
    : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
}

function place() {
  const el = root.value
  if (!el) return
  const r = el.getBoundingClientRect()
  const margin = 8
  const gap = 4
  const vp = viewport()
  const width = Math.max(0, Math.min(Math.max(r.width, 360), vp.width - margin * 2))
  const left = Math.max(vp.left + margin, Math.min(r.left, vp.left + vp.width - width - margin))
  const viewportTop = vp.top + margin
  const viewportBottom = vp.top + vp.height - margin
  const belowTop = Math.max(viewportTop, r.bottom + gap)
  const aboveBottom = Math.min(viewportBottom, r.top - gap)
  const below = viewportBottom - belowTop
  const above = aboveBottom - viewportTop
  const flip = below < 260 && above > below
  const maxHeight = Math.max(0, Math.min(360, flip ? above : below))
  const layoutHeight = document.documentElement.clientHeight || window.innerHeight
  panelStyle.value = {
    left: `${left}px`,
    width: `${width}px`,
    maxHeight: `${maxHeight}px`,
    ...(flip ? { bottom: `${layoutHeight - aboveBottom}px` } : { top: `${belowTop}px` }),
  }
}

function onOutside(ev: MouseEvent) {
  const t = ev.target as Node | null
  if (t && (root.value?.contains(t) || (t as HTMLElement).closest?.('.rot-picker-panel'))) return
  close()
}
function onScroll(ev: Event) {
  if ((ev.target as HTMLElement | null)?.closest?.('.rot-picker-panel')) return
  place()
}
function close() {
  open.value = false
  document.removeEventListener('mousedown', onOutside)
  window.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('resize', place)
  window.visualViewport?.removeEventListener('resize', place)
  window.visualViewport?.removeEventListener('scroll', place)
}
async function toggle() {
  if (open.value) return close()
  query.value = ''
  place()
  open.value = true
  document.addEventListener('mousedown', onOutside)
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', place)
  // Pinch-zoom and the on-screen keyboard change the visual viewport without a window resize: follow it.
  window.visualViewport?.addEventListener('resize', place)
  window.visualViewport?.addEventListener('scroll', place)
  await nextTick()
  input.value?.focus()
}
function useId(id: number) {
  emit('update:modelValue', id)
  close()
}
function pick(e: SpecialEntry) {
  emit('update:modelValue', e.live_difficulty_id)
  close()
}
onBeforeUnmount(close)
</script>

<template>
  <div ref="root" class="rot-picker">
    <button type="button" class="button is-small is-fullwidth rot-picker-btn" @click="toggle">
      <span class="rot-picker-label">
        <template v-if="current">
          <strong>{{ entryTitle(current) }}</strong>
          <span class="tag is-small ml-2" :class="difficultyTagClass(current.difficulty)">{{ difficultyCode(current.difficulty) }}</span>
          <span class="is-size-7 ml-1">★{{ current.stage_level }}</span>
          <span v-if="current.ac_flag" class="tag is-small is-info is-light ml-1">AC</span>
          <span v-if="current.disabled" class="tag is-small is-danger is-light ml-1">已禁用</span>
          <span class="is-size-7 has-text-grey-light ml-2">#{{ current.live_difficulty_id }}</span>
        </template>
        <template v-else-if="modelValue > 0">
          <span class="has-text-danger">⚠ 本地曲库未找到该难度</span>
          <span class="is-size-7 has-text-grey ml-2">#{{ modelValue }}</span>
        </template>
        <span v-else class="has-text-grey">选择特别曲目…</span>
      </span>
      <span class="ml-2 has-text-grey">▾</span>
    </button>
    <Teleport to="body">
      <div v-if="open" class="rot-picker-panel box p-2" :style="panelStyle">
        <input
          ref="input"
          v-model="query"
          class="input is-small mb-2"
          placeholder="搜索 曲名 / 英文名 / 难度，或直接输入难度 ID"
          @keydown.esc="close"
          @keydown.enter.prevent="manualId !== null ? useId(manualId) : shown[0] && pick(shown[0])"
        />
        <div class="rot-picker-list">
          <button v-if="manualId !== null" type="button" class="rot-picker-item rot-picker-manual" @click="useId(manualId)">
            <span class="rot-picker-name">直接使用难度 ID #{{ manualId }}（未同步 / 自定义）</span>
            <span class="is-size-7 has-text-grey">保存时由服务端校验</span>
          </button>
          <button
            v-for="e in shown"
            :key="e.live_difficulty_id"
            type="button"
            class="rot-picker-item"
            :class="{ 'is-current': e.live_difficulty_id === modelValue }"
            @click="pick(e)"
          >
            <span class="rot-picker-name">
              {{ entryTitle(e) }}
              <small v-if="e.name_en && e.name_en !== e.name" class="has-text-grey"> {{ e.name_en }}</small>
            </span>
            <span class="tag is-small" :class="difficultyTagClass(e.difficulty)">{{ difficultyCode(e.difficulty) }}</span>
            <span class="is-size-7">★{{ e.stage_level }}</span>
            <span v-if="e.ac_flag" class="tag is-small is-info is-light">AC</span>
            <span v-if="e.disabled" class="tag is-small is-danger is-light">已禁用</span>
            <span class="is-size-7 has-text-grey-light">#{{ e.live_difficulty_id }}</span>
          </button>
          <p v-if="!shown.length && manualId === null" class="is-size-7 has-text-grey p-2">
            {{ entries.length ? '没有匹配的特别曲目；也可直接输入尚未同步的难度 ID' : '本地曲库中没有可选的特别曲目；可直接输入难度 ID 使用' }}
          </p>
          <p v-else-if="results.length > shown.length" class="is-size-7 has-text-grey p-2">
            仅显示前 {{ shown.length }} 项（共 {{ results.length }}），请继续输入以缩小范围
          </p>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.rot-picker-btn { justify-content: space-between; height: auto; min-height: 2rem; text-align: left; white-space: normal; }
.rot-picker-label { flex: 1; min-width: 0; display: flex; align-items: center; flex-wrap: wrap; }
</style>

<style>
.rot-picker-panel.box { position: fixed; z-index: 1000; display: flex; flex-direction: column; margin: 0; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.18); }
.rot-picker-list { overflow-y: auto; flex: 1; }
.rot-picker-item { display: flex; align-items: center; gap: 0.4rem; width: 100%; padding: 0.3rem 0.5rem; border: 0; background: transparent; cursor: pointer; text-align: left; font-size: 0.8rem; border-radius: 6px; }
.rot-picker-item:hover { background: #f1f5f9; }
.rot-picker-item.is-current { background: #e8f0fe; }
.rot-picker-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
