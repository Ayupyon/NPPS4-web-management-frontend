<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useRoute } from 'vue-router'
import { ApiError } from '../api/client'
import { readOverrideSnapshot, type OverrideReadSnapshot } from '../api/members'
import { languages, type Card, type Language } from '../members/catalog'
import { draftKey } from '../members/editor'
import { ensureGrowthBase, loadDetail, loadPeerDetails } from '../members/loaders'
import type { MemberIndex } from '../members/search'
import MemberEditor from '../members/MemberEditor.vue'
import CustomMemberEditor from '../members/CustomMemberEditor.vue'

// Native placeholder 3989 is never editable. Its catalog correction stays as built.
const PLACEHOLDER = 3989
const props = defineProps<{ index: MemberIndex }>()
const language = defineModel<Language>('language', { required: true })
const route = useRoute()
const custom = route.name === 'custom-new' || route.name === 'custom-edit'
const customId = route.params.customId ? Number(route.params.customId) : undefined
const unitId = Number(route.params.unitId)
const blocked = !custom && unitId === PLACEHOLDER
const l = computed(() => props.index.texts[languages.indexOf(language.value)])
const phase = ref<'loading' | 'ready' | 'missing' | 'error'>(blocked ? 'ready' : 'loading')
const card = shallowRef<Card>()
const initialSnapshot = shallowRef<OverrideReadSnapshot>()
// Edits are recorded against the baseline, not against an already deployed edit.
async function hydrate() {
  if (blocked) return
  phase.value = 'loading'
  try {
    if (custom) {
      await ensureGrowthBase(props.index, 1, 'UR', 'Smile')
      phase.value = 'ready'
      return
    }
    const [detail, snapshot] = await Promise.all([
      loadDetail(props.index, unitId),
      readOverrideSnapshot(unitId),
    ])
    const baseline = detail.original?.card ?? detail.card
    if (!props.index.data.growth[baseline.pattern]?.length
      || (baseline.sid && !props.index.data.skillLevels[baseline.sid]?.length)) {
      throw new Error('Missing baseline tables')
    }
    await loadPeerDetails(props.index, [unitId, ...snapshot.original_peer_ids], {
      storage: typeof localStorage !== 'undefined' ? localStorage : undefined,
      draftKey,
      extraSids: snapshot.record?.skillTemplate?.sid ? [snapshot.record.skillTemplate.sid] : [],
    })
    initialSnapshot.value = snapshot
    card.value = baseline
    phase.value = 'ready'
  } catch (error) {
    phase.value = error instanceof ApiError && error.status === 404 ? 'missing' : 'error'
  }
}
onMounted(() => { window.scrollTo(0, 0); void hydrate() })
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
    <CustomMemberEditor v-if="custom && phase === 'ready'" :identity="customId" :index="index" :l="l" />
    <p v-else-if="blocked" class="panel-card" role="alert">
      {{ l.tr('原生占位卡 3989 不可编辑。','ネイティブのプレースホルダ 3989 は編集できません。','Native placeholder 3989 cannot be edited.') }}
    </p>
    <progress v-else-if="phase === 'loading'" class="progress is-primary is-small" :aria-label="l.t('正在加载')" />
    <MemberEditor v-else-if="phase === 'ready' && card" :card="card" :data="index.data" :l="l" :index="index"
      :initial-snapshot="initialSnapshot" />
    <p v-else class="panel-card" role="alert">
      {{ l.t(phase === 'missing' ? '此编号没有对应卡片' : '卡片详情未能加载') }}
      <button v-if="phase === 'error'" class="button is-small" @click="hydrate">{{ l.t('重新加载') }}</button>
    </p>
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
