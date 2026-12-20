<script setup lang="ts">
import { nextTick, onMounted, ref, shallowRef } from 'vue'
import AppLayout from '../components/AppLayout.vue'
import MemberWorkspace from '../members/MemberWorkspace.vue'
import { loadIndex, type MemberIndex } from '../members/search'
import { ensureCards } from '../members/loaders'
import type { Card, Language } from '../members/catalog'
import taxonomy from '../members/taxonomy.json'
import '../members/members.css'
import * as api from '../api/events'
import { cardPreview, previewUrl } from '../api/catalog'
import { ApiError } from '../api/client'
import { previewAssetUrl } from '../api/songs'
import { mountEditor, type EventMemberCard, type EventMemberService } from '../events/editor'
import styles from '../events/editor.css?inline'

const host = ref<HTMLElement>()
const index = shallowRef<MemberIndex>()
const directory = ref<InstanceType<typeof MemberWorkspace>>()
const language = ref<Language>('zh-CN')
const focus = ref<number[] | null>(null)
const team = ref<string>()
const eventRarity = ref<string>()
const slotLabel = ref<string>()
const error = ref('')
const ready = ref(false)
const readOnly = ref(false)
const files = import.meta.glob<string>('../events/imports/*', { eager: true, query: '?url', import: 'default' })
const downloads = Object.fromEntries(Object.entries(files).map(([path, url]) => [path.split('/').pop()!, url]))
let pick: (id: number) => void
let indexPromise: Promise<MemberIndex> | undefined

function ensureMemberIndex(): Promise<MemberIndex> {
  if (index.value) return Promise.resolve(index.value)
  if (!indexPromise) {
    indexPromise = loadIndex().then(loaded => {
      index.value = loaded
      return loaded
    }).catch(err => {
      indexPromise = undefined
      throw err
    })
  }
  return indexPromise
}

function toEventCard(idx: MemberIndex, card: Card): EventMemberCard {
  const zh = idx.texts[0]
  return {
    id: card.id,
    no: card.no,
    who: card.who,
    zhName: zh.name(card),
    zhTitle: zh.title(card),
    rarity: card.rarity,
    color: card.color,
    team: card.team,
    name: card.name,
    title: card.title,
    sub: card.sub,
    kind: card.kind,
    avatar: cardPreview(card, card.id >= 1000001 ? 'main_rendered' : 'avatar_normal', 'thumb') ?? '',
  }
}

const memberService: EventMemberService = {
  peopleCount: Object.keys(taxonomy.people).length,
  async ensureCards(ids: number[]) {
    const clean = [...new Set(ids)].filter(id => Number.isInteger(id) && id > 0)
    if (!clean.length) return []
    const idx = await ensureMemberIndex()
    await ensureCards(idx, clean)
    return clean.map(id => idx.byId.get(id)).filter((c): c is Card => !!c).map(c => toEventCard(idx, c))
  },
  getCard(id: number) {
    const idx = index.value
    const card = idx?.byId.get(id)
    return idx && card ? toEventCard(idx, card) : undefined
  },
  previewUrl,
}

async function showMembers(ids: number[] | null, group?: string, preview?: number, rarity?: string, label?: string) {
  if (!ids) {
    focus.value = null
    team.value = undefined
    eventRarity.value = undefined
    slotLabel.value = undefined
    return
  }
  await ensureMemberIndex()
  focus.value = ids
  team.value = group
  eventRarity.value = rarity
  slotLabel.value = label
  if (preview) nextTick(() => directory.value?.preview(preview))
}

async function load() {
  error.value = ''
  try {
    const snapshot = await api.loadEvents()
    if (!host.value) return
    readOnly.value = !snapshot.write_configured
    // Keep the standalone editor's styles isolated. The slotted member picker uses the app theme.
    const shadow = host.value.shadowRoot ?? host.value.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = styles
    const root = document.createElement('div')
    root.id = 'npps-events'
    shadow.replaceChildren(style, root)
    pick = mountEditor(root, snapshot, memberService, downloads, api, previewAssetUrl, showMembers)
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
          :index="index" :event-focus="focus" :event-team="team" :event-rarity="eventRarity"
          :event-slot-label="slotLabel" @pick="pick" />
      </KeepAlive>
    </section>
  </AppLayout>
</template>
