<script setup lang="ts">
import { computed, markRaw, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import {
  DIFFICULTIES,
  MEMBER_CATEGORIES,
  createSong,
  describeError,
  difficultyCode,
  difficultyLabel,
  getRewardTemplates,
  getSongChart,
  getSongDetail,
  previewAssetUrl,
  updateSong,
  validateBeatmap,
  type AssetUpload,
  type LiveNote,
  type RewardTemplate,
  type SongReferences,
  type SongSaveRequest,
  type Track,
} from '../api/songs'
import { randomChartError } from '../randomChart'
import AppLayout from '../components/AppLayout.vue'
import AssetsSyncBar from '../components/AssetsSyncBar.vue'
import SettingPanel from '../components/SettingPanel.vue'
import {
  blankSetting,
  blankTrack,
  defaultEntry,
  newSettingUi,
  toApiTrack,
  toEditTrack,
  type EditSetting,
  type EditTrack,
  type SettingUi,
} from '../components/songEditorTypes'

const MAX_FILE_BYTES = 20 * 1024 * 1024
const MAX_TOTAL_BYTES = 30 * 1024 * 1024

interface PendingAsset {
  virtual: string
  local: string
  file: File
  url: string
  contentType: string
}

const route = useRoute()
const router = useRouter()
const trackIdParam = computed(() => (route.params.trackId ? Number(route.params.trackId) : null))
const isNew = computed(() => trackIdParam.value === null)

const loading = ref(true)
const loadError = ref('')
const draft = ref<EditTrack | null>(null)
const baselineMap = shallowRef<Map<string, string>>(new Map())
const baselineLabels = new Map<string, string>()
const baseSha = ref<string | null>(null)
/** Official/baseline asset paths captured at load time, used by "还原官方". */
const baselineAssets = { sound: null as string | null, title: null as string | null }
const initialSettings = new Map<string, { difficulty: number; empty: boolean }>()
const baselineCover = new Map<string, string | null>()
const references = ref<SongReferences | null>(null)
const templates = ref<RewardTemplate[]>([])
const uis = reactive<Record<string, SettingUi>>({})
const pending = reactive(new Map<string, PendingAsset>())
const assetDeletes = reactive(new Set<string>())
const chartDeletes = reactive(new Set<string>())
const activeUid = ref('')
const customTrackId = ref<number | null>(null)
const commitMessage = ref('')
const assetError = ref('')
const saving = ref(false)
const saveProblems = ref<string[]>([])
const saveError = ref<{ message: string; lines: string[]; status: number } | null>(null)
const saved = ref<{ text: string; warnings: string[] } | null>(null)
const syncBar = ref<InstanceType<typeof AssetsSyncBar> | null>(null)
let forceLeave = false
let loadSeq = 0

const isOfficial = computed(() => draft.value?.origin === 'official')
const activeSetting = computed(() => draft.value?.settings.find((s) => s._uid === activeUid.value) ?? draft.value?.settings[0] ?? null)
const unusedDifficulties = computed(() => DIFFICULTIES.filter((d) => !draft.value?.settings.some((s) => s.difficulty === d.value)))

/* ------------------------------------------------------------------ */
/* Loading                                                             */
/* ------------------------------------------------------------------ */

function resetTransient() {
  for (const p of pending.values()) URL.revokeObjectURL(p.url)
  pending.clear()
  assetDeletes.clear()
  chartDeletes.clear()
  for (const k of Object.keys(uis)) delete uis[k]
  assetError.value = ''
  saveError.value = null
  saveProblems.value = []
  commitMessage.value = ''
  customTrackId.value = null
}

async function load() {
  const my = ++loadSeq
  loading.value = true
  loadError.value = ''
  resetTransient()
  try {
    const tplPromise = getRewardTemplates()
      .then((r) => r.templates)
      .catch(() => [] as RewardTemplate[])
    if (trackIdParam.value === null) {
      templates.value = await tplPromise
      if (my !== loadSeq) return
      const t = blankTrack()
      const s = blankSetting(4)
      s.entries.push(defaultEntry('normal', null, templates.value))
      t.settings.push(s)
      draft.value = t
      baseSha.value = null
      references.value = null
    } else {
      const [detail, tpls] = await Promise.all([getSongDetail(trackIdParam.value), tplPromise])
      if (my !== loadSeq) return
      templates.value = tpls
      draft.value = toEditTrack(detail.track)
      baseSha.value = detail.base_commit_sha
      references.value = detail.references
    }
    for (const s of draft.value.settings) uis[s._uid] = newSettingUi()
    activeUid.value = draft.value.settings[0]?._uid ?? ''
    takeBaseline()
    void ensureChart(activeSetting.value)
  } catch (e) {
    if (my !== loadSeq) return
    loadError.value = describeError(e, '加载曲目失败').message
    draft.value = null
  } finally {
    if (my === loadSeq) loading.value = false
  }
}

watch(
  () => [route.name, route.params.trackId],
  () => {
    if (route.name === 'song-new' || route.name === 'song-edit') void load()
  },
  { immediate: true },
)

/* ------------------------------------------------------------------ */
/* Diff / dirty tracking                                               */
/* ------------------------------------------------------------------ */

function flatten(v: unknown, path: string, out: Map<string, string>) {
  if (Array.isArray(v) && (path === 'settings' || path.endsWith('.entries'))) {
    for (const item of v as Record<string, unknown>[]) {
      const key = path === 'settings' ? `settings[${String(item._uid)}]` : `${path}[${String(item._uid)}]`
      flatten(item, key, out)
    }
    return
  }
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (k === '_uid' || k === '_new') continue
      flatten(val, path ? `${path}.${k}` : k, out)
    }
    return
  }
  out.set(path, JSON.stringify(v ?? null))
}

function takeBaseline() {
  const m = new Map<string, string>()
  if (draft.value) flatten(JSON.parse(JSON.stringify(draft.value)), '', m)
  baselineMap.value = m
  baselineLabels.clear()
  initialSettings.clear()
  baselineCover.clear()
  baselineAssets.sound = draft.value?.sound_asset ?? null
  baselineAssets.title = draft.value?.title_asset ?? null
  for (const s of draft.value?.settings ?? []) {
    initialSettings.set(s._uid, { difficulty: s.difficulty, empty: !s.entries.length })
    baselineLabels.set(s._uid, difficultyCode(s.difficulty))
    baselineCover.set(s._uid, s.live_icon_asset)
    for (const e of s.entries) baselineLabels.set(e._uid, entryText(e))
  }
}

function entryText(e: { mode: string; live_difficulty_id: number | null }): string {
  return `${e.mode === 'normal' ? '常规曲' : e.mode === 'special' ? '特别曲' : e.mode}${e.live_difficulty_id ? '#' + e.live_difficulty_id : ''}`
}

function labelPath(p: string): string {
  return p
    .replace(/settings\[(s\d+)\]/g, (_, uid: string) => {
      const cur = draft.value?.settings.find((s) => s._uid === uid)
      return `难度${cur ? difficultyCode(cur.difficulty) : (baselineLabels.get(uid) ?? '?')}`
    })
    .replace(/entries\[(e\d+)\]/g, (_, uid: string) => {
      for (const s of draft.value?.settings ?? []) {
        const e = s.entries.find((x) => x._uid === uid)
        if (e) return `条目 ${entryText(e)}`
      }
      return `条目 ${baselineLabels.get(uid) ?? '?'}`
    })
}

const changes = computed(() => {
  const lines: string[] = []
  if (!draft.value) return lines
  const now = new Map<string, string>()
  flatten(JSON.parse(JSON.stringify(draft.value)), '', now)
  const base = baselineMap.value
  const structural = new Set<string>()
  const prefixOf = (p: string, other: Map<string, string>): string => {
    const m = /^(settings\[s\d+\])(\.entries\[e\d+\])?/.exec(p)
    if (!m) return p
    const sp = m[1]
    const settingExistsBoth = [...other.keys()].some((k) => k.startsWith(sp + '.'))
    return settingExistsBoth && m[2] ? m[0] : sp
  }
  for (const [k, v] of now) {
    if (!base.has(k)) structural.add('＋ ' + prefixOf(k, base))
    else if (base.get(k) !== v) lines.push('✎ ' + k)
  }
  for (const k of base.keys()) if (!now.has(k)) structural.add('－ ' + prefixOf(k, now))
  const out = [...structural, ...lines].map(labelPath)
  if (pending.size) out.push(`↑ 上传 ${pending.size} 个资源文件`)
  const charts = Object.values(uis).filter((u) => u.chartDirty).length
  if (charts) out.push(`↑ 上传 ${charts} 份谱面`)
  if (assetDeletes.size) out.push(`－ 删除 ${assetDeletes.size} 个旧资源文件`)
  if (chartDeletes.size) out.push(`－ 删除 ${chartDeletes.size} 份旧谱面`)
  return out
})
const dirty = computed(() => changes.value.length > 0 || (isNew.value && !!draft.value && customTrackId.value !== null))

onBeforeRouteLeave(() => {
  if (forceLeave || saving.value || !dirty.value) return true
  return window.confirm('有尚未保存的修改，确定离开吗？')
})
function beforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value) {
    e.preventDefault()
    e.returnValue = ''
  }
}
window.addEventListener('beforeunload', beforeUnload)
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', beforeUnload)
  for (const p of pending.values()) URL.revokeObjectURL(p.url)
  if (revalTimer !== null) window.clearTimeout(revalTimer)
})

/* ------------------------------------------------------------------ */
/* Assets                                                              */
/* ------------------------------------------------------------------ */

function extOf(name: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(name)
  const e = m ? m[1].toLowerCase() : ''
  return e === 'jpeg' ? 'jpg' : e
}
function swapExt(path: string, ext: string): string {
  return path.replace(/\.[A-Za-z0-9]+$/, '') + '.' + ext
}
const CONTENT_TYPES: Record<string, string> = { mp3: 'audio/mpeg', ogg: 'audio/ogg', png: 'image/png', jpg: 'image/jpeg' }
function token(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}
function localNameFor(virtual: string): string {
  return virtual.replace(/^(en\/)?assets\//, '').replace(/\//g, '_')
}

function isReferenced(path: string): boolean {
  const t = draft.value
  if (!t) return false
  if (t.sound_asset === path || t.title_asset === path || t.title_asset_en === path) return true
  return t.settings.some((s) => s.live_icon_asset === path || s.live_icon_asset_en === path)
}

function retire(path: string) {
  const t = draft.value
  if (!t) return
  const p = pending.get(path)
  if (p) {
    URL.revokeObjectURL(p.url)
    pending.delete(path)
  }
  const local = t.asset_overrides[path]
  if (local) {
    delete t.asset_overrides[path]
    assetDeletes.add('assets/' + local)
  }
}

type Slot = 'sound' | 'title' | 'cover'
function stageAsset(slot: Slot, file: File, s?: EditSetting): string | null {
  const t = draft.value
  if (!t) return null
  assetError.value = ''
  const allowed = slot === 'sound' ? ['mp3', 'ogg'] : ['png', 'jpg']
  const ext = extOf(file.name)
  if (!allowed.includes(ext)) {
    assetError.value = `「${file.name}」格式不支持，仅允许 ${allowed.map((a) => '.' + a).join(' / ')}`
    return null
  }
  if (file.size > MAX_FILE_BYTES) {
    assetError.value = `「${file.name}」超过 20 MB 上限`
    return null
  }
  const cur = slot === 'sound' ? t.sound_asset : slot === 'title' ? t.title_asset : (s?.live_icon_asset ?? null)
  const shared = slot === 'cover' && !!cur && t.settings.some((o) => o !== s && o.live_icon_asset === cur)
  let virtual = cur
  if (!virtual || shared) {
    const base = slot === 'sound' ? 'assets/sound/music' : slot === 'title' ? 'assets/image/live/title' : 'assets/image/live/live_icon'
    virtual = `${base}/custom_${token()}${s ? '_' + difficultyCode(s.difficulty).toLowerCase() : ''}.${ext}`
  } else if (extOf(virtual) !== ext) {
    if (t.origin === 'official') {
      assetError.value = `官方曲目需保持原有格式 .${extOf(virtual)}，请转换后再上传`
      return null
    }
    virtual = swapExt(virtual, ext)
  }
  if (cur && virtual !== cur && !shared) retire(cur)
  const prev = pending.get(virtual)
  if (prev) URL.revokeObjectURL(prev.url)
  const local = t.asset_overrides[virtual] ?? localNameFor(virtual)
  assetDeletes.delete('assets/' + local)
  pending.set(virtual, markRaw({ virtual, local, file, url: URL.createObjectURL(file), contentType: CONTENT_TYPES[ext] ?? file.type }))
  return virtual
}

function probeDuration(url: string): Promise<number | null> {
  return new Promise((resolve) => {
    const a = new Audio()
    a.preload = 'metadata'
    a.onloadedmetadata = () => resolve(Number.isFinite(a.duration) ? a.duration : null)
    a.onerror = () => resolve(null)
    a.src = url
  })
}

function pickedFile(ev: Event): File | null {
  const input = ev.target as HTMLInputElement
  const f = input.files?.[0] ?? null
  input.value = ''
  return f
}

async function onSoundFile(ev: Event) {
  const f = pickedFile(ev)
  const t = draft.value
  if (!f || !t) return
  const v = stageAsset('sound', f)
  if (!v) return
  t.sound_asset = v
  const d = await probeDuration(pending.get(v)?.url ?? '')
  if (d !== null) t.live_time = Math.round(d * 1000) / 1000
}
function onTitleFile(ev: Event) {
  const f = pickedFile(ev)
  const t = draft.value
  if (!f || !t) return
  const v = stageAsset('title', f)
  if (v) t.title_asset = v
}
function onCoverFile(s: EditSetting, f: File) {
  const v = stageAsset('cover', f, s)
  if (v) s.live_icon_asset = v
}
function onCoverReuse(s: EditSetting, path: string) {
  const old = s.live_icon_asset
  s.live_icon_asset = path
  if (old && old !== path && !isReferenced(old)) retire(old)
}
/** Reset an asset slot to its baseline (official) path and drop any pending/saved custom override for it. */
function restoreSlot(slot: Slot, s?: EditSetting) {
  const t = draft.value
  if (!t) return
  const cur = slot === 'sound' ? t.sound_asset : slot === 'title' ? t.title_asset : (s?.live_icon_asset ?? null)
  const base = slot === 'sound' ? baselineAssets.sound : slot === 'title' ? baselineAssets.title : (baselineCover.get(s?._uid ?? '') ?? null)
  if (!base) return
  if (slot === 'sound') t.sound_asset = base
  else if (slot === 'title') t.title_asset = base
  else if (s) s.live_icon_asset = base
  if (cur && cur !== base && !isReferenced(cur)) retire(cur)
  const othersUseBase = t.settings.some((o) => o !== s && o.live_icon_asset === base)
  if (!othersUseBase || slot !== 'cover') retire(base)
}
function canRestore(slot: Slot, s?: EditSetting): boolean {
  const t = draft.value
  if (!t || t.origin !== 'official') return false
  const cur = slot === 'sound' ? t.sound_asset : slot === 'title' ? t.title_asset : (s?.live_icon_asset ?? null)
  const base = slot === 'sound' ? baselineAssets.sound : slot === 'title' ? baselineAssets.title : (baselineCover.get(s?._uid ?? '') ?? null)
  return !!base && (cur !== base || assetIsCustom(base))
}

function assetSrc(path: string | null): string | null {
  if (!path) return null
  return pending.get(path)?.url ?? previewAssetUrl(path)
}
function assetIsCustom(path: string | null): boolean {
  return !!path && !!draft.value && (pending.has(path) || path in draft.value.asset_overrides)
}
const soundSrc = computed(() => assetSrc(draft.value?.sound_asset ?? null))
const titleSrc = computed(() => assetSrc(draft.value?.title_asset ?? null))
const soundCustom = computed(() => assetIsCustom(draft.value?.sound_asset ?? null))
const titleCustom = computed(() => assetIsCustom(draft.value?.title_asset ?? null))
const titleBroken = ref(false)
watch(titleSrc, () => (titleBroken.value = false))

/* ------------------------------------------------------------------ */
/* Beatmaps                                                            */
/* ------------------------------------------------------------------ */

function capitalOf(s: EditSetting): number {
  const e = s.entries.find((x) => x.mode === 'normal' && x.enabled) ?? s.entries.find((x) => x.enabled) ?? s.entries[0]
  return e?.capital_value ?? 25
}

const validateSeq = new Map<string, number>()
async function runValidate(s: EditSetting, autofill = false) {
  const ui = uis[s._uid]
  if (!ui?.notes) return
  const my = (validateSeq.get(s._uid) ?? 0) + 1
  validateSeq.set(s._uid, my)
  ui.validating = true
  try {
    const r = await validateBeatmap({ notes: ui.notes, capital_value: capitalOf(s), ac_flag: s.ac_flag })
    if (validateSeq.get(s._uid) !== my) return
    ui.result = r
    ui.chartError = ''
    if (autofill && r.stats && s.c_rank_combo === 0 && s.b_rank_combo === 0 && s.a_rank_combo === 0 && s.s_rank_combo === 0) autofillCombos(s)
  } catch (e) {
    if (validateSeq.get(s._uid) === my) ui.chartError = describeError(e, '谱面校验失败').message
  } finally {
    if (validateSeq.get(s._uid) === my) ui.validating = false
  }
}

async function ensureChart(s: EditSetting | null) {
  if (!s || trackIdParam.value === null) return
  const ui = uis[s._uid]
  if (!ui || ui.autoLoaded || ui.notes || !s.notes_setting_asset || s.live_setting_id === null) return
  if (s.missing_beatmaps?.some((m) => chartBase(m) === chartBase(s.notes_setting_asset as string))) return
  ui.autoLoaded = true
  ui.loadingChart = true
  try {
    ui.notes = markRaw(await getSongChart(trackIdParam.value, s.notes_setting_asset))
    ui.loadingChart = false
    await runValidate(s)
  } catch (e) {
    ui.chartError = describeError(e, '读取现有谱面失败').message
  } finally {
    ui.loadingChart = false
  }
}
watch(activeSetting, (s) => void ensureChart(s))

/** Collision-free chart name: explicit/known track id when available, otherwise a random `Live_cnew_<token>_<diff>.json`. */
function newChartName(s: EditSetting): string {
  const diff = difficultyCode(s.difficulty).toLowerCase()
  const tid = trackIdParam.value ?? customTrackId.value
  return tid ? `Live_c${tid}_${diff}.json` : `Live_cnew_${token()}_${diff}.json`
}

function chartBase(name: string): string {
  return name.split('/').pop() ?? name
}
/** An uploaded chart satisfies (and therefore clears) the upstream "missing beatmap" declaration. */
function clearMissing(s: EditSetting) {
  if (!s.notes_setting_asset || !s.missing_beatmaps?.length) return
  const names = [s.notes_setting_asset, s.notes_setting_asset_en].filter((n): n is string => !!n).map(chartBase)
  s.missing_beatmaps = s.missing_beatmaps.filter((m) => !names.includes(chartBase(m)))
}

/** Once an explicit track id is entered, rewrite still-pending `Live_cnew_*` chart names to `Live_c<id>_<diff>.json`. */
function renameNewCharts() {
  const t = draft.value
  const id = customTrackId.value
  if (!t || !isNew.value || !id) return
  for (const s of t.settings) {
    const ui = uis[s._uid]
    if (ui?.chartDirty && s.notes_setting_asset && /^Live_cnew_/.test(chartBase(s.notes_setting_asset))) {
      s.notes_setting_asset = `Live_c${id}_${difficultyCode(s.difficulty).toLowerCase()}.json`
    }
  }
}
watch(customTrackId, renameNewCharts)

async function onChartFile(s: EditSetting, f: File) {
  const ui = uis[s._uid]
  if (!ui) return
  ui.chartError = ''
  let parsed: unknown
  try {
    parsed = JSON.parse(await f.text())
  } catch {
    ui.chartError = `「${f.name}」不是合法的 JSON 文件`
    return
  }
  if (!Array.isArray(parsed)) {
    ui.chartError = '谱面 JSON 顶层必须是音符数组（list[LiveNote]）'
    return
  }
  ui.notes = markRaw(parsed as LiveNote[])
  ui.chartDirty = true
  ui.pickedName = f.name
  ui.result = null
  if (!s.notes_setting_asset) s.notes_setting_asset = newChartName(s)
  clearMissing(s)
  await runValidate(s, true)
}

async function downloadChart(s: EditSetting) {
  const ui = uis[s._uid]
  let notes = ui?.notes ?? null
  try {
    if (!notes && trackIdParam.value !== null && s.notes_setting_asset) notes = await getSongChart(trackIdParam.value, s.notes_setting_asset)
  } catch (e) {
    if (ui) ui.chartError = describeError(e, '下载谱面失败').message
    return
  }
  if (!notes) return
  const blob = new Blob([JSON.stringify(notes)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = s.notes_setting_asset ?? 'beatmap.json'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function autofillCombos(s: EditSetting) {
  const rc = uis[s._uid]?.result?.stats?.recommended_combos
  if (!rc) return
  s.c_rank_combo = rc.c
  s.b_rank_combo = rc.b
  s.a_rank_combo = rc.a
  s.s_rank_combo = rc.s
}

// Re-validate when the Marathon-relevant inputs (LP cost / AC flag) change.
let revalTimer: number | null = null
const lastSig = new Map<string, string>()
watch(
  () => (draft.value?.settings ?? []).map((s) => `${s._uid}:${capitalOf(s)}:${s.ac_flag}`).join('|'),
  () => {
    const changed: EditSetting[] = []
    for (const s of draft.value?.settings ?? []) {
      const sig = `${capitalOf(s)}:${s.ac_flag}`
      if (lastSig.get(s._uid) !== undefined && lastSig.get(s._uid) !== sig && uis[s._uid]?.notes) changed.push(s)
      lastSig.set(s._uid, sig)
    }
    if (!changed.length) return
    if (revalTimer !== null) window.clearTimeout(revalTimer)
    revalTimer = window.setTimeout(() => changed.forEach((s) => void runValidate(s)), 400)
  },
)

/* ------------------------------------------------------------------ */
/* Difficulty tabs                                                     */
/* ------------------------------------------------------------------ */

function addSetting(ev: Event) {
  const sel = ev.target as HTMLSelectElement
  const diff = Number(sel.value)
  sel.value = ''
  const t = draft.value
  if (!t || !diff) return
  const s = blankSetting(diff, t.settings[0])
  s.live_track_id = t.live_track_id
  s.entries.push(defaultEntry('normal', null, templates.value))
  t.settings.push(s)
  baselineCover.set(s._uid, s.live_icon_asset)
  uis[s._uid] = newSettingUi()
  activeUid.value = s._uid
}

function removeSetting(s: EditSetting) {
  const t = draft.value
  if (!t) return
  if (t.settings.length <= 1) {
    window.alert('至少需要保留一个难度。')
    return
  }
  const existing = s.live_setting_id !== null
  const msg = existing
    ? `确认移除难度 ${difficultyLabel(s.difficulty)}？该难度已存在于曲库中，保存后将被删除${isOfficial.value ? '（这是官方曲目，可能影响玩家已有进度）' : ''}。`
    : `确认移除难度 ${difficultyLabel(s.difficulty)}？`
  if (!window.confirm(msg)) return
  const idx = t.settings.indexOf(s)
  t.settings.splice(idx, 1)
  const ui = uis[s._uid]
  if (existing && s.notes_setting_asset && !t.settings.some((o) => o.notes_setting_asset === s.notes_setting_asset)) {
    chartDeletes.add(s.notes_setting_asset)
  }
  if (s.live_icon_asset && !isReferenced(s.live_icon_asset) && assetIsCustom(s.live_icon_asset)) retire(s.live_icon_asset)
  if (ui) delete uis[s._uid]
  if (activeUid.value === s._uid) activeUid.value = t.settings[Math.max(0, idx - 1)]?._uid ?? ''
}

/* ------------------------------------------------------------------ */
/* Save                                                                */
/* ------------------------------------------------------------------ */

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => {
      const s = String(fr.result)
      resolve(s.slice(s.indexOf(',') + 1))
    }
    fr.onerror = () => reject(fr.error)
    fr.readAsDataURL(file)
  })
}

function preflight(): string[] {
  const t = draft.value
  const p: string[] = []
  if (!t) return ['没有可保存的内容']
  if (!t.name.trim()) p.push('日文曲名不能为空')
  if (typeof t.name_kana !== 'string' || !t.name_kana.trim()) p.push('假名 name_kana 为必填项')
  if (typeof t.member_tag_id !== 'number' || !Number.isInteger(t.member_tag_id)) p.push('member_tag_id 为必填项（整数）')
  if (typeof t.member_category !== 'number' || !Number.isInteger(t.member_category)) p.push('团体 member_category 为必填项')
  if (!t.title_asset) p.push('标题图 title_asset 为必填项，请上传标题图')
  if (!t.sound_asset) p.push('音频 sound_asset 为必填项，请上传音频文件')
  if (!(Number(t.live_time) >= 0)) p.push('曲长 live_time 必须为非负数')
  if (isNew.value && customTrackId.value !== null && customTrackId.value < 10001) p.push('自定义曲目 ID 必须 ≥ 10001（留空则自动分配）')
  if (isNew.value && t.sound_asset && !pending.has(t.sound_asset)) p.push('新曲目必须上传音频文件（.mp3 / .ogg）')
  if (isNew.value && t.title_asset && !pending.has(t.title_asset)) p.push('新曲目必须上传标题图（PNG / JPG）')
  if (!t.settings.length) p.push('至少需要一个难度')
  const seen = new Map<number, boolean>()
  for (const s of t.settings) {
    const name = difficultyLabel(s.difficulty)
    const original = initialSettings.get(s._uid)
    const unchanged = original?.difficulty === s.difficulty
    if (seen.has(s.difficulty) && !(unchanged && seen.get(s.difficulty))) p.push(`难度 ${name} 重复`)
    seen.set(s.difficulty, unchanged)
    if (!Number.isInteger(s.stage_level) || s.stage_level < 1 || s.stage_level > 12) p.push(`${name}：星级必须是 1–12 的整数`)
    if (!s.live_icon_asset) p.push(`${name}：封面 live_icon_asset 为必填项，请上传封面或复用其他难度封面`)
    const intKeys = [
      'attribute_icon_id', 'asset_background_id', 'lane_count', 'c_rank_score', 'b_rank_score', 'a_rank_score', 's_rank_score',
      'c_rank_combo', 'b_rank_combo', 'a_rank_combo', 's_rank_combo',
    ] as const
    const badInts = intKeys.filter((k) => !Number.isInteger(s[k]))
    if (badInts.length) p.push(`${name}：${badInts.join(', ')} 必须是整数`)
    if (isOfficial.value && s._new && !(Number(s.live_setting_id) > 0)) p.push(`${name}：官方曲目新增难度必须填写 live_setting_id`)
    for (const e of s.entries) {
      const mode = e.mode === 'normal' ? '常规曲' : '特别曲'
      if (isOfficial.value && e._new && !(Number(e.live_difficulty_id) > 0)) p.push(`${name} ${mode}：官方曲目新增条目必须填写 live_difficulty_id`)
      if (!Number.isInteger(e.capital_value)) p.push(`${name} ${mode}：capital_value 必须是整数`)
    }
    const ui = uis[s._uid]
    if (!s.notes_setting_asset || (s.live_setting_id === null && !ui?.chartDirty)) p.push(`${name}：请上传谱面 JSON`)
    if (ui?.result && !ui.result.valid && (ui.chartDirty || ui.result.errors.length)) p.push(`${name}：谱面校验未通过`)
    if (ui?.validating) p.push(`${name}：谱面仍在校验中，请稍候`)
    if (s.random_chart) {
      const stars = s.random_chart.stage_level
      if (!Number.isInteger(stars) || stars < 1 || stars > 12) p.push(`${name}：随机星级必须是 1–12 的整数`)
      const error = randomChartError(s, ui?.result)
      if (s.random_chart.enabled && error) p.push(`${name}：${error}，请关闭随机谱面或更换谱面`)
    }
    if (!s.entries.length && !original?.empty) p.push(`${name}：请至少启用常规曲或特别曲其中一种模式`)
  }
  return p
}

function buildTrack(): Track {
  const t = draft.value as EditTrack
  const api = toApiTrack(t)
  const nul = (v: string | null) => (v && v.trim() ? v.trim() : null)
  api.name = api.name.trim()
  api.name_en = nul(api.name_en)
  api.name_kana = (api.name_kana ?? '').trim()
  api.name_kana_en = nul(api.name_kana_en)
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  api.member_tag_id = num(api.member_tag_id) as number
  api.unit_type_id = num(api.unit_type_id)
  api.live_time = Number(api.live_time) || 0
  for (const s of api.settings) for (const e of s.entries) e.live_setting_id = s.live_setting_id
  if (isNew.value) {
    api.origin = 'custom'
    api.live_track_id = customTrackId.value
  }
  const overrides: Record<string, string> = { ...api.asset_overrides }
  for (const [virtual, p] of pending) if (isReferenced(virtual)) overrides[virtual] = p.local
  api.asset_overrides = overrides
  return api
}

async function save() {
  if (saving.value || !draft.value) return
  saved.value = null
  saveError.value = null
  saveProblems.value = preflight()
  if (saveProblems.value.length) return

  saving.value = true
  try {
    renameNewCharts()
    const track = buildTrack()
    const chart_uploads: Record<string, LiveNote[]> = {}
    for (const s of draft.value.settings) {
      const ui = uis[s._uid]
      if (ui?.chartDirty && ui.notes && s.notes_setting_asset) chart_uploads[s.notes_setting_asset] = ui.notes
    }
    const asset_uploads: Record<string, AssetUpload> = {}
    const asset_deletes = new Set(assetDeletes)
    let total = 0
    for (const p of pending.values()) {
      if (!isReferenced(p.virtual)) continue
      total += p.file.size
      if (total > MAX_TOTAL_BYTES) {
        saveProblems.value = ['本次上传的资源总大小超过 30 MB 上限']
        return
      }
      const key = 'assets/' + p.local
      asset_uploads[key] = { content_base64: await fileToBase64(p.file), content_type: p.contentType }
      asset_deletes.delete(key)
    }
    const chart_deletes = [...chartDeletes].filter((n) => !(n in chart_uploads))
    const body: SongSaveRequest = {
      base_commit_sha: baseSha.value,
      commit_message:
        commitMessage.value.trim() ||
        (isNew.value ? `feat(songs): add custom track ${track.name}` : `feat(songs): update track ${trackIdParam.value}`),
      track,
      chart_uploads,
      chart_deletes,
      asset_uploads,
      asset_deletes: [...asset_deletes],
    }
    const r = isNew.value ? await createSong(body) : await updateSong(trackIdParam.value as number, body)
    saved.value = { text: `已提交到 GitHub（${r.commit_sha.slice(0, 8)}）。构建完成后点击顶部「立即同步到服务器」即可生效。`, warnings: r.warnings ?? [] }
    syncBar.value?.notifyChanged()
    forceLeave = true
    if (isNew.value) await router.replace(`/songs/${r.live_track_id}`)
    else await load()
    forceLeave = false
    window.scrollTo({ top: 0, behavior: 'smooth' })
  } catch (e) {
    saveError.value = describeError(e, '保存失败')
  } finally {
    saving.value = false
    forceLeave = false
  }
}

function discardAndReload() {
  saveError.value = null
  void load()
}
function goBack() {
  void router.push('/songs')
}
function scrollToSync() {
  document.getElementById('assets-sync-bar')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <AppLayout container-class="is-max-widescreen">
    <AssetsSyncBar ref="syncBar" />

    <div class="is-flex is-align-items-center mb-3" style="gap: 0.75rem">
      <button class="button is-small is-light" @click="goBack">← 返回歌曲列表</button>
      <h1 class="title is-5 mb-0">{{ isNew ? '新增自制曲' : `编辑曲目 #${trackIdParam}` }}</h1>
      <span v-if="draft && !isNew" class="tag" :class="isOfficial ? 'is-info is-light' : 'is-primary is-light'">{{ isOfficial ? '官方曲目' : '自制曲' }}</span>
    </div>

    <div v-if="saved" class="notification is-success is-light py-2">
      <button class="delete" @click="saved = null"></button>
      ✅ {{ saved.text }} <a href="#assets-sync-bar" @click.prevent="scrollToSync">查看同步状态 ↑</a>
      <ul v-if="saved.warnings.length" class="is-size-7 mt-1" style="color: #b7791f"><li v-for="(w, i) in saved.warnings" :key="i">⚠ {{ w }}</li></ul>
    </div>

    <p v-if="loading" class="has-text-grey">加载中…</p>
    <div v-else-if="loadError" class="notification is-danger is-light">
      {{ loadError }} <button class="button is-small ml-2" @click="load">重试</button>
    </div>

    <template v-else-if="draft">
      <!-- Basic -->
      <section class="panel-card mb-4">
        <div class="section-title">基本信息</div>
        <div class="columns is-multiline is-variable is-2">
          <div class="column is-6-tablet is-4-desktop">
            <label class="field-label-sm">日文曲名 name <span class="has-text-danger">*</span></label>
            <input v-model="draft.name" class="input is-small" :class="{ 'is-danger': !draft.name.trim() }" />
          </div>
          <div class="column is-6-tablet is-4-desktop">
            <label class="field-label-sm">英文曲名 name_en</label>
            <input v-model="draft.name_en" class="input is-small" />
          </div>
          <div class="column is-6-tablet is-4-desktop">
            <label class="field-label-sm">假名 name_kana <span class="has-text-danger">*</span></label>
            <input v-model="draft.name_kana" class="input is-small" :class="{ 'is-danger': !draft.name_kana?.trim() }" />
          </div>
          <div class="column is-6-tablet is-4-desktop">
            <label class="field-label-sm">英文假名 name_kana_en</label>
            <input v-model="draft.name_kana_en" class="input is-small" />
          </div>
          <div class="column is-6-tablet is-2-desktop">
            <label class="field-label-sm">团体 member_category</label>
            <div class="select is-small is-fullwidth">
              <select v-model.number="draft.member_category">
                <option v-for="c in MEMBER_CATEGORIES" :key="c.value" :value="c.value">{{ c.label }}</option>
              </select>
            </div>
          </div>
          <div class="column is-6-tablet is-2-desktop">
            <label class="field-label-sm">member_tag_id <span class="has-text-danger">*</span></label>
            <input v-model.number="draft.member_tag_id" class="input is-small" :class="{ 'is-danger': !Number.isInteger(draft.member_tag_id) }" type="number" min="0" />
          </div>
          <div class="column is-6-tablet is-2-desktop">
            <label class="field-label-sm">曲长 live_time (秒)</label>
            <input v-model.number="draft.live_time" class="input is-small" type="number" min="0" step="0.001" />
          </div>
          <div v-if="isNew" class="column is-6-tablet is-2-desktop">
            <label class="field-label-sm">曲目 ID（留空自动分配）</label>
            <input v-model.number="customTrackId" class="input is-small" type="number" min="10001" placeholder="≥ 10001" />
          </div>
          <div class="column is-12 is-flex is-align-items-center" style="gap: 1.5rem">
            <label class="is-flex is-align-items-center" style="gap: 0.5rem">
              <span class="switch"><input v-model="draft.enabled" type="checkbox" /><span class="slider"></span></span>
              <span class="is-size-7">启用（玩家可见）</span>
            </label>
            <label class="checkbox is-size-7"><input v-model="draft.archived" type="checkbox" /> 已归档 (archived)</label>
          </div>
        </div>
      </section>

      <!-- Assets -->
      <section class="panel-card mb-4">
        <div class="section-title">曲目资源</div>
        <div v-if="assetError" class="notification is-danger is-light py-2">{{ assetError }}</div>
        <div class="columns is-variable is-4">
          <div class="column is-6">
            <p class="has-text-weight-bold is-size-7 mb-1">音频 sound_asset <span class="has-text-danger">*</span></p>
            <p class="is-size-7 mb-2">
              <span class="tag" :class="soundCustom ? 'is-warning is-light' : 'is-info is-light'">{{ soundCustom ? '已覆盖为自定义资源' : '上游官方资源' }}</span>
              <code class="is-size-7 ml-1">{{ draft.sound_asset ?? '（未设置）' }}</code>
            </p>
            <audio v-if="soundSrc" :key="soundSrc" :src="soundSrc" controls preload="none" style="width: 100%"></audio>
            <p v-else class="help">尚未选择音频</p>
            <div class="is-flex mt-2" style="gap: 0.4rem">
              <label class="button is-small is-light" style="cursor: pointer">
                选择音频（.mp3 / .ogg）
                <input type="file" accept=".mp3,.ogg,audio/mpeg,audio/ogg" hidden @change="onSoundFile" />
              </label>
              <button v-if="canRestore('sound')" class="button is-small is-warning is-light" @click="restoreSlot('sound')">还原官方</button>
            </div>
            <p class="help">选择新文件后会自动读取时长并填入「曲长」。</p>
          </div>
          <div class="column is-6">
            <p class="has-text-weight-bold is-size-7 mb-1">标题图 title_asset <span class="has-text-danger">*</span></p>
            <p class="is-size-7 mb-2">
              <span class="tag" :class="titleCustom ? 'is-warning is-light' : 'is-info is-light'">{{ titleCustom ? '已覆盖为自定义资源' : '上游官方资源' }}</span>
              <code class="is-size-7 ml-1">{{ draft.title_asset ?? '（未设置）' }}</code>
            </p>
            <img v-if="titleSrc && !titleBroken" :src="titleSrc" alt="title" class="title-preview" @error="titleBroken = true" />
            <div v-else class="title-preview title-empty">{{ titleSrc ? '预览加载失败' : '无标题图' }}</div>
            <div class="is-flex mt-2" style="gap: 0.4rem">
              <label class="button is-small is-light" style="cursor: pointer">
                选择标题图（PNG / JPG）
                <input type="file" accept="image/png,image/jpeg" hidden @change="onTitleFile" />
              </label>
              <button v-if="canRestore('title')" class="button is-small is-warning is-light" @click="restoreSlot('title')">还原官方</button>
            </div>
          </div>
        </div>
      </section>

      <!-- Difficulties -->
      <section class="panel-card">
        <div class="section-title">难度设置 settings</div>
        <div class="tabs is-boxed mb-3">
          <ul>
            <li v-for="s in draft.settings" :key="s._uid" :class="{ 'is-active': activeSetting?._uid === s._uid }">
              <a @click="activeUid = s._uid">
                {{ difficultyCode(s.difficulty) }}
                <span class="has-text-grey is-size-7 ml-1">★{{ s.stage_level }}</span>
                <span v-if="s.random_chart?.enabled" class="is-size-7 ml-1">R★{{ s.random_chart.stage_level }}</span>
                <span v-if="s.live_setting_id === null" class="tag is-primary is-light is-small ml-1">新</span>
              </a>
            </li>
            <li v-if="unusedDifficulties.length">
              <a style="padding: 0">
                <span class="select is-small" style="margin: 0 0.5rem">
                  <select aria-label="添加难度" @change="addSetting">
                    <option value="">＋ 添加难度</option>
                    <option v-for="d in unusedDifficulties" :key="d.value" :value="d.value">{{ d.label }}（{{ d.code }}）</option>
                  </select>
                </span>
              </a>
            </li>
          </ul>
        </div>

        <template v-if="activeSetting && uis[activeSetting._uid]">
          <div class="has-text-right mb-2">
            <button class="button is-small is-danger is-light" @click="removeSetting(activeSetting)">移除此难度</button>
          </div>
          <SettingPanel
            :key="activeSetting._uid"
            :setting="activeSetting"
            :ui="uis[activeSetting._uid]"
            :siblings="draft.settings"
            :templates="templates"
            :cover-src="assetSrc(activeSetting.live_icon_asset)"
            :cover-custom="assetIsCustom(activeSetting.live_icon_asset)"
            :can-restore-cover="canRestore('cover', activeSetting)"
            :track-is-official="isOfficial"
            @cover-file="(f) => onCoverFile(activeSetting as EditSetting, f)"
            @cover-restore="restoreSlot('cover', activeSetting)"
            @cover-reuse="(p) => onCoverReuse(activeSetting as EditSetting, p)"
            @chart-file="(f) => onChartFile(activeSetting as EditSetting, f)"
            @chart-download="downloadChart(activeSetting)"
            @autofill="autofillCombos(activeSetting)"
          />
        </template>
        <p v-else class="has-text-grey">请先添加一个难度。</p>
      </section>

      <!-- Save bar -->
      <div class="sticky-save-bar">
        <div v-if="saveProblems.length" class="notification is-warning is-light py-2 mb-2">
          请先修正以下问题：
          <ul class="is-size-7"><li v-for="(p, i) in saveProblems" :key="i">• {{ p }}</li></ul>
        </div>
        <div v-if="saveError" class="notification is-danger is-light py-2 mb-2">
          <strong>{{ saveError.message }}</strong>
          <template v-if="saveError.status === 409">
            <p class="is-size-7">GitHub 上的曲库在你加载后已被修改（或 ID 冲突）。请重新载入最新版本后再编辑。</p>
            <button class="button is-small is-danger mt-1" @click="discardAndReload">重新载入最新版本（丢弃本地修改）</button>
          </template>
          <ul v-if="saveError.lines.length" class="is-size-7"><li v-for="(l, i) in saveError.lines" :key="i">• {{ l }}</li></ul>
        </div>
        <div class="is-flex is-flex-wrap-wrap is-align-items-center" style="gap: 0.75rem">
          <details class="change-summary">
            <summary class="is-size-7" :class="dirty ? 'has-text-weight-bold' : 'has-text-grey'">{{ dirty ? `${changes.length} 处修改` : '暂无修改' }}</summary>
            <ul v-if="changes.length" class="is-size-7 change-list">
              <li v-for="(c, i) in changes.slice(0, 40)" :key="i">{{ c }}</li>
              <li v-if="changes.length > 40">… 另有 {{ changes.length - 40 }} 处</li>
            </ul>
          </details>
          <input v-model="commitMessage" class="input is-small" style="flex: 1; min-width: 220px; max-width: 460px" placeholder="提交说明（可选）" />
          <button class="button is-small is-light" :disabled="saving" @click="discardAndReload">放弃修改</button>
          <button class="button is-primary" :class="{ 'is-loading': saving }" :disabled="saving || (!isNew && !dirty)" @click="save">保存并发布</button>
        </div>
      </div>
    </template>
  </AppLayout>
</template>

<style scoped>
.title-preview { width: 100%; max-width: 280px; max-height: 120px; object-fit: contain; border-radius: 10px; background: #f3ece8; display: block; }
.title-empty { height: 80px; display: flex; align-items: center; justify-content: center; color: var(--ink-soft); font-size: 0.75rem; }
.change-summary { position: relative; }
.change-summary summary { cursor: pointer; }
.change-list { position: absolute; bottom: 1.8rem; left: 0; width: 360px; max-height: 260px; overflow: auto; background: #fff; border: 1px solid var(--border); border-radius: 10px; padding: 0.5rem 0.75rem; box-shadow: var(--shadow); }
</style>
