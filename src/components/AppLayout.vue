<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import OverlayBar from './OverlayBar.vue'

withDefaults(defineProps<{ containerClass?: string }>(), { containerClass: 'is-max-widescreen' })

const auth = useAuthStore()
const route = useRoute()
const onMonitor = computed(() => route.path.startsWith('/monitor'))
const onSongs = computed(() => route.path.startsWith('/songs'))
const onItems = computed(() => route.path.startsWith('/items'))
const onMembers = computed(() => route.path.startsWith('/members'))
</script>

<template>
  <nav class="navbar app-nav is-white" :class="{ 'members-nav': onMembers }" role="navigation">
    <div class="navbar-brand">
      <span class="navbar-item brand-title is-size-5">NPPS4 管理后台</span>
    </div>
    <div class="navbar-menu is-active" style="box-shadow: none">
      <div class="navbar-start">
        <router-link
          to="/monitor"
          class="navbar-item"
          :class="{ 'has-text-weight-bold': onMonitor }"
          :style="onMonitor ? 'color: var(--smile)' : ''"
          >在线监控</router-link
        >
        <router-link
          to="/songs"
          class="navbar-item"
          :class="{ 'has-text-weight-bold': onSongs }"
          :style="onSongs ? 'color: var(--smile)' : ''"
          >歌曲管理</router-link
        >
        <router-link
          to="/items"
          class="navbar-item"
          :class="{ 'has-text-weight-bold': onItems }"
          :style="onItems ? 'color: var(--smile)' : ''"
          >道具管理</router-link
        >
        <router-link
          to="/members"
          class="navbar-item"
          :class="{ 'has-text-weight-bold': onMembers }"
          :style="onMembers ? 'color: var(--smile)' : ''"
          >社员管理</router-link
        >
        <router-link to="/events" class="navbar-item" active-class="has-text-weight-bold">活动配置</router-link>
      </div>
      <div class="navbar-end is-flex-wrap-wrap" style="gap: 0.5rem; align-items: center; padding-right: 0.75rem">
        <slot name="actions" />
        <button class="button is-small is-light" @click="auth.logout()">退出登录</button>
      </div>
    </div>
  </nav>

  <main class="section" :class="{ 'members-section': onMembers }" style="padding-top: 1.5rem">
    <div class="container" :class="containerClass">
      <OverlayBar />
      <slot />
    </div>
  </main>
</template>

<style scoped>
.members-section { padding-bottom: 1.5rem; }
@media (max-width: 1023px) {
  .members-nav .navbar-menu { padding-block: 0; }
  .members-nav .navbar-end { position: absolute; right: 0; top: .65rem; }
  .members-nav .navbar-start { display: flex; overflow: auto; }
  .members-nav .navbar-start > a { font-size: .85rem; padding-inline: .65rem; white-space: nowrap; }
  .members-nav .navbar-start > span { display: none; }
  .members-section { padding: .75rem !important; }
}
</style>
