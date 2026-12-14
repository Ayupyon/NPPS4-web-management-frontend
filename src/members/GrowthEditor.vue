<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { attributes } from './editor'
import {
  applyRange, cellKey, modes, type EditableMode, type GrowthDraft, type GrowthMode, type RangeOperation, type Rows,
} from './growth'
import type { MemberText } from './text'

const props = defineProps<{
  l: MemberText; rows: Record<GrowthMode, Rows>; defaults: number[]; invalid: Set<string>; baseInvalid: boolean
}>()
const draft = defineModel<GrowthDraft>({ required: true })
const preview = defineModel<number>('preview', { required: true })
const t = (key: string) => props.l.t(key)
const options = [
  { mode: 'original', hint: '调整满级属性', path: 'M3 20L10 15L17 13L27 4' },
  { mode: 'custom', hint: '设置关键等级', path: 'M3 20L10 7L19 12L27 4' },
  { mode: 'manual', hint: '单独或批量修改', path: 'M3 20H10V15H18V10H26V4' },
] as const
const cap = props.rows.original.length
const modeError = (name: GrowthMode) => name === 'original' ? props.baseInvalid
  : [...props.invalid].some(k => k.startsWith(name + '.'))
const mode = computed((): EditableMode => draft.value.mode === 'manual' ? 'manual' : 'custom')
const manual = computed(() => mode.value === 'manual')
const base = computed(() => manual.value ? props.rows.custom : props.rows.original)
const key = (lv: number, col: number) => cellKey(mode.value, lv, col)
const allLevels = Array.from({ length: cap }, (_, i) => i + 1)
const levels = computed(() => manual.value ? allLevels : draft.value.levels)
const size = 8
const page = ref(0)
const pages = computed(() => Math.ceil(levels.value.length / size))
const shown = computed(() => levels.value.slice(page.value * size, (page.value + 1) * size))
const target = ref('')
const canGo = computed(() => /^\d+$/.test(target.value) && +target.value >= 1 && +target.value <= cap
  && (manual.value || !levels.value.includes(+target.value)))
const hasRow = (lv: number) => attributes.some((_, i) => key(lv, i) in draft.value.edits)
const hasEdits = computed(() => Object.keys(draft.value.edits).some(k => k.startsWith(mode.value + '.'))
  || (!manual.value && props.defaults.join() !== levels.value.join()))

const start = ref('1')
const end = ref(String(cap))
const column = ref(1)
const operation = ref<RangeOperation>('add')
const amount = ref<number | ''>(100)
const rangeError = ref(false)
const undo = ref<GrowthDraft['edits']>()
const actions = { add: '固定增减', percent: '按比例调整', linear: '区间插值', reset: '还原区间' }
function replace(edits: GrowthDraft['edits'], anchors = draft.value.levels) {
  draft.value = { ...draft.value, edits, levels: anchors }
  undo.value = undefined
  rangeError.value = false
}
function goTo(lv: number) {
  const index = levels.value.indexOf(lv)
  if (index >= 0) page.value = Math.floor(index / size)
}
watch(preview, goTo)
watch(() => draft.value.mode, () => {
  page.value = 0
  target.value = ''
  undo.value = undefined
  rangeError.value = false
  goTo(preview.value)
}, { immediate: true })
watch(pages, n => { page.value = Math.min(page.value, n - 1) })
function choose(lv: number) {
  preview.value = lv
  goTo(lv)
}
function jump() {
  if (!canGo.value) return
  const lv = Number(target.value)
  if (!manual.value) {
    const edits = { ...draft.value.edits }
    // Split an existing segment at its current value, not at the master value.
    props.rows.custom[lv - 1].forEach((value, i) => {
      if (value !== base.value[lv - 1][i]) edits[key(lv, i)] = String(value)
    })
    replace(edits, [...levels.value, lv].sort((a, b) => a - b))
  }
  preview.value = lv
  nextTick(() => goTo(lv))
  target.value = ''
}
function edit(lv: number, col: number, event: Event) {
  const value = (event.target as HTMLInputElement).value
  const edits = { ...draft.value.edits }
  if (value === String(base.value[lv - 1][col])) delete edits[key(lv, col)]
  else edits[key(lv, col)] = value
  replace(edits)
  preview.value = lv
}
function resetRow(lv: number, remove = false) {
  const edits = { ...draft.value.edits }
  attributes.forEach((_, i) => { delete edits[key(lv, i)] })
  replace(edits, remove ? levels.value.filter(n => n !== lv) : draft.value.levels)
}
function resetMode() {
  if (!window.confirm(props.l.tr('还原当前模式的全部改动？', 'このモードの変更を元に戻しますか？', 'Reset all edits in this mode?'))) return
  const edits = Object.fromEntries(Object.entries(draft.value.edits).filter(([k]) => !k.startsWith(mode.value + '.')))
  replace(edits, manual.value ? draft.value.levels : [...props.defaults])
}
function batch() {
  const old = draft.value.edits
  const next = applyRange(old, props.rows.manual, props.rows.custom, column.value, Number(start.value), Number(end.value),
    operation.value, amount.value === '' ? NaN : amount.value)
  if (!next) { rangeError.value = true; return }
  replace(next)
  undo.value = old
  choose(+start.value)
}
</script>

<template>
  <div class="growth-settings">
    <div class="line mb-2">
      <h3>{{ t('成长模式') }}</h3>
      <div v-if="cap > 100" class="select is-small ml-auto">
        <select id="growth-curve" :value="draft.curve" :aria-label="t('突破曲线')"
          @change="draft = { ...draft, curve: Number(($event.target as HTMLSelectElement).value) }">
          <option v-for="n in [1, 2]" :key="n" :value="n">{{ t('突破曲线') }} {{ n }}</option>
        </select>
      </div>
    </div>
    <div class="mode-options" role="group" :aria-label="t('成长模式')">
      <button v-for="option in options" :key="option.mode" :data-growth="option.mode"
        :aria-pressed="draft.mode === option.mode" :aria-invalid="modeError(option.mode)"
        @click="draft = { ...draft, mode: option.mode }">
        <svg viewBox="0 0 30 24" aria-hidden="true">
          <path :d="option.path" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
          <circle v-if="option.mode === 'custom'" cx="10" cy="7" r="2.5" fill="currentColor" />
          <circle v-if="option.mode === 'custom'" cx="19" cy="12" r="2.5" fill="currentColor" />
        </svg>
        <span><b>{{ t(modes[option.mode]) }}</b><small>{{ t(option.hint) }}</small></span>
      </button>
    </div>
    <template v-if="draft.mode !== 'original'">
      <p class="muted hint">
        {{ manual ? l.tr('逐级修改只影响本级，未改动的等级沿用自定义成长。', '編集したレベルだけを上書きします。ほかはカスタム成長を使います。', 'Edit a single level. Other levels follow the custom curve.')
          : l.tr('修改关键等级后，仅在相邻关键等级间对该属性做线性插值，结果四舍五入。', '変更した能力値のみ、隣接する基準レベルの間を線形補間して四捨五入します。', 'Edited stats interpolate linearly between adjacent key levels, rounded to the nearest integer.') }}
      </p>
      <div class="line tools">
        <label for="targetLevel">{{ t(manual ? '等级' : '关键等级') }}</label>
        <input id="targetLevel" v-model="target" class="input is-small" inputmode="numeric" :placeholder="'1–' + cap" @keydown.enter.prevent="jump" />
        <button id="goLevel" class="button is-small is-primary is-light" :disabled="!canGo" @click="jump">{{ manual ? t('跳至') : '+ ' + t('添加等级') }}</button>
        <button class="button is-small is-ghost ml-auto" :disabled="!hasEdits" @click="resetMode">{{ t('还原本模式') }}</button>
      </div>
      <details v-if="manual" class="batch">
        <summary>{{ t('批量调整') }}</summary>
        <div class="line tools">
          <div class="select is-small"><select id="batchAttr" v-model="column" :aria-label="t('属性')">
            <option v-for="(attr, i) in attributes" :key="attr" :value="i">{{ attr }}</option>
          </select></div>
          <span>Lv.</span>
          <input id="batchStart" v-model="start" class="input is-small" inputmode="numeric" :aria-label="t('起始等级')" />
          <span>–</span>
          <input id="batchEnd" v-model="end" class="input is-small" inputmode="numeric" :aria-label="t('结束等级')" />
          <div class="select is-small"><select id="batchOp" v-model="operation" :aria-label="t('批量调整')">
            <option v-for="(label, op) in actions" :key="op" :value="op">{{ t(label) }}</option>
          </select></div>
          <template v-if="operation === 'add' || operation === 'percent'">
            <input id="batchAmount" v-model="amount" class="input is-small" type="number" :aria-label="t(actions[operation])" />
            <span v-if="operation === 'percent'">%</span>
          </template>
          <button id="applyRange" class="button is-small is-primary" :disabled="!!invalid.size" @click="batch">{{ t('应用') }}</button>
          <button v-if="undo" class="button is-small is-light" @click="undo && replace(undo)">{{ t('撤销批量调整') }}</button>
        </div>
        <p v-if="operation === 'linear'" class="muted">{{ t('保留区间两端，自动填入中间等级。') }}</p>
        <p v-if="rangeError" class="help is-danger" role="alert">{{ t('请选择有效的等级区间和数值，结果必须是正整数。') }}</p>
      </details>
      <div class="matrix">
        <div class="matrix-row matrix-head">
          <span>{{ t('等级') }}</span>
          <span v-for="attr in attributes" :key="attr" :class="attr">{{ attr }}</span>
        </div>
        <div v-for="lv in shown" :key="lv" class="matrix-row" :class="{ current: preview === lv }">
          <button class="lv" :aria-pressed="preview === lv" @click="choose(lv)">Lv.{{ lv }}</button>
          <input v-for="(attr, i) in attributes" :id="key(lv, i)" :key="key(lv, i)" class="input is-small"
            :class="{ edited: key(lv, i) in draft.edits, 'is-danger': invalid.has(key(lv, i)) }"
            :aria-label="'Lv.' + lv + ' ' + attr" :aria-invalid="invalid.has(key(lv, i))" inputmode="numeric"
            :title="t('原始值') + ' ' + base[lv - 1][i]" :value="draft.edits[key(lv, i)] ?? base[lv - 1][i]"
            @focus="preview = lv" @input="edit(lv, i, $event)" />
          <div class="row-tools">
            <button :title="t('还原本行')" :aria-label="t('还原本行') + ' Lv.' + lv" :disabled="!hasRow(lv)" @click="resetRow(lv)">↶</button>
            <button v-if="!manual && lv !== 1 && lv !== cap" :title="t('删除等级')" :aria-label="t('删除等级') + ' Lv.' + lv" @click="resetRow(lv, true)">×</button>
          </div>
        </div>
      </div>
      <p v-if="modeError(mode)" class="help is-danger" role="alert">{{ t('请输入正整数') }}</p>
      <div v-if="pages > 1" class="line paging">
        <button class="button is-small" :disabled="!page" :aria-label="t('上一页')" @click="choose(levels[(page-1)*size])">‹</button>
        {{ page + 1 }} / {{ pages }}
        <button class="button is-small" :disabled="page + 1 === pages" :aria-label="t('下一页')" @click="choose(levels[(page+1)*size])">›</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.growth-settings { margin-top: 1rem; }
h3 { font-weight: 700; font-size: .9rem; }
.mode-options { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: .65rem; }
.mode-options button { display: flex; align-items: center; gap: .65rem; padding: .78rem; border-radius: 10px; border: 1px solid var(--border); color: var(--ink); text-align: left; }
.mode-options button:hover { border-color: var(--smile); }
.mode-options button[aria-invalid=true] b::after { content: ' !'; color: #c7385d; }
.mode-options button[aria-pressed=true] { border-color: var(--smile); color: #b72462; background: #fff5fa; box-shadow: inset 0 0 0 1px var(--smile); }
.mode-options svg { width: 25px; flex-shrink: 0; }
.mode-options b, .mode-options small { display: block; line-height: 1.35; }
.mode-options b { font-size: .91rem; }
.mode-options small { font-size: .74rem; color: var(--ink-soft); margin-top: .16rem; }
.hint, .tools, .batch, .paging { font-size: .81rem; margin-top: .85rem; }
.tools { flex-wrap: wrap; gap: .4rem; }
.tools .input { width: 4.3rem; }
.batch { background: var(--cream); padding: .6rem .8rem; border-radius: 8px; }
.batch summary, .lv { cursor: pointer; color: var(--ink); font-weight: 600; }
.batch p { margin-top: .5rem; }
.matrix { margin-top: .9rem; overflow-x: auto; }
.matrix-row { display: grid; align-items: center; grid-template-columns: 4rem minmax(0,.6fr) repeat(3,minmax(0,1fr)) 3.6rem; gap: .6rem; padding: .38rem .5rem; font-size: .82rem; text-align: center; }
.matrix-row + .matrix-row { border-top: 1px solid var(--border); }
.matrix-row.current { background: #fff7fb; }
.matrix-head { color: var(--ink-soft); font-size: .78rem; background: var(--cream); border-radius: 8px 8px 0 0; }
.matrix-head span:not(:first-child)::before { content: ''; display: inline-block; width: .52rem; height: .52rem; background: var(--accent,#9360db); margin-right: .35rem; border-radius: 50%; }
.matrix-row .input { min-width: 0; font-size: .87rem; text-align: center; font-variant-numeric: tabular-nums; }
.matrix-row .input.edited:not(.is-danger) { color: #b72462; font-weight: bold; border-color: var(--smile); }
.lv { height: 100%; }
.lv[aria-pressed=true], .lv:hover, .row-tools button { color: #b72462; }
.row-tools { display: flex; }
.row-tools button { font-size: 1.1rem; min-height: 1.9rem; width: 50%; }
.row-tools button:disabled { opacity: .26; }
.paging { justify-content: center; }
@media (max-width: 1023px) {
  .mode-options button { padding: .65rem .4rem; justify-content: center; text-align: center; }
  .mode-options svg { display: none; }
}
@media (max-width: 600px) {
  .mode-options { gap: .32rem; }
  .mode-options b { font-size: .82rem; }
  .mode-options small { font-size: .66rem; }
  .matrix-row { grid-template-columns: 2.75rem minmax(0,.62fr) repeat(3,minmax(0,1fr)) 2.6rem; padding-inline: 0; gap: .23rem; min-width: 295px; font-size: .72rem; }
  .matrix-row .input { padding-inline: .12rem; font-size: .78rem; }
  .matrix-head span:not(:first-child)::before { display: none; }
  .tools { gap: .3rem; }
  .tools .button { padding-inline: .5rem; }
}
</style>
