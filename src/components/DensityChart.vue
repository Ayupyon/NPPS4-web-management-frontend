<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import type { DensityBin } from '../api/songs'
import { COLORS, echarts } from './echarts-setup'

const props = defineProps<{ bins: DensityBin[] }>()

const el = shallowRef<HTMLDivElement | null>(null)
let chart: echarts.ECharts | null = null

function render() {
  if (!chart) return
  const bins = props.bins
  chart.setOption(
    {
      grid: { left: 36, right: 12, top: 12, bottom: 24 },
      tooltip: {
        trigger: 'axis',
        formatter: (ps: unknown) => {
          const arr = (Array.isArray(ps) ? ps : [ps]) as { dataIndex: number }[]
          const b = arr[0] ? bins[arr[0].dataIndex] : undefined
          return b ? `${b.second}s 起 · <b>${b.count}</b> 个物量` : ''
        },
      },
      xAxis: {
        type: 'category',
        data: bins.map((b) => b.second),
        axisLabel: { color: COLORS.soft, fontSize: 10, formatter: (v: string) => `${v}s` },
        axisLine: { lineStyle: { color: '#e5d8d4' } },
      },
      yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: '#f4ebe8' } }, axisLabel: { color: COLORS.soft, fontSize: 10 } },
      series: [
        {
          type: 'bar',
          data: bins.map((b) => b.count),
          barCategoryGap: '15%',
          itemStyle: { color: COLORS.smileSoft, borderRadius: [3, 3, 0, 0] },
          emphasis: { itemStyle: { color: COLORS.smile } },
        },
        {
          type: 'line',
          data: bins.map((b) => b.count),
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 2, color: COLORS.smile },
          areaStyle: { color: COLORS.smile, opacity: 0.12 },
          z: 3,
        },
      ],
    },
    true,
  )
}

const onResize = () => chart?.resize()

onMounted(() => {
  if (el.value) chart = echarts.init(el.value)
  render()
  window.addEventListener('resize', onResize)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  chart?.dispose()
  chart = null
})
watch(() => props.bins, render)
</script>

<template>
  <div ref="el" style="width: 100%; height: 150px"></div>
</template>
