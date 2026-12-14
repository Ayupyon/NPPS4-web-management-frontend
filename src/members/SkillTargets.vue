<script setup lang="ts">
import { kinds, type Card } from './catalog'
import type { MemberText } from './text'
import MemberAvatar from './MemberAvatar.vue'

defineProps<{ cards: Card[]; l: MemberText; overwrites?: Set<number> }>()
</script>

<template>
  <div class="recipients" role="list" :aria-label="l.t('修改范围')" tabindex="0">
    <div v-for="(c, i) in cards" :key="c.id" class="recipient" :class="{ current: !i }"
      :data-unit="c.id" role="listitem" :title="[l.name(c), l.title(c), l.t(kinds[c.kind]), 'ID ' + c.id].filter(Boolean).join(' · ')">
      <div class="line">
        <span class="rarity" :class="c.rarity">{{ c.rarity }}</span>
        <span class="ml-auto">No.{{ c.no }}</span>
      </div>
      <MemberAvatar :card="c" :name="l.name(c)" />
      <strong class="cut">{{ l.name(c) }}</strong>
      <span v-if="!i" class="selected">{{ l.t('当前') }}</span>
      <span v-else-if="overwrites?.has(c.id)" class="has-text-danger">{{ l.t('将覆盖已有修改') }}</span>
      <span v-else>{{ l.t(kinds[c.kind]) }}</span>
    </div>
  </div>
</template>

<style scoped>
.recipients { display: grid; grid-template-columns: repeat(auto-fill, minmax(94px, 1fr)); gap: .48rem; max-height: 17.5rem; overflow-y: auto; padding: .2rem .25rem .2rem 0; }
.recipient { --size: 49px; min-width: 0; padding: .4rem .42rem; border: 1px solid var(--border); border-radius: 10px; background: white; text-align: center; font-size: .69rem; line-height: 1.35; color: var(--ink-soft); }
.recipient .line { gap: .1rem; }
.recipient .portrait { margin: .55rem 0; }
.recipient :deep(.symbol) { font-size: .69rem; width: 1.09rem; height: 1.09rem; border-width: 1px; }
.recipient strong { color: var(--ink); margin-bottom: .13rem; font-size: .78rem; }
.recipient.current { border-color: var(--smile); background: #fff7fb; }
.selected { color: #b72462; font-weight: 600; }
@media (max-width: 600px) {
  .recipients { grid-template-columns: repeat(auto-fill, minmax(81px, 1fr)); gap: .32rem; }
  .recipient { padding-inline: .28rem; }
}
</style>
