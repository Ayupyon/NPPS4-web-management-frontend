<script setup lang="ts">
import { computed } from 'vue'
import type { Overview } from '../api/monitor'
import { fmtTime } from '../utils'

const props = defineProps<{ overview: Overview | null }>()
const o = computed(() => props.overview)
const stale = computed(() => {
  const v = o.value
  if (!v) return false
  return !v.collector_healthy || !!v.latest_error
})
const deltaUp = computed(() => (o.value?.dau_delta ?? 0) > 0)
const deltaDown = computed(() => (o.value?.dau_delta ?? 0) < 0)
</script>

<template>
  <div class="columns is-multiline">
    <div class="column is-3-desktop is-6-tablet">
      <div class="panel-card kpi smile">
        <p class="kpi-label">当前活跃在线（{{ o?.active_window_seconds ?? 60 }}秒去重）</p>
        <p class="kpi-value">{{ o?.current_online ?? '—' }}</p>
        <p class="kpi-sub">最近采样：{{ fmtTime(o?.latest_sample_at) }}</p>
        <p v-if="stale" class="kpi-sub has-text-danger has-text-weight-semibold">
          ⚠ 断采告警：{{ o?.latest_error || '采集器未正常运行' }}
        </p>
      </div>
    </div>
    <div class="column is-3-desktop is-6-tablet">
      <div class="panel-card kpi pure">
        <p class="kpi-label">今日实时日活（DAU）· {{ o?.today_day ?? '' }}</p>
        <p class="kpi-value">{{ o?.today_dau ?? '—' }}</p>
        <p class="kpi-sub">
          较昨日（{{ o?.yesterday_dau ?? '—' }}）
          <template v-if="o?.dau_delta != null">
            <span class="tag is-light ml-1" :class="deltaUp ? 'is-danger' : deltaDown ? 'is-success' : ''">
              {{ deltaUp ? '▲' : deltaDown ? '▼' : '–' }} {{ Math.abs(o.dau_delta) }}
              <template v-if="o.dau_delta_percent != null">（{{ Math.abs(o.dau_delta_percent) }}%）</template>
            </span>
          </template>
          <span v-else class="tag is-light ml-1">暂无对比</span>
        </p>
        <p v-if="o?.today_partial" class="kpi-sub has-text-warning-dark">⚠ 当日数据不完整（存在断采或失败采样）</p>
      </div>
    </div>
    <div class="column is-3-desktop is-6-tablet">
      <div class="panel-card kpi cool">
        <p class="kpi-label">监测以来在线峰值</p>
        <p class="kpi-value">{{ o?.peak_online?.count ?? '—' }}</p>
        <p class="kpi-sub">首次达峰：{{ fmtTime(o?.peak_online?.at) }}</p>
      </div>
    </div>
    <div class="column is-3-desktop is-6-tablet">
      <div class="panel-card kpi brand">
        <p class="kpi-label">监测以来最高日活</p>
        <p class="kpi-value">{{ o?.peak_dau?.dau ?? '—' }}</p>
        <p class="kpi-sub">达峰日期：{{ o?.peak_dau?.day ?? '—' }}</p>
        <p class="kpi-sub">日活统计起始日：{{ o?.dau_first_day ?? '—' }}（此前无数据）</p>
      </div>
    </div>
  </div>
</template>
