<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ApiError } from '../api/client'
import { collectNow, getOverview, type Overview } from '../api/monitor'
import AppLayout from '../components/AppLayout.vue'
import DauChart from '../components/DauChart.vue'
import OnlineChart from '../components/OnlineChart.vue'
import OverviewCards from '../components/OverviewCards.vue'

const overview = ref<Overview | null>(null)
const error = ref('')
const autoRefresh = ref(true)
const collecting = ref(false)
const refreshTick = ref(0)
const notice = ref('')
let timer: number | null = null

const healthy = computed(() => !!overview.value?.collector_healthy)

async function loadOverview() {
  try {
    overview.value = await getOverview()
    error.value = ''
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '加载概览失败'
  }
}

async function doCollect() {
  collecting.value = true
  notice.value = ''
  try {
    const r = await collectNow()
    notice.value = r.error ? `采样完成但有错误：${r.error}` : `采样完成：当前在线 ${r.count ?? '—'}`
    await loadOverview()
    refreshTick.value++
  } catch (e) {
    notice.value = e instanceof ApiError ? e.message : '采样失败'
  } finally {
    collecting.value = false
  }
}

function stop() {
  if (timer !== null) {
    window.clearInterval(timer)
    timer = null
  }
}
function start() {
  stop()
  if (!autoRefresh.value || document.hidden) return
  timer = window.setInterval(() => void loadOverview(), 5000)
}
function onVisibility() {
  if (document.hidden) stop()
  else {
    start()
    void loadOverview()
  }
}

onMounted(() => {
  void loadOverview()
  start()
  document.addEventListener('visibilitychange', onVisibility)
})
onBeforeUnmount(() => {
  stop()
  document.removeEventListener('visibilitychange', onVisibility)
})
watch(autoRefresh, start)
</script>

<template>
  <AppLayout>
    <template #actions>
      <span class="health-pill" :class="healthy ? 'ok' : 'bad'">
        <span class="dot"></span>{{ healthy ? '采集正常' : '采集异常' }}
      </span>
      <label class="checkbox is-size-7"><input v-model="autoRefresh" type="checkbox" /> 自动刷新(5s)</label>
      <button class="button is-small is-primary" :class="{ 'is-loading': collecting }" @click="doCollect">立即采样</button>
    </template>

    <div v-if="error" class="notification is-danger is-light">{{ error }}</div>
    <div v-if="notice" class="notification is-info is-light py-2"><button class="delete" @click="notice = ''"></button>{{ notice }}</div>
    <OverviewCards :overview="overview" />
    <div class="columns">
      <div class="column is-12-tablet is-6-widescreen"><OnlineChart :auto-refresh="autoRefresh" :refresh-tick="refreshTick" /></div>
      <div class="column is-12-tablet is-6-widescreen"><DauChart :refresh-tick="refreshTick" /></div>
    </div>
  </AppLayout>
</template>
