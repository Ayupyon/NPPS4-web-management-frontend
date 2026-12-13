<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '../stores/auth'

withDefaults(defineProps<{ containerClass?: string }>(), { containerClass: 'is-max-widescreen' })

const auth = useAuthStore()
const route = useRoute()
const onMonitor = computed(() => route.path.startsWith('/monitor'))
const onSongs = computed(() => route.path.startsWith('/songs'))
const onItems = computed(() => route.path.startsWith('/items'))
</script>

<template>
  <nav class="navbar app-nav is-white" role="navigation">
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
        <span class="navbar-item"><span class="tag is-light">活动编辑器 · 敬请期待</span></span>
      </div>
      <div class="navbar-end is-flex-wrap-wrap" style="gap: 0.5rem; align-items: center; padding-right: 0.75rem">
        <slot name="actions" />
        <button class="button is-small is-light" @click="auth.logout()">退出登录</button>
      </div>
    </div>
  </nav>

  <main class="section" style="padding-top: 1.5rem">
    <div class="container" :class="containerClass">
      <slot />
    </div>
  </main>
</template>
