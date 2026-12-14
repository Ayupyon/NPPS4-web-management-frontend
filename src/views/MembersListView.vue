<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import AppLayout from '../components/AppLayout.vue'
import { buildIndex, type MemberIndex } from '../members/search'
import { languages, type Catalog, type Language } from '../members/catalog'
import '../members/members.css'
import catalogUrl from '../members/catalog-59.4.json?url'

const index = shallowRef<MemberIndex>()
const failed = ref(false)
const controller = new AbortController()
const key = 'npps4.members.language'
const language = ref<Language>('zh-CN')
try {
  const saved = localStorage.getItem(key) as Language
  if (languages.includes(saved)) language.value = saved
} catch { /* Private mode may disable storage. */ }
watch(language, lang => {
  try { localStorage.setItem(key, lang) } catch { /* Keep the session preference. */ }
})

async function load() {
  failed.value = false
  try {
    const response = await fetch(catalogUrl, { signal: controller.signal })
    if (!response.ok) throw new Error('Member catalog unavailable')
    const data: Catalog = await response.json()
    if (data.cards.length !== 4003) throw new Error('Incomplete member catalog')
    index.value = buildIndex(data)
  } catch {
    if (!controller.signal.aborted) failed.value = true
  }
}
onMounted(load)
onBeforeUnmount(() => controller.abort())
</script>

<template>
  <AppLayout container-class="is-fluid px-0">
    <router-view v-if="index" v-slot="{ Component, route }">
      <KeepAlive include="MemberWorkspace">
        <component :is="Component" :key="route.path" v-model:language="language" :index="index" />
      </KeepAlive>
    </router-view>
    <section v-else class="panel-card" aria-live="polite">
      <h1 class="panel-title">社员管理</h1>
      <div v-if="failed" class="notification is-danger is-light">
        无法加载社员数据，请检查网络后重试。
        <button class="button is-small" @click="load">重新加载</button>
      </div>
      <progress v-else class="progress is-primary is-small" aria-label="正在加载社员数据" />
    </section>
  </AppLayout>
</template>
