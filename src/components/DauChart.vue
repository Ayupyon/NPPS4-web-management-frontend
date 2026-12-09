<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ApiError, downloadCsv } from '../api/client'
import { dauCsvUrl, getDau, type DauQuery, type DauResponse } from '../api/monitor'
import { fmtNum, fmtOffset } from '../utils'
import { COLORS, echarts } from './echarts-setup'

const props = defineProps<{ refreshTick: number }>()

type Mode = '7' | '30' | '90' | 'custom'
const mode = ref<Mode>('30')
const startDay = ref('')
const endDay = ref('')
const data = ref<DauResponse | null>(null)
const error = ref('')
const loading = ref(false)
const showTable = ref(false)
const exporting = ref(false)
let seq = 0
const el = ref<HTMLDivElement | null>(null)
const chart = shallowRef<echarts.ECharts | null>(null)

const MAX_SPAN_DAYS = 366
const rangeError = computed(() => {
  if (mode.value !== 'custom') return ''
  if (!startDay.value || !endDay.value) return '请选择起止日期'
  const s = Date.parse(startDay.value + 'T00:00:00Z')
  const e = Date.parse(endDay.value + 'T00:00:00Z')
  if (Number.isNaN(s) || Number.isNaN(e)) return '日期格式无效'
  if (s > e) return '开始日期不能晚于结束日期'
  if ((e - s) / 86400000 + 1 > MAX_SPAN_DAYS) return `日期跨度不能超过 ${MAX_SPAN_DAYS} 天`
  return ''
})
const query = computed<DauQuery | null>(() => {
  if (mode.value === 'custom') {
    if (rangeError.value) return null
    return { start_day: startDay.value, end_day: endDay.value }
  }
  return { days: Number(mode.value) }
})
const isEmpty = computed(() => !data.value || data.value.days.every((d) => d.dau === null && d.peak_online === null))

async function exportCsv() {
  const q = query.value
  if (!q || exporting.value) return
  exporting.value = true
  try {
    await downloadCsv(dauCsvUrl(q), 'dau.csv')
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
  loading.value = true
  try {
    const r = await getDau(q)
    if (my !== seq) return
    data.value = r
    error.value = ''
    render()
  } catch (e) {
    if (my !== seq) return
    error.value = e instanceof ApiError ? e.message : '加载失败'
  } finally {
    if (my === seq) loading.value = false
  }
}

function render() {
  if (!chart.value || !data.value) return
  const days = data.value.days
  if (isEmpty.value) {
    chart.value.clear()
    return
  }
  chart.value.setOption(
    {
      color: [COLORS.smile, COLORS.cool],
      grid: { left: 48, right: 48, top: 48, bottom: 40 },
      legend: { top: 4, textStyle: { color: COLORS.soft } },
      tooltip: {
        trigger: 'axis',
        formatter: (ps: any) => {
          const arr = Array.isArray(ps) ? ps : [ps]
          if (!arr[0]) return ''
          const d = days[arr[0].dataIndex]
          if (!d) return ''
          return `<b>${d.day}</b>${d.partial ? ' <span style="color:#f5a524">⚠ 数据不完整</span>' : ''}<br/>日活 DAU：<b>${fmtNum(d.dau)}</b><br/>日内峰值在线：<b>${fmtNum(d.peak_online)}</b><br/>采样数：${d.sample_count}（失败 ${d.failed_samples}）`
        },
      },
      xAxis: { type: 'category', data: days.map((d) => d.day.slice(5)), axisLine: { lineStyle: { color: '#e5d8d4' } } },
      yAxis: [
        { type: 'value', name: 'DAU', minInterval: 1, splitLine: { lineStyle: { color: '#f4ebe8' } } },
        { type: 'value', name: '峰值在线', minInterval: 1, splitLine: { show: false } },
      ],
      series: [
        {
          name: '日活 DAU',
          type: 'bar',
          barMaxWidth: 28,
          data: days.map((d) =>
            d.partial
              ? { value: d.dau, itemStyle: { color: '#fff0f6', borderColor: COLORS.smile, borderWidth: 1.5, borderType: 'dashed' } }
              : { value: d.dau, itemStyle: { color: COLORS.smile, borderRadius: [4, 4, 0, 0] } },
          ),
        },
        {
          name: '日内峰值在线',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2.5 },
          data: days.map((d) =>
            d.partial
              ? { value: d.peak_online, itemStyle: { color: '#fff', borderColor: COLORS.warn, borderWidth: 2 }, symbolSize: 9 }
              : d.peak_online,
          ),
        },
      ],
    },
    true,
  )
}

function onResize() {
  chart.value?.resize()
}

onMounted(() => {
  if (el.value) chart.value = echarts.init(el.value)
  window.addEventListener('resize', onResize)
  void load()
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  chart.value?.dispose()
  chart.value = null
})
watch(query, () => void load())
watch(() => props.refreshTick, () => void load())
</script>

<template>
  <div class="panel-card">
    <div class="is-flex is-flex-wrap-wrap is-justify-content-space-between is-align-items-center mb-3" style="gap: .5rem">
      <p class="panel-title mb-0">日活（DAU）趋势</p>
      <div class="buttons has-addons range-tabs mb-0">
        <button v-for="m in (['7', '30', '90', 'custom'] as Mode[])" :key="m" class="button is-small" :class="{ 'is-active': mode === m }" @click="mode = m">
          {{ m === 'custom' ? '自定义' : m + '天' }}
        </button>
      </div>
    </div>
    <div v-if="mode === 'custom'" class="is-flex is-flex-wrap-wrap mb-3" style="gap: .5rem; align-items: center">
      <input v-model="startDay" type="date" class="input is-small" style="width: 10.5rem" />
      <span>~</span>
      <input v-model="endDay" type="date" class="input is-small" style="width: 10.5rem" />
      <span v-if="rangeError" class="help is-danger">{{ rangeError }}</span>
    </div>
    <div v-if="error" class="notification is-danger is-light py-2">{{ error }}</div>
    <div v-if="data && isEmpty && !error" class="notification is-light py-2">所选区间暂无日活数据。</div>
    <div ref="el" class="chart-box"></div>
    <div class="is-flex is-justify-content-space-between is-align-items-center mt-3">
      <span class="help">
        虚线柱 / 黄色空心点 = 当日数据不完整
        <template v-if="data"> · 时区 {{ fmtOffset(data.tz_offset_minutes) }}</template>
        <template v-if="loading"> · 加载中…</template>
      </span>
      <div class="buttons mb-0">
        <button class="button is-small is-light" @click="showTable = !showTable">{{ showTable ? '收起明细' : '查看明细' }}</button>
        <button type="button" class="button is-small is-primary is-light" :class="{ 'is-loading': exporting }" :disabled="!query || exporting" @click="exportCsv">导出 DAU CSV</button>
      </div>
    </div>
    <div v-if="showTable && data" class="small-table mt-3">
      <table class="table is-fullwidth is-narrow is-hoverable">
        <thead><tr><th>日期</th><th>DAU</th><th>峰值在线</th><th>完整性</th></tr></thead>
        <tbody>
          <tr v-for="d in [...data.days].reverse()" :key="d.day" :class="{ 'partial-row': d.partial }">
            <td>{{ d.day }}</td><td>{{ fmtNum(d.dau) }}</td><td>{{ fmtNum(d.peak_online) }}</td>
            <td>{{ d.partial ? '不完整' : '完整' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
