<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { describeError, getRotations, updateRotations, difficultyCode, type RotationRow, type SpecialEntry } from '../api/songs'
import { entryMatches } from '../rotationEntries'
import {
  dayTimeOf,
  daysUntil,
  epochDayForDayTime,
  formatBaseDate,
  formatGameDay,
  formatInputDate,
  gameDayOf,
  inDateRange,
  MAX_EPOCH_DAY,
  MIN_EPOCH_DAY,
  parseInputDate,
  startForToday,
} from '../rotationUtils'
import SpecialEntryPicker from './SpecialEntryPicker.vue'

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'saved', payload: { commitSha: string }): void
}>()

interface Row extends RotationRow {
  _k: number
}

type Issue = 'invalid' | 'conflict' | 'gap' | null

interface Item {
  row: Row
  index: number
  dayTime: number | null
  entry: SpecialEntry | null
  badge: { text: string; cls: string }
  /** The same live_difficulty_id appears on more than one day of this group. */
  repeated: boolean
}

interface GroupView {
  id: number
  size: number
  startDay: number | null
  issue: Issue
  changed: boolean
  items: Item[]
  visible: Item[]
}

const DEFAULT_COMMIT = 'chore(songs): update daily rotations'

let seq = 0
const rows = ref<Row[]>([])
const entries = ref<SpecialEntry[]>([])
const offsetMinutes = ref(0)
const clockOffsetSec = ref(0)
const nowMs = ref(Date.now())
const currentDay = computed(() => gameDayOf(nowMs.value, offsetMinutes.value, clockOffsetSec.value))
let timer: ReturnType<typeof setInterval> | undefined
function refreshNow() {
  nowMs.value = Date.now()
}
const originalGroups = ref(new Map<number, string>())
const alignedGameDays = new Map<number, number>()
const reviewGameDay = ref<number | null>(null)
const dateErrors = ref(new Map<number, string>())
const baseSha = ref<string | null>(null)
const loading = ref(true)
const loadError = ref('')
const saving = ref(false)
const saveError = ref('')
const saveLines = ref<string[]>([])
const warnings = ref<string[]>([])
const stale = ref(false)
const commitMessage = ref('')
const search = ref('')
const groupFilter = ref<number | 'all'>('all')
const rawOpen = ref<Set<number>>(new Set())

const entryMap = computed(() => new Map(entries.value.map((e) => [e.live_difficulty_id, e])))

/** Stable order inside a group: by server `day_time`, unparseable dates last, ties by original position. */
function orderedRows(list: Row[], gid: number): Row[] {
  return list
    .map((r, i) => ({ r, i }))
    .filter((x) => Number(x.r.rotation_group_id) === gid)
    .sort((a, b) => {
      const da = dayTimeOf(a.r.base_date)
      const db = dayTimeOf(b.r.base_date)
      if (da === null && db === null) return a.i - b.i
      if (da === null) return 1
      if (db === null) return -1
      return da - db || a.i - b.i
    })
    .map((x) => x.r)
}

function groupSnapshots(list: RotationRow[]): Map<number, string> {
  const byGroup = new Map<number, RotationRow[]>()
  for (const row of list) {
    const group = byGroup.get(row.rotation_group_id)
    if (group) group.push(row)
    else byGroup.set(row.rotation_group_id, [row])
  }
  return new Map([...byGroup].map(([id, group]) => [id, JSON.stringify(group)]))
}

// Keep the original row order in the payload, including ties in legacy groups.
const draft = computed<RotationRow[]>(() => rows.value.map(({ rotation_group_id, live_difficulty_id, base_date }) => ({
  rotation_group_id,
  live_difficulty_id,
  base_date,
})))
const draftGroups = computed(() => groupSnapshots(draft.value))
function groupChanged(id: number): boolean {
  return draftGroups.value.get(id) !== originalGroups.value.get(id)
}
const dirty = computed(() => draftGroups.value.size !== originalGroups.value.size || [...draftGroups.value.keys()].some(groupChanged))
const groups = computed(() =>
  [...new Set(rows.value.map((r) => Number(r.rotation_group_id)))].filter((n) => !Number.isNaN(n)).sort((a, b) => a - b),
)

function scheduleBadge(dayTime: number | null, size: number, issue: Issue, disabled: boolean): { text: string; cls: string } {
  if (issue === 'conflict') return { text: '同余冲突', cls: 'is-danger' }
  if (dayTime === null) return { text: '日期无效', cls: 'is-danger is-light' }
  const n = daysUntil(dayTime, size, currentDay.value)
  if (n === 0) return disabled ? { text: '今日排期 · 已禁用', cls: 'is-warning is-light' } : { text: '今日', cls: 'is-success' }
  if (n === 1) return { text: '明日', cls: 'is-info is-light' }
  return { text: `下次 ${formatGameDay(currentDay.value + n)}`, cls: 'is-light' }
}

function rowMatches(r: Row, gid: number, entry: SpecialEntry | null, q: string): boolean {
  if (!q) return true
  // A freshly added row has no song yet; keep it visible so the user can fill it in.
  if (!(Number(r.live_difficulty_id) > 0)) return true
  if (String(gid) === q || `轮换组 ${gid}`.includes(q) || `组${gid}` === q.replace(/\s/g, '')) return true
  if (String(r.live_difficulty_id).includes(q)) return true
  return entry ? entryMatches(entry, q) : false
}

function buildView(gid: number): GroupView {
  const ordered = orderedRows(rows.value, gid)
  const size = ordered.length
  const times = ordered.map((r) => dayTimeOf(r.base_date))
  let issue: Issue = null
  if (times.some((t) => t === null)) {
    issue = 'invalid'
  } else {
    const ts = times as number[]
    if (new Set(ts.map((t) => ((t % size) + size) % size)).size < size) issue = 'conflict'
    else if (ts.some((t, i) => i > 0 && t - ts[i - 1] !== 1)) issue = 'gap'
  }
  const counts = new Map<number, number>()
  for (const r of ordered) counts.set(Number(r.live_difficulty_id), (counts.get(Number(r.live_difficulty_id)) ?? 0) + 1)
  const items: Item[] = ordered.map((row, index) => {
    const entry = entryMap.value.get(Number(row.live_difficulty_id)) ?? null
    return {
      row,
      index,
      dayTime: times[index],
      entry,
      badge: scheduleBadge(times[index], size, issue, entry?.disabled ?? false),
      repeated: Number(row.live_difficulty_id) > 0 && (counts.get(Number(row.live_difficulty_id)) ?? 0) > 1,
    }
  })
  // The effective start is the first row's day_time as the server sees it, normalised to a JST midnight date, so
  // rewriting legacy non-midnight rows never changes their rotation phase.
  const first = times[0]
  return {
    id: gid,
    size,
    startDay: first === null || first === undefined ? null : epochDayForDayTime(first),
    issue,
    changed: groupChanged(gid),
    items,
    visible: items,
  }
}

/** Every group, independent of search/filter, for validation. */
const allViews = computed<GroupView[]>(() => groups.value.map(buildView))
const legacyConflicts = computed(() => allViews.value.filter((group) => group.issue === 'conflict' && !group.changed))

function showGroup(id: number) {
  search.value = ''
  groupFilter.value = id
}

const groupViews = computed<GroupView[]>(() => {
  const q = search.value.trim().toLowerCase()
  const out: GroupView[] = []
  for (const gv of allViews.value) {
    if (groupFilter.value !== 'all' && gv.id !== groupFilter.value) continue
    const visible = gv.items.filter((i) => rowMatches(i.row, gv.id, i.entry, q))
    if (visible.length) out.push({ ...gv, visible })
  }
  return out
})

const missingCount = computed(
  () => rows.value.filter((r) => Number(r.live_difficulty_id) > 0 && !entryMap.value.has(Number(r.live_difficulty_id))).length,
)

const problems = computed(() => {
  const out: string[] = []
  for (const gv of allViews.value) {
    const seen = new Set<string>()
    gv.items.forEach(({ row: r }, i) => {
      const d = Number(r.live_difficulty_id)
      if (!Number.isInteger(d) || d < 1) out.push(`轮换组 ${gv.id} 第 ${i + 1} 天：尚未选择曲目`)
      if (dayTimeOf(r.base_date) === null) out.push(`轮换组 ${gv.id} 第 ${i + 1} 天：基准日期无法解析（${r.base_date || '空'}），请点击“按当前顺序重新对齐”`)
      if (seen.has(r.base_date)) out.push(`轮换组 ${gv.id}：基准日期 ${r.base_date} 重复，请点击“按当前顺序重新对齐”`)
      seen.add(r.base_date)
    })
    if (gv.issue === 'conflict' && gv.changed) {
      out.push(`轮换组 ${gv.id}：存在 day_time % ${gv.size} 同余冲突，部分曲目永远不会出场；请点击“按当前顺序重新对齐”修复后再保存`)
    }
  }
  return out
})

async function load() {
  loading.value = true
  loadError.value = ''
  stale.value = false
  try {
    const r = await getRotations()
    rows.value = r.rotations.map((x) => ({ ...x, _k: ++seq }))
    entries.value = r.special_entries ?? []
    offsetMinutes.value = r.game_day_offset_minutes ?? 0
    refreshNow()
    clockOffsetSec.value = r.server_timestamp - Math.floor(nowMs.value / 1000)
    originalGroups.value = draftGroups.value
    alignedGameDays.clear()
    reviewGameDay.value = null
    dateErrors.value.clear()
    baseSha.value = r.base_commit_sha
    rawOpen.value = new Set()
  } catch (e) {
    loadError.value = describeError(e, '加载轮换配置失败').message
  } finally {
    loading.value = false
  }
}

/** Re-date a whole group as `start, start+1, ...` in the given order; the only place base_date is written. */
function rewrite(gid: number, ordered: Row[], startDay: number): boolean {
  if (!inDateRange(startDay) || !inDateRange(startDay + ordered.length - 1)) {
    dateErrors.value.set(gid, `连续生成的基准日期必须在 0001-01-01 至 9999-12-31 内（本组 ${ordered.length} 天）。`)
    return false
  }
  dateErrors.value.delete(gid)
  reviewGameDay.value = null
  ordered.forEach((r, i) => {
    r.rotation_group_id = gid
    r.base_date = formatBaseDate(startDay + i)
  })
  rows.value = [...rows.value.filter((r) => Number(r.rotation_group_id) !== gid), ...ordered]
  return true
}

function groupStart(gv: GroupView): number {
  refreshNow()
  return gv.startDay ?? currentDay.value
}

function startInputValue(day: number | null): string {
  return day !== null && inDateRange(day) ? formatInputDate(day) : ''
}

function setStart(gv: GroupView, event: Event) {
  const input = event.target as HTMLInputElement
  const day = parseInputDate(input.value)
  if (day === null) {
    dateErrors.value.set(gv.id, '请输入 0001-01-01 至 9999-12-31 内的有效起始日期。')
  } else if (rewrite(gv.id, gv.items.map((i) => i.row), day)) {
    alignedGameDays.delete(gv.id)
    return
  }
  input.value = startInputValue(gv.startDay)
}
function move(gv: GroupView, index: number, delta: number) {
  const ordered = gv.items.map((i) => i.row)
  const to = index + delta
  if (to < 0 || to >= ordered.length) return
  ;[ordered[index], ordered[to]] = [ordered[to], ordered[index]]
  rewrite(gv.id, ordered, groupStart(gv))
}
function setToday(gv: GroupView, index: number) {
  refreshNow()
  const alignedGameDay = currentDay.value
  if (rewrite(
    gv.id,
    gv.items.map((i) => i.row),
    startForToday(index, gv.size, alignedGameDay),
  )) alignedGameDays.set(gv.id, alignedGameDay)
}
function removeItem(gv: GroupView, index: number) {
  const ordered = gv.items.map((i) => i.row)
  const start = groupStart(gv)
  ordered.splice(index, 1)
  if (!ordered.length) {
    rows.value = rows.value.filter((r) => Number(r.rotation_group_id) !== gv.id)
    alignedGameDays.delete(gv.id)
    dateErrors.value.delete(gv.id)
    reviewGameDay.value = null
    if (groupFilter.value === gv.id) groupFilter.value = 'all'
    return
  }
  rewrite(gv.id, ordered, start)
}
function addItem(gv: GroupView) {
  const ordered = gv.items.map((i) => i.row)
  ordered.push({ _k: ++seq, rotation_group_id: gv.id, live_difficulty_id: 0, base_date: '' })
  rewrite(gv.id, ordered, groupStart(gv))
}
function realign(gv: GroupView) {
  rewrite(gv.id, gv.items.map((i) => i.row), groupStart(gv))
}
function addGroup() {
  const gid = (groups.value.length ? Math.max(...groups.value) : 0) + 1
  const row: Row = { _k: ++seq, rotation_group_id: gid, live_difficulty_id: 0, base_date: '' }
  refreshNow()
  if (!rewrite(gid, [row], currentDay.value)) return
  groupFilter.value = 'all'
  search.value = ''
}
function setEntry(row: Row, id: number) {
  row.live_difficulty_id = id
  reviewGameDay.value = null
}
function toggleRaw(gid: number, on: boolean) {
  const s = new Set(rawOpen.value)
  if (on) s.add(gid)
  else s.delete(gid)
  rawOpen.value = s
}

async function save() {
  if (saving.value || !dirty.value || problems.value.length) return
  refreshNow()
  if (
    reviewGameDay.value !== currentDay.value &&
    [...alignedGameDays.values()].some((alignedGameDay) => currentDay.value > alignedGameDay)
  ) {
    reviewGameDay.value = currentDay.value
    return
  }
  saving.value = true
  saveError.value = ''
  saveLines.value = []
  warnings.value = []
  try {
    const payload = draft.value
    const r = await updateRotations({
      base_commit_sha: baseSha.value,
      commit_message: commitMessage.value.trim() || DEFAULT_COMMIT,
      rotations: payload,
    })
    warnings.value = r.warnings
    baseSha.value = r.commit_sha
    originalGroups.value = groupSnapshots(payload)
    for (const id of alignedGameDays.keys()) {
      if (!groupChanged(id)) alignedGameDays.delete(id)
    }
    reviewGameDay.value = null
    emit('saved', { commitSha: r.commit_sha })
    if (!r.warnings.length) emit('close')
  } catch (e) {
    const d = describeError(e, '保存失败')
    saveError.value = d.message
    saveLines.value = d.lines
    if (d.status === 409) stale.value = true
  } finally {
    saving.value = false
  }
}

const todayLabel = computed(() => formatGameDay(currentDay.value))

onMounted(() => {
  timer = setInterval(refreshNow, 1000)
  document.addEventListener('visibilitychange', refreshNow)
  void load()
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
  document.removeEventListener('visibilitychange', refreshNow)
})
</script>

<template>
  <div class="modal is-active">
    <div class="modal-background" @click="emit('close')"></div>
    <div class="modal-card" style="width: min(980px, 96vw)">
      <header class="modal-card-head">
        <p class="modal-card-title is-size-5">日替曲目轮换管理</p>
        <button class="delete" aria-label="close" @click="emit('close')"></button>
      </header>
      <section class="modal-card-body">
        <p v-if="loading" class="has-text-grey">加载中…</p>
        <div v-else-if="loadError" class="notification is-danger is-light py-2">
          {{ loadError }} <button class="button is-small ml-2" @click="load">重试</button>
        </div>
        <template v-else>
          <div class="is-flex is-flex-wrap-wrap is-align-items-center mb-2" style="gap: 0.5rem">
            <input v-model="search" class="input is-small" style="max-width: 260px" placeholder="搜索 曲名 / 英文名 / 难度 / 难度ID / 组ID" />
            <div class="select is-small">
              <select v-model="groupFilter">
                <option value="all">全部轮换组</option>
                <option v-for="g in groups" :key="g" :value="g">轮换组 {{ g }}</option>
              </select>
            </div>
            <span class="is-size-7 has-text-grey">共 {{ groups.length }} 组 / {{ rows.length }} 首 · 当前游戏日 {{ todayLabel }}（偏移 {{ offsetMinutes }} 分钟）</span>
            <button class="button is-small is-primary is-light ml-auto" @click="addGroup">＋ 新建轮换组</button>
          </div>

          <div v-if="!entries.length" class="notification is-warning is-light py-2 mb-2 is-size-7">
            本地曲库中没有可选的特别曲目（未安装 live.db_？）。仍可在选择器中直接输入难度 ID，保存时由服务端校验。
          </div>
          <div v-if="missingCount" class="notification is-warning is-light py-2 mb-2 is-size-7">
            有 {{ missingCount }} 条记录引用了本地曲库中找不到的 live_difficulty_id（可能来自尚未同步的新曲，或已被删除）。这些行以“未找到曲目”标出，保存时由服务端再次校验。
          </div>
          <div v-if="legacyConflicts.length" class="notification is-warning is-light py-2 mb-2 is-size-7">
            以下轮换组有遗留的基准日期同余冲突。可保留这些组并保存其他组的修改。
            <button v-for="group in legacyConflicts" :key="group.id" type="button" class="button is-small is-warning is-light ml-1" @click="showGroup(group.id)">
              轮换组 {{ group.id }}
            </button>
          </div>

          <p class="help mb-2">
            每个轮换组循环 N 天，同组曲目按顺序依次出场；调整日期、顺序或增删曲目时，基准日期会按“起始日期 +0, +1, +2…”自动连续生成。
          </p>

          <div v-for="gv in groupViews" :key="gv.id" class="box rot-group p-3 mb-3">
            <div class="is-flex is-flex-wrap-wrap is-align-items-center mb-2" style="gap: 0.5rem 0.75rem">
              <strong>轮换组 {{ gv.id }}</strong>
              <span class="tag is-light">每 {{ gv.size }} 天循环</span>
              <label class="is-flex is-align-items-center is-size-7" style="gap: 0.35rem">
                起始基准日期
                <input
                  class="input is-small"
                  style="width: 9.5rem"
                  type="date"
                  :min="formatInputDate(MIN_EPOCH_DAY)"
                  :max="formatInputDate(MAX_EPOCH_DAY - gv.size + 1)"
                  :value="startInputValue(gv.startDay)"
                  @change="setStart(gv, $event)"
                />
              </label>
              <label class="checkbox is-size-7">
                <input type="checkbox" :checked="rawOpen.has(gv.id)" @change="toggleRaw(gv.id, ($event.target as HTMLInputElement).checked)" />
                显示原始 base_date
              </label>
              <button class="button is-small is-primary is-light ml-auto" @click="addItem(gv)">＋ 添加曲目</button>
            </div>
            <p v-if="dateErrors.has(gv.id)" class="help is-danger mb-2" role="alert">{{ dateErrors.get(gv.id) }}</p>

            <div v-if="gv.issue" class="notification py-2 px-3 mb-2 is-size-7" :class="gv.issue === 'gap' ? 'is-info is-light' : 'is-warning'">
              <template v-if="gv.issue === 'conflict'">
                轮换组 {{ gv.id }} 的多个条目具有相同的 day_time % {{ gv.size }}，游戏只会选取其中一条。
                {{ gv.changed ? '请修复此组的同余冲突后再保存。' : '保留此组即可继续保存其他组的修改。' }}
              </template>
              <template v-else-if="gv.issue === 'invalid'">⚠ 该组存在无法解析的基准日期。</template>
              <template v-else>该组基准日期不是连续的天数，实际出场顺序可能与列表顺序不同。</template>
              <button class="button is-small is-warning ml-2" @click="realign(gv)">按当前顺序重新对齐</button>
            </div>

            <div v-for="it in gv.visible" :key="it.row._k" class="rot-row" :class="{ 'is-today': it.badge.text === '今日' }">
              <div class="rot-day">
                <strong class="is-size-7">第 {{ it.index + 1 }} 天</strong>
                <span class="tag is-small" :class="it.badge.cls">{{ it.badge.text }}</span>
              </div>
              <div class="rot-song">
                <SpecialEntryPicker
                  :model-value="Number(it.row.live_difficulty_id)"
                  :entries="entries"
                  :current="it.entry"
                  @update:model-value="setEntry(it.row, $event)"
                />
                <p v-if="!it.entry && Number(it.row.live_difficulty_id) > 0" class="help is-danger mt-1">
                  本地曲库找不到 live_difficulty_id {{ it.row.live_difficulty_id }}（可能是尚未同步的新曲或已被删除）；可重新选择曲目，或保留并由服务端在保存时校验。
                </p>
                <p v-if="it.repeated" class="help has-text-warning-dark mt-1">
                  该难度在本组中排期多次，每次占用一天。
                  {{ it.entry?.disabled ? '该难度当前已禁用，游戏内不会显示。' : `每 ${gv.size} 天会重复排期。` }}
                </p>
                <p v-else-if="it.entry && it.entry.disabled" class="help has-text-danger mt-1">
                  该曲目（{{ difficultyCode(it.entry.difficulty) }}）已被禁用，保存后会收到警告。
                </p>
                <p v-if="rawOpen.has(gv.id)" class="help has-text-grey mt-1">
                  base_date：<code>{{ it.row.base_date }}</code> · day_time：{{ it.dayTime ?? '—' }}
                </p>
              </div>
              <div class="rot-actions buttons are-small">
                <button class="button is-light" title="上移" :disabled="it.index === 0" @click="move(gv, it.index, -1)">↑</button>
                <button class="button is-light" title="下移" :disabled="it.index === gv.size - 1" @click="move(gv, it.index, 1)">↓</button>
                <button class="button is-success is-light" title="使该曲目今日出场，并自动调整整组起始日期" @click="setToday(gv, it.index)">设为今日出场</button>
                <button class="button is-danger is-light" title="删除" @click="removeItem(gv, it.index)">✕</button>
              </div>
            </div>
          </div>
          <p v-if="!groupViews.length" class="has-text-centered has-text-grey py-4">没有符合条件的轮换组</p>

          <ul v-if="problems.length" class="help is-danger mt-2">
            <li v-for="(p, i) in problems.slice(0, 5)" :key="i">• {{ p }}</li>
            <li v-if="problems.length > 5">… 另有 {{ problems.length - 5 }} 个问题</li>
          </ul>

          <div class="field mt-3">
            <input v-model="commitMessage" class="input is-small" :placeholder="`提交说明（可选）：${DEFAULT_COMMIT}`" />
          </div>
          <div v-if="reviewGameDay !== null" class="notification is-warning is-light py-2 mt-2" role="alert">
            游戏日已切换至 {{ todayLabel }}，今日排期已刷新，草稿已保留。请核对徽标，可重新「设为今日出场」，或点击「确认并保存轮换」保存当前草稿。
          </div>

          <div v-if="saveError" class="notification is-danger is-light py-2 mt-2">
            {{ saveError }}
            <ul v-if="saveLines.length" class="is-size-7 mt-1"><li v-for="(l, i) in saveLines" :key="i">• {{ l }}</li></ul>
            <button v-if="stale" class="button is-small is-danger ml-2" @click="load">重新载入最新配置（将丢弃未保存修改）</button>
          </div>
          <div v-if="warnings.length" class="notification is-warning is-light py-2 mt-2">
            已保存，但有警告：
            <ul class="is-size-7"><li v-for="(w, i) in warnings" :key="i">• {{ w }}</li></ul>
          </div>
        </template>
      </section>
      <footer class="modal-card-foot" style="justify-content: space-between">
        <span class="is-size-7 has-text-grey">{{ dirty ? '有未保存的修改' : '无修改' }}</span>
        <div>
          <button class="button is-light mr-2" @click="emit('close')">关闭</button>
          <button class="button is-primary" :class="{ 'is-loading': saving }" :disabled="!dirty || saving || problems.length > 0 || loading" @click="save">
            {{ reviewGameDay === null ? '保存轮换' : '确认并保存轮换' }}
          </button>
        </div>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.rot-group { border: 1px solid var(--border, #e5e7eb); box-shadow: none; }
.rot-row { display: grid; grid-template-columns: 7rem minmax(0, 1fr) auto; gap: 0.5rem; align-items: start; padding: 0.4rem 0.25rem; border-top: 1px dashed #e5e7eb; }
.rot-row.is-today { background: #f0fdf4; border-radius: 8px; }
.rot-day { display: flex; flex-direction: column; gap: 0.2rem; align-items: flex-start; padding-top: 0.15rem; }
.rot-actions { flex-wrap: nowrap; margin-bottom: 0 !important; }
.rot-actions .button { margin-bottom: 0 !important; }
</style>
