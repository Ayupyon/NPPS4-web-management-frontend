<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { languages, type Language } from '../members/catalog'
import type { MemberIndex } from '../members/search'
import MemberEditor from '../members/MemberEditor.vue'
import CustomMemberEditor from '../members/CustomMemberEditor.vue'

const props = defineProps<{ index: MemberIndex }>()
const language = defineModel<Language>('language', { required: true })
const route = useRoute()
const custom = route.name === 'custom-new' || route.name === 'custom-edit'
const customId = route.params.customId ? Number(route.params.customId) : undefined
const card = props.index.byId.get(Number(route.params.unitId))
const l = computed(() => props.index.texts[languages.indexOf(language.value)])
onMounted(() => window.scrollTo(0, 0))
</script>

<template>
  <div class="members editor-page" data-theme="light" :lang="language">
    <header class="line mb-4">
      <router-link class="button is-small is-light" to="/members">← {{ l.t('返回图鉴') }}</router-link>
      <h1 class="title is-5 mb-0">{{ custom ? l.tr('自定义社员','カスタム部員','Custom member') : l.t('卡片数值编辑') }}</h1>
      <span class="tag is-info is-light">{{ l.tr('社员配置','部員設定','Member configuration') }} · 59.4</span>
      <div class="select is-small ml-auto">
        <select id="language" v-model="language" :aria-label="l.t('语言')">
          <option value="zh-CN">简体中文</option><option value="ja">日本語</option><option value="en">English</option>
        </select>
      </div>
    </header>
    <CustomMemberEditor v-if="custom" :identity="customId" :data="index.data" :l="l" />
    <MemberEditor v-else-if="card" :card="card" :data="index.data" :l="l" />
    <p v-else class="panel-card" role="alert">{{ l.t('此编号没有对应卡片') }}</p>
  </div>
</template>

<style scoped>
.editor-page {
  max-width: 1250px; margin: auto;
  /* Keep the fixed white panels readable under a dark OS theme and retain the admin palette. */
  --bulma-strong-color: var(--ink);
  --bulma-primary-h: inherit;
  --bulma-primary-l: inherit;
  --bulma-link-h: inherit;
  --bulma-link-l: inherit;
}
header { flex-wrap: wrap; gap: .7rem; }
@media (max-width: 600px) {
  header h1 { order: 3; width: 100%; }
}
</style>
