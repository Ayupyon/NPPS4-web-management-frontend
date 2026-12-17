<script setup lang="ts">
import { nextTick, onMounted, ref, shallowRef } from 'vue'
import AppLayout from '../components/AppLayout.vue'
import MemberWorkspace from '../members/MemberWorkspace.vue'
import { buildIndex, type MemberIndex } from '../members/search'
import type { Catalog, Language } from '../members/catalog'
import '../members/members.css'
import catalogUrl from '../members/catalog-59.4.json?url'
import * as api from '../api/events'
import { ApiError } from '../api/client'
import { previewAssetUrl } from '../api/songs'
import { mountEditor } from '../events/editor'
import styles from '../events/editor.css?inline'

const host = ref<HTMLElement>()
const index = shallowRef<MemberIndex>()
const directory = ref<InstanceType<typeof MemberWorkspace>>()
const language = ref<Language>('zh-CN')
const focus = ref<number[] | null>(null)
const team = ref<string>()
const error = ref('')
const ready = ref(false)
const readOnly = ref(false)
const files = import.meta.glob<string>('../events/imports/*', { eager: true, query: '?url', import: 'default' })
const downloads = Object.fromEntries(Object.entries(files).map(([path, url]) => [path.split('/').pop()!, url]))
let pick: (id: number) => void

function showMembers(ids: number[] | null, group?: string, preview?: number) {
  focus.value = ids
  team.value = group
  if (preview) nextTick(() => directory.value?.preview(preview))
}

async function load() {
  error.value = ''
  try {
    const [snapshot, items, response] = await Promise.all([api.loadEvents(), api.loadItems(), fetch(catalogUrl)])
    if (!response.ok) throw Error('无法读取社员图鉴')
    const catalog: Catalog = await response.json()
    if (!host.value) return
    readOnly.value = !snapshot.write_configured
    index.value = buildIndex(catalog)
    // Keep the standalone editor's styles isolated. The slotted member picker uses the app theme.
    const shadow = host.value.shadowRoot ?? host.value.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = styles
    const root = document.createElement('div')
    root.id = 'npps-events'
    shadow.replaceChildren(style, root)
    pick = mountEditor(root, snapshot, catalog, items, downloads, api, previewAssetUrl, showMembers)
    ready.value = true
  } catch (e) {
    if (e instanceof ApiError && e.status === 404 && e.detail === 'Not Found') {
      error.value = '当前管理 API 没有活动接口，请检查服务端版本和 /api 代理。'
    } else if (e instanceof ApiError && e.status === 503 && e.detail.includes('events/')) {
      error.value = '服务端无法读取活动配置或奖励表，请核对静态资源仓库的分支、文件和读取权限。' + e.detail
    } else {
      error.value = e instanceof Error ? e.message : '无法加载活动配置'
    }
  }
}
onMounted(load)
</script>

<template>
  <AppLayout container-class="is-fluid px-0">
    <div v-if="error" class="notification is-danger is-light" role="alert">
      {{ error }} <button class="button is-small" @click="load">重新加载</button>
    </div>
    <progress v-else-if="!ready" class="progress is-primary" aria-label="加载活动配置" />
    <div v-else-if="readOnly" class="notification is-warning is-light" role="status">
      服务端尚未配置静态仓库写入凭据。可以查看活动或保存本机草稿。
    </div>
    <section ref="host" aria-label="活动配置">
      <KeepAlive>
        <MemberWorkspace v-if="index && focus" ref="directory" v-model:language="language"
          :index="index" :event-focus="focus" :event-team="team" @pick="pick" />
      </KeepAlive>
    </section>
  </AppLayout>
</template>
