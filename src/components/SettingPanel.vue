<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ATTRIBUTES, DIFFICULTIES, difficultyLabel, type EntryMode, type RewardTemplate } from '../api/songs'
import randomFrame from '../random-frame.png'
import swingRandomFrame from '../swing-random-frame.png'
import { RANDOM_ALGORITHMS, randomChartError, toggleRandomChart } from '../randomChart'
import DensityChart from './DensityChart.vue'
import EntryEditor from './EntryEditor.vue'
import { defaultEntry, type EditEntry, type EditSetting, type SettingUi } from './songEditorTypes'

const props = defineProps<{
  setting: EditSetting
  ui: SettingUi
  siblings: EditSetting[]
  templates: RewardTemplate[]
  coverSrc: string | null
  coverCustom: boolean
  canRestoreCover: boolean
  trackIsOfficial: boolean
}>()
const emit = defineEmits<{
  (e: 'cover-file', f: File): void
  (e: 'cover-restore'): void
  (e: 'cover-reuse', path: string): void
  (e: 'chart-file', f: File): void
  (e: 'chart-download'): void
  (e: 'autofill'): void
}>()

const coverBroken = ref(false)
watch(() => props.coverSrc, () => (coverBroken.value = false))

const normalEntries = computed(() => props.setting.entries.filter((e) => e.mode === 'normal'))
const specialEntries = computed(() => props.setting.entries.filter((e) => e.mode === 'special'))
const reusable = computed(() => props.siblings.filter((s) => s._uid !== props.setting._uid && s.live_icon_asset))

const randomError = computed(() => randomChartError(props.setting, props.ui.result))
const stats = computed(() => props.ui.result?.stats ?? null)
const pills = computed(() => {
  const s = stats.value
  if (!s) return []
  return [
    { label: '总物量', value: String(s.total_notes) },
    { label: '单键', value: String(s.tap_notes) },
    { label: '长条', value: String(s.hold_notes) },
    { label: '滑键', value: String(s.swing_notes) },
    { label: '星星', value: String(s.star_notes) },
    { label: '时长', value: `${s.duration_sec.toFixed(1)}s` },
  ]
})

function addEntry(mode: EntryMode) {
  props.setting.entries.push(defaultEntry(mode, props.setting.live_setting_id, props.templates))
}
function removeEntry(e: EditEntry) {
  const warn = e.live_difficulty_id && !e._new ? `\n该条目已存在（difficulty ID ${e.live_difficulty_id}），移除后玩家的相关进度可能失效；通常更推荐仅关闭其「启用」开关。` : ''
  if (!window.confirm(`确认移除这个 ${e.mode === 'normal' ? '常规曲' : '特别曲'} 条目？${warn}`)) return
  const idx = props.setting.entries.indexOf(e)
  if (idx >= 0) props.setting.entries.splice(idx, 1)
}
function onSettingFlag(key: 'ac_flag' | 'swing_flag', ev: Event) {
  props.setting[key] = (ev.target as HTMLInputElement).checked ? 1 : 0
}
function onFile(ev: Event, kind: 'cover' | 'chart') {
  const input = ev.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = ''
  if (!f) return
  if (kind === 'cover') emit('cover-file', f)
  else emit('chart-file', f)
}
function onReuse(ev: Event) {
  const v = (ev.target as HTMLSelectElement).value
  if (v) emit('cover-reuse', v)
  ;(ev.target as HTMLSelectElement).value = ''
}
</script>

<template>
  <div class="setting-panel">
    <!-- Basics -->
    <div class="columns is-multiline is-variable is-2">
      <div class="column is-6-tablet is-3-desktop">
        <label class="field-label-sm">难度 difficulty</label>
        <div class="select is-small is-fullwidth">
          <select v-model.number="setting.difficulty">
            <option v-for="d in DIFFICULTIES" :key="d.value" :value="d.value">{{ d.label }}（{{ d.code }}）</option>
          </select>
        </div>
      </div>
      <div class="column is-6-tablet is-2-desktop">
        <label class="field-label-sm">星级 stage_level (1–12)</label>
        <input v-model.number="setting.stage_level" class="input is-small" type="number" min="1" max="12" />
      </div>
      <div class="column is-12-tablet is-3-desktop">
        <label class="field-label-sm">属性 attribute_icon_id</label>
        <div class="is-flex" style="gap: 0.4rem">
          <button
            v-for="a in ATTRIBUTES"
            :key="a.id"
            type="button"
            class="attr-chip"
            :class="{ 'is-active': setting.attribute_icon_id === a.id }"
            :style="{ '--attr': a.color }"
            @click="setting.attribute_icon_id = a.id"
          >
            {{ a.label }}
          </button>
        </div>
      </div>
      <div class="column is-6-tablet is-2-desktop">
        <label class="field-label-sm">背景 asset_background_id</label>
        <input v-model.number="setting.asset_background_id" class="input is-small" type="number" min="0" />
      </div>
      <div class="column is-6-tablet is-2-desktop">
        <label class="field-label-sm">轨道数 lane_count</label>
        <input v-model.number="setting.lane_count" class="input is-small" type="number" min="1" />
      </div>
      <div v-if="trackIsOfficial && setting._new" class="column is-6-tablet is-3-desktop">
        <label class="field-label-sm">live_setting_id <span class="has-text-danger">*</span>（官方曲目必须手动指定）</label>
        <input v-model.number="setting.live_setting_id" class="input is-small" :class="{ 'is-danger': !setting.live_setting_id }" type="number" min="1" />
      </div>
      <div class="column is-12">
        <label class="checkbox mr-4 is-size-7"><input type="checkbox" :checked="setting.ac_flag === 1" @change="onSettingFlag('ac_flag', $event)" /> AC 谱面 (ac_flag)</label>
        <label class="checkbox is-size-7"><input type="checkbox" :checked="setting.swing_flag === 1" @change="onSettingFlag('swing_flag', $event)" /> 滑键谱面 (swing_flag)</label>
        <span v-if="setting.ac_flag" class="tag is-warning is-light ml-3">AC 谱面不会进入 Marathon</span>
      </div>
    </div>

    <!-- Thresholds -->
    <div class="section-title mt-3">评级线<button type="button" class="button is-small is-light" :disabled="!stats" @click="emit('autofill')">按谱面推荐自动填充 Combo 线</button></div>
    <div class="columns is-mobile is-multiline is-variable is-2">
      <div v-for="r in (['c', 'b', 'a', 's'] as const)" :key="r" class="column is-6-mobile is-3-tablet">
        <label class="field-label-sm">{{ r.toUpperCase() }} 分数 / Combo</label>
        <div class="is-flex" style="gap: 0.3rem">
          <input v-model.number="setting[`${r}_rank_score`]" class="input is-small" type="number" min="0" :aria-label="`${r} score`" />
          <input v-model.number="setting[`${r}_rank_combo`]" class="input is-small" type="number" min="0" :aria-label="`${r} combo`" />
        </div>
      </div>
    </div>

    <!-- Cover -->
    <div class="section-title mt-3">封面 live_icon_asset <span class="has-text-danger">*</span></div>
    <div class="is-flex is-flex-wrap-wrap is-align-items-center" style="gap: 1rem">
      <img v-if="coverSrc && !coverBroken" :src="coverSrc" class="cover-preview" alt="cover" @error="coverBroken = true" />
      <div v-else class="cover-preview cover-empty">{{ coverSrc ? '预览加载失败' : '无封面' }}</div>
      <div>
        <p class="is-size-7 mb-1">
          <span class="tag" :class="coverCustom ? 'is-warning is-light' : 'is-info is-light'">{{ coverCustom ? '已覆盖为自定义资源' : '上游官方资源' }}</span>
          <code class="is-size-7 ml-1">{{ setting.live_icon_asset ?? '（未设置）' }}</code>
        </p>
        <div class="is-flex is-flex-wrap-wrap" style="gap: 0.4rem">
          <label class="button is-small is-light file-btn">
            选择封面图片（PNG/JPG）
            <input type="file" accept="image/png,image/jpeg" hidden @change="onFile($event, 'cover')" />
          </label>
          <div v-if="reusable.length" class="select is-small">
            <select @change="onReuse">
              <option value="">复用其他难度封面…</option>
              <option v-for="s in reusable" :key="s._uid" :value="s.live_icon_asset ?? ''">{{ difficultyLabel(s.difficulty) }}</option>
            </select>
          </div>
          <button v-if="canRestoreCover" type="button" class="button is-small is-warning is-light" @click="emit('cover-restore')">还原官方</button>
        </div>
      </div>
    </div>

    <div class="section-title mt-4">随机谱面</div>
    <div class="is-flex is-align-items-center is-flex-wrap-wrap" style="gap: 1rem">
      <div v-if="setting.random_chart?.enabled && coverSrc && !coverBroken" class="random-jacket">
        <img :src="coverSrc" alt="随机谱面封面" />
        <img :src="setting.swing_flag ? swingRandomFrame : randomFrame" alt="" />
      </div>
      <label class="checkbox is-size-7">
        <input type="checkbox" :checked="setting.random_chart?.enabled"
          :disabled="!setting.random_chart?.enabled && !!randomError"
          @change="toggleRandomChart(setting, ($event.target as HTMLInputElement).checked)" />
        启用随机谱面
      </label>
      <template v-if="setting.random_chart">
        <label>
          <span class="field-label-sm">随机星级 (1–12)</span>
          <input v-model.number="setting.random_chart.stage_level"
            type="number" min="1" max="12" class="input is-small" />
        </label>
        <label>
          <span class="field-label-sm">随机算法</span>
          <span class="select is-small">
            <select v-model="setting.random_chart.algorithm" :disabled="!setting.random_chart.enabled">
              <option v-for="algorithm in RANDOM_ALGORITHMS" :key="algorithm.value" :value="algorithm.value">{{ algorithm.label }}</option>
            </select>
          </span>
        </label>
      </template>
    </div>
    <p class="help" :class="{ 'is-danger': randomError && setting.random_chart?.enabled }" role="status">
      {{ randomError || (ui.chartError ? '无法校验谱面' : ui.validating || ui.loadingChart ? '校验中…' : ui.result ? '当前谱面支持随机化' : '等待谱面校验') }}
    </p>

    <!-- Beatmap -->
    <div class="section-title mt-4">谱面 Beatmap JSON</div>
    <div class="is-flex is-flex-wrap-wrap is-align-items-center mb-2" style="gap: 0.5rem">
      <label class="button is-small is-primary is-light file-btn">
        上传谱面 JSON
        <input type="file" accept="application/json,.json" hidden @change="onFile($event, 'chart')" />
      </label>
      <button type="button" class="button is-small is-light" :disabled="!setting.notes_setting_asset && !ui.notes" @click="emit('chart-download')">下载当前谱面</button>
      <code class="is-size-7">{{ setting.notes_setting_asset ?? '（尚未设置）' }}</code>
      <span v-if="ui.chartDirty" class="tag is-warning is-light">待上传：{{ ui.pickedName }}</span>
      <span v-if="ui.loadingChart || ui.validating" class="is-size-7 has-text-grey">{{ ui.loadingChart ? '读取谱面…' : '校验中…' }}</span>
    </div>
    <p v-if="setting.missing_beatmaps?.length" class="help" style="color: #b7791f">
      ⚠ 上游缺失该难度的谱面（missing_beatmaps: {{ setting.missing_beatmaps.join(', ') }}）。上传谱面后会自动清除此声明。
    </p>
    <p v-if="ui.chartError" class="help is-danger">{{ ui.chartError }}</p>

    <template v-if="ui.result">
      <div class="mb-2">
        <span class="tag" :class="ui.result.valid ? 'is-success is-light' : 'is-danger is-light'">{{ ui.result.valid ? '校验通过' : '校验未通过' }}</span>
        <span v-if="stats?.has_variable_speed" class="tag is-warning is-light ml-1">含变速 · Marathon 不兼容</span>
      </div>
      <ul v-if="ui.result.errors.length" class="is-size-7 has-text-danger mb-1">
        <li v-for="(m, i) in ui.result.errors" :key="'e' + i">✖ {{ m }}</li>
      </ul>
      <ul v-if="ui.result.warnings.length" class="is-size-7 mb-1" style="color: #b7791f">
        <li v-for="(m, i) in ui.result.warnings" :key="'w' + i">⚠ {{ m }}</li>
      </ul>
      <div v-if="pills.length" class="is-flex is-flex-wrap-wrap mb-2" style="gap: 0.4rem">
        <span v-for="p in pills" :key="p.label" class="tag is-light stat-pill">{{ p.label }} <b class="ml-1">{{ p.value }}</b></span>
        <span v-if="stats" class="tag is-light stat-pill">推荐 Combo
          <b class="ml-1">C{{ stats.recommended_combos.c }} / B{{ stats.recommended_combos.b }} / A{{ stats.recommended_combos.a }} / S{{ stats.recommended_combos.s }}</b></span>
      </div>
      <DensityChart v-if="stats && stats.density_bins.length" :bins="stats.density_bins" />
    </template>

    <!-- Entries -->
    <div class="section-title mt-4">可游玩条目 entries</div>
    <div class="columns is-variable is-3">
      <div class="column is-6">
        <EntryEditor
          v-for="e in normalEntries"
          :key="e._uid"
          :entry="e"
          :templates="templates"
          :track-is-official="trackIsOfficial"
          :list-id="`gr-${e._uid}`"
          @remove="removeEntry(e)"
        />
        <button v-if="!normalEntries.length" type="button" class="button is-small is-light" @click="addEntry('normal')">＋ 添加常规曲条目</button>
      </div>
      <div class="column is-6">
        <EntryEditor
          v-for="e in specialEntries"
          :key="e._uid"
          :entry="e"
          :templates="templates"
          :track-is-official="trackIsOfficial"
          :list-id="`gr-${e._uid}`"
          @remove="removeEntry(e)"
        />
        <button type="button" class="button is-small is-light" @click="addEntry('special')">＋ 添加特别曲条目</button>
        <span v-if="specialEntries.length > 1" class="is-size-7 has-text-grey ml-2">共 {{ specialEntries.length }} 个特别曲条目</span>
      </div>
    </div>
    <p v-if="!normalEntries.length && !specialEntries.length" class="help">该难度没有任何可游玩条目。</p>
  </div>
</template>

<style scoped>
.random-jacket { width: 102px; height: 102px; position: relative; }
.random-jacket img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.random-jacket img:first-child { inset: 3%; width: 94%; height: 94%; }
.cover-preview { width: 96px; height: 96px; border-radius: 12px; object-fit: cover; background: #f3ece8; }
.cover-empty { display: flex; align-items: center; justify-content: center; color: var(--ink-soft); font-size: 0.75rem; text-align: center; }
.file-btn { cursor: pointer; }
.stat-pill b { color: var(--smile); }
</style>
