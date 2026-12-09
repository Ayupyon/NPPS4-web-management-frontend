<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ApiError } from '../api/client'
import { collectNow, getOverview, type Overview } from '../api/monitor'
import DauChart from '../components/DauChart.vue'
import OnlineChart from '../components/OnlineChart.vue'
import OverviewCards from '../components/OverviewCards.vue'
import { useAuthStore } from '../stores/auth'

const auth = useAuthStore()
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
  <nav class="navbar app-nav is-white" role="navigation">
    <div class="navbar-brand">
      <span class="navbar-item brand-title is-size-5">NPPS4 管理后台</span>
    </div>
    <div class="navbar-menu is-active" style="box-shadow: none">
      <div class="navbar-start">
        <a class="navbar-item has-text-weight-bold" style="color: var(--smile)">日活与在线监测</a>
        <span class="navbar-item"><span class="tag is-light">活动编辑器 · 敬请期待</span></span>
      </div>
      <div class="navbar-end is-flex-wrap-wrap" style="gap: .5rem; align-items: center; padding-right: .75rem">
        <span class="health-pill" :class="healthy ? 'ok' : 'bad'">
          <span class="dot"></span>{{ healthy ? '采集正常' : '采集异常' }}
        </span>
        <label class="checkbox is-size-7"><input v-model="autoRefresh" type="checkbox" /> 自动刷新(5s)</label>
        <button class="button is-small is-primary" :class="{ 'is-loading': collecting }" @click="doCollect">立即采样</button>
        <button class="button is-small is-light" @click="auth.logout()">退出登录</button>
      </div>
    </div>
  </nav>

  <main class="section" style="padding-top: 1.5rem">
    <div class="container is-max-widescreen">
      <div v-if="error" class="notification is-danger is-light">{{ error }}</div>
      <div v-if="notice" class="notification is-info is-light py-2"><button class="delete" @click="notice = ''"></button>{{ notice }}</div>
      <OverviewCards :overview="overview" />
      <div class="columns">
        <div class="column is-12-tablet is-6-widescreen"><OnlineChart :auto-refresh="autoRefresh" :refresh-tick="refreshTick" /></div>
        <div class="column is-12-tablet is-6-widescreen"><DauChart :refresh-tick="refreshTick" /></div>
      </div>
    </div>
  </main>
</template>
