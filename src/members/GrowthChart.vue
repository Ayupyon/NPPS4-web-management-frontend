<script setup lang="ts">
import { computed, ref } from 'vue'
import { number } from './catalog'
import { attributes } from './editor'
import type { Rows } from './growth'
import type { MemberText } from './text'

const props = defineProps<{ l: MemberText; original: Rows; rows: Rows; initial: number }>()
const preview = defineModel<number>('preview', { required: true })
const col = ref(props.initial >= 0 ? props.initial : 1)
const cap = props.rows.length
const x = (lv: number) => (lv - 1) * 600 / (cap - 1)
const chart = computed(() => {
  const all = [...props.original, ...props.rows].map(row => row[col.value])
  const min = Math.min(...all), max = Math.max(...all)
  const y = (row: number[]) => min === max ? 52 : 98 - (row[col.value] - min) * 92 / (max - min)
  const points = (rows: Rows) => rows.map((row, i) => x(i + 1) + ',' + y(row)).join(' ')
  return { min, max, y, before: points(props.original), after: points(props.rows) }
})
function selectLevel(event: MouseEvent) {
  const rect = (event.currentTarget as SVGElement).getBoundingClientRect()
  const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
  preview.value = Math.round(ratio * (cap - 1)) + 1
}
</script>

<template>
  <div class="chart" :class="attributes[col]">
    <div class="line controls">
      <div class="buttons has-addons range-tabs mb-0" role="group" :aria-label="l.t('成长曲线')">
        <button v-for="(attr, i) in attributes" :key="attr" class="button is-small mb-0"
          :aria-pressed="col === i" :class="{ 'is-active': col === i }" @click="col = i">{{ attr }}</button>
      </div>
      <span class="ml-auto">Lv.{{ preview }}</span>
      <span class="baseline">{{ l.t('原始值') }} {{ number(original[preview - 1][col]) }}</span>
      <b>{{ l.t('编辑值') }} {{ number(rows[preview - 1][col]) }}</b>
    </div>
    <div class="plot">
      <svg viewBox="0 0 600 104" preserveAspectRatio="none" aria-hidden="true" @click="selectLevel">
        <path d="M0 6H600 M0 52H600 M0 98H600" stroke="var(--border)" />
        <polyline :points="chart.before" stroke="#938995" stroke-dasharray="5 4" />
        <polyline :points="chart.after" stroke="currentColor" />
        <path :d="'M' + x(preview) + ' 0v104'" stroke="currentColor" stroke-dasharray="3 3" />
      </svg>
      <i :style="{ left: x(preview) / 6 + '%', top: chart.y(rows[preview - 1]) / 104 * 100 + '%' }"></i>
      <span class="y-max">{{ number(chart.max) }}</span>
      <span v-if="chart.min !== chart.max" class="y-min">{{ number(chart.min) }}</span>
    </div>
    <div class="line slider">
      <span>Lv.1</span>
      <input id="growthLevel" v-model.number="preview" type="range" min="1" :max="cap"
        :style="{ '--fill': x(preview) / 6 + '%' }" :aria-label="l.t('预览等级')" />
      <span>Lv.{{ cap }}</span>
    </div>
  </div>
</template>

<style scoped>
.chart { --line-color: var(--accent, #9360db); font-size: .78rem; margin-bottom: .95rem; }
.controls { flex-wrap: wrap; gap: .6rem; }
.controls .button { padding-inline: .65rem; }
.controls b, .baseline { white-space: nowrap; }
.controls b::before, .baseline::before { content: ''; display: inline-block; vertical-align: middle; width: 1.15rem; margin-right: .3rem; border-bottom: 2px solid var(--line-color); }
.baseline::before { border-bottom: 2px dashed #938995; }
.plot { margin: .9rem .55rem .4rem 3.6rem; height: 108px; position: relative; color: var(--line-color); }
svg { display: block; width: 100%; height: 100%; cursor: crosshair; }
polyline { fill: none; stroke-width: 2; vector-effect: non-scaling-stroke; }
.plot i { position: absolute; width: 10px; height: 10px; background: currentColor; border-radius: 50%; border: 2px solid white; transform: translate(-50%, -50%); pointer-events: none; }
.plot span { position: absolute; right: calc(100% + .6rem); font-variant-numeric: tabular-nums; }
.y-max { top: -.25rem; }
.y-min { bottom: -.25rem; }
.slider, .baseline, .plot span { color: var(--ink-soft); font-size: .73rem; }
.slider input {
  appearance: none; flex: 1; min-width: 0; height: 1.4rem; cursor: pointer;
  background: linear-gradient(to right, var(--line-color) var(--fill), var(--level-bg) var(--fill)) center / 100% 6px no-repeat;
}
.slider input::-webkit-slider-thumb { appearance: none; width: 15px; height: 15px; border-radius: 50%; background: var(--line-color); border: 2px solid white; box-shadow: 0 0 0 1px var(--line-color); }
.slider input::-moz-range-thumb { width: 12px; height: 12px; border-radius: 50%; background: var(--line-color); border: 2px solid white; box-shadow: 0 0 0 1px var(--line-color); }
@media (max-width: 600px) {
  .controls { gap: .45rem; }
  .controls .buttons { flex-basis: 100%; }
  .controls .ml-auto { margin-left: 0 !important; margin-right: auto; }
  .controls .button { padding-inline: .45rem; }
  .plot { height: 88px; }
}
</style>
