<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ApiError, downloadCsv } from '../api/client'
import { getOnline, onlineCsvUrl, type OnlineQuery, type OnlineRange, type OnlineResponse } from '../api/monitor'
import { escapeHtml, fmtNum, fmtTime, fromLocalInput, toLocalInput } from '../utils'
import { COLORS, echarts } from './echarts-setup'

const props = defineProps<{ autoRefresh: boolean; refreshTick: number }>()

const ranges: { key: OnlineRange; label: string }[] = [
  { key: '1h', label: '1小时' },
  { key: '24h', label: '24小时' },
  { key: '7d', label: '7天' },
  { key: '30d', label: '30天' },
  { key: 'all', label: '全部' },
  { key: 'custom', label: '自定义' },
]
const range = ref<OnlineRange>('24h')
const now = Math.floor(Date.now() / 1000)
const startInput = ref(toLocalInput(now - 6 * 3600))
const endInput = ref(toLocalInput(now))
const data = ref<OnlineResponse | null>(null)
const error = ref('')
const el = ref<HTMLDivElement | null>(null)
const chart = shallowRef<echarts.ECharts | null>(null)
let timer: number | null = null
let seq = 0
let resetZoom = true
const exporting = ref(false)

const query = computed<OnlineQuery | null>(() => {
  if (range.value !== 'custom') return { range: range.value }
  const s = fromLocalInput(startInput.value)
  const e = fromLocalInput(endInput.value)
  if (s === undefined || e === undefined || s >= e) return null
  return { range: 'custom', start: s, end: e }
})
const customInvalid = computed(() => range.value === 'custom' && !query.value)
const isEmpty = computed(() => !data.value || data.value.points.every((p) => p.count === null && p.max === null))

async function exportCsv() {
  const q = query.value
  if (!q || exporting.value) return
  exporting.value = true
  try {
    await downloadCsv(onlineCsvUrl(q), 'online.csv')
    error.value = ''
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '导出失败'
  } finally {
    exporting.value = false
  }
}

async function load() {
  const q = query.value
  if (!q) return
  const my = ++seq
  try {
    const r = await getOnline(q)
    if (my !== seq) return
    data.value = r
    error.value = ''
    render()
  } catch (e) {
    if (my !== seq) return
    error.value = e instanceof ApiError ? e.message : '加载失败'
  }
}

function render() {
  if (!chart.value || !data.value) return
  const pts = data.value.points
  const down = data.value.downsampled
  if (isEmpty.value) {
    chart.value.clear()
    resetZoom = true
    return
  }
  const withZoom = resetZoom
  resetZoom = false
  chart.value.setOption(
    {
      grid: { left: 48, right: 24, top: 24, bottom: 56 },
      tooltip: {
        trigger: 'axis',
        formatter: (ps: any) => {
          const arr = Array.isArray(ps) ? ps : [ps]
          if (!arr[0]) return ''
          const p = pts[arr[0].dataIndex]
          if (!p) return ''
          let s = `<b>${fmtTime(p.at)}</b><br/>在线：<b>${fmtNum(p.count)}</b>`
          if (down) s += `<br/>区间最小 / 最大：${fmtNum(p.min)} / ${fmtNum(p.max)}`
          if (p.error) s += `<br/><span style="color:#d6336c">错误：${escapeHtml(p.error)}</span>`
          return s
        },
      },
      xAxis: {
        type: 'time',
        axisLine: { lineStyle: { color: '#e5d8d4' } },
      },
      yAxis: { type: 'value', minInterval: 1, min: 0, splitLine: { lineStyle: { color: '#f4ebe8' } } },
      ...(withZoom ? { dataZoom: [{ type: 'inside' }, { type: 'slider', height: 18, bottom: 8 }] } : {}),
      series: [
        {
          name: '在线人数',
          type: 'line',
          showSymbol: pts.length < 80,
          smooth: false,
          color: COLORS.cool,
          lineStyle: { width: 2 },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(45,156,240,.35)' },
              { offset: 1, color: 'rgba(45,156,240,.03)' },
            ]),
          },
          data: pts.map((p) => [p.at * 1000, down ? (p.max ?? p.count) : p.count]),
        },
        ...(down
          ? [
              {
                name: '区间最小',
                type: 'line',
                showSymbol: false,
                color: COLORS.pure,
                lineStyle: { width: 1, type: 'dashed', opacity: 0.7 },
                data: pts.map((p) => [p.at * 1000, p.min]),
              },
            ]
          : []),
      ],
    },
    { replaceMerge: ['series'] },
  )
}

function stopTimer() {
  if (timer !== null) {
    window.clearInterval(timer)
    timer = null
  }
}
function startTimer() {
  stopTimer()
  if (!props.autoRefresh || document.hidden) return
  timer = window.setInterval(() => void load(), 5000)
}
function onVisibility() {
  if (document.hidden) stopTimer()
  else {
    startTimer()
    if (props.autoRefresh) void load()
  }
}
function onResize() {
  chart.value?.resize()
}

onMounted(() => {
  if (el.value) chart.value = echarts.init(el.value)
  window.addEventListener('resize', onResize)
  document.addEventListener('visibilitychange', onVisibility)
  void load()
  startTimer()
})
onBeforeUnmount(() => {
  stopTimer()
  window.removeEventListener('resize', onResize)
  document.removeEventListener('visibilitychange', onVisibility)
  chart.value?.dispose()
  chart.value = null
})
watch(query, () => {
  resetZoom = true
  void load()
})
watch(() => props.autoRefresh, startTimer)
// manual collect-now ticks refresh once without double-polling
watch(() => props.refreshTick, () => void load())
</script>

<template>
  <div class="panel-card">
    <div class="is-flex is-flex-wrap-wrap is-justify-content-space-between is-align-items-center mb-3" style="gap: .5rem">
      <p class="panel-title mb-0">
        实时在线人数
        <span v-if="data?.period_peak" class="tag is-info is-light ml-2" title="区间内峰值">
          区间峰值 {{ data.period_peak.count }} · {{ fmtTime(data.period_peak.at) }}
        </span>
      </p>
      <div class="buttons has-addons range-tabs mb-0">
        <button v-for="r in ranges" :key="r.key" class="button is-small" :class="{ 'is-active': range === r.key }" @click="range = r.key">{{ r.label }}</button>
      </div>
    </div>
    <div v-if="range === 'custom'" class="is-flex is-flex-wrap-wrap mb-3" style="gap: .5rem; align-items: center">
      <input v-model="startInput" type="datetime-local" class="input is-small" style="width: 13rem" />
      <span>~</span>
      <input v-model="endInput" type="datetime-local" class="input is-small" style="width: 13rem" />
      <span v-if="customInvalid" class="help is-danger">请选择有效的起止时间（开始早于结束）</span>
    </div>
    <div v-if="error" class="notification is-danger is-light py-2">{{ error }}</div>
    <div v-if="data?.partial" class="notification is-warning is-light py-2">
      该区间数据不完整：失败采样 {{ data.failed_samples }} 次，断采间隙 {{ data.gaps }} 处。
    </div>
    <div v-if="data && isEmpty && !error" class="notification is-light py-2">所选区间暂无有效采样数据。</div>
    <div ref="el" class="chart-box"></div>
    <div class="is-flex is-justify-content-space-between is-align-items-center mt-3">
      <span class="help">
        共 {{ data?.total_rows ?? 0 }} 条记录<template v-if="data?.downsampled">，已降采样（取桶内最大值保留峰值，虚线为最小值）</template>
      </span>
      <button type="button" class="button is-small is-primary is-light" :class="{ 'is-loading': exporting }" :disabled="!query || exporting" @click="exportCsv">导出在线 CSV</button>
    </div>
  </div>
</template>
