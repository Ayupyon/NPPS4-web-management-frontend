<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatSubtypeLabel, sanitizePreviewUrl, type ItemSummary } from '../api/items'

export interface ItemCardData extends Omit<ItemSummary, 'item_id'> {
  item_id: number | null
}

const props = withDefaults(
  defineProps<{
    item: ItemCardData
    preview?: boolean
    archiving?: boolean
    disabled?: boolean
  }>(),
  {
    preview: false,
    archiving: false,
    disabled: false,
  },
)

const emit = defineEmits<{
  (e: 'edit'): void
  (e: 'toggle-archive'): void
  (e: 'delete'): void
}>()

const imgFailed = ref(false)
const safeIconUrl = computed(() => sanitizePreviewUrl(props.item.icon_url, { allowBlob: props.preview }))
watch(
  () => safeIconUrl.value,
  () => {
    imgFailed.value = false
  },
)

const displayId = computed(() => (props.item.item_id != null ? `#${props.item.item_id}` : '#自动分配'))
const primaryName = computed(() => props.item.name?.trim() || props.item.name_en?.trim() || `道具 ${displayId.value}`)
const secondaryName = computed(() => (props.item.name?.trim() && props.item.name_en?.trim() ? props.item.name_en.trim() : ''))
const descriptionText = computed(() => props.item.description?.trim() || props.item.description_en?.trim() || '暂无描述')
const subtypeText = computed(() => formatSubtypeLabel(props.item.subtype, props.item.subtype_label))
const accentClass = computed(() => {
  if (props.item.protected) return 'accent-cool'
  if (props.item.kind === 'recovery') return 'accent-pure'
  return 'accent-smile'
})
const fallbackGlyph = computed(() => {
  if (props.item.kind === 'recovery') return 'LP'
  if (props.item.protected) return '★'
  return '✦'
})
</script>

<template>
  <article class="item-card" :class="[accentClass, { 'is-archived': item.archived, 'is-preview': preview }]">
    <div class="item-card-top">
      <div class="item-icon-box">
        <img
          v-if="safeIconUrl && !imgFailed"
          :src="safeIconUrl"
          :alt="primaryName"
          loading="lazy"
          class="item-icon-img"
          @error="imgFailed = true"
        />
        <div v-else class="item-icon-fallback" :title="safeIconUrl ? '图标预览不可用' : '未配置图标'">
          <span>{{ fallbackGlyph }}</span>
        </div>
      </div>

      <div class="item-top-badges">
        <span v-if="item.protected" class="tag is-link is-light is-rounded" title="核心货币受保护，不可归档或删除">核心货币</span>
        <span v-else class="tag is-rounded" :class="item.origin === 'official' ? 'is-info is-light' : 'is-primary is-light'">
          {{ item.origin === 'official' ? '官方' : '自制' }}
        </span>
        <span v-if="item.overridden" class="tag is-warning is-light is-rounded" title="已覆写 59.4 官方基线">已覆写</span>
        <span v-if="item.has_custom_assets" class="tag is-light is-rounded" title="包含自定义 PNG 图标">🎨</span>
        <span v-if="item.archived" class="tag is-dark is-light is-rounded">已归档</span>
      </div>
    </div>

    <div class="item-card-body">
      <div class="item-id-row">
        <code class="item-id">{{ displayId }}</code>
        <span class="tag is-light item-subtype-tag">{{ subtypeText }}</span>
      </div>

      <h3 class="item-name-primary" :title="primaryName">{{ primaryName }}</h3>
      <p v-if="secondaryName" class="item-name-secondary" :title="secondaryName">{{ secondaryName }}</p>
      <p v-else class="item-name-secondary is-placeholder">&nbsp;</p>

      <div class="item-badges-row">
        <span v-if="item.effect_summary" class="tag is-info is-light item-effect-tag">{{ item.effect_summary }}</span>
        <span
          class="tag item-usable-tag"
          :class="item.in_game_usable ? 'is-success is-light' : 'is-warning is-light'"
          :title="item.usage_note || (item.in_game_usable ? '当前游戏服务端已支持该道具' : '仅静态数据，尚未实现游戏内消耗逻辑')"
        >
          {{ item.in_game_usable ? '游戏内可用' : '仅数据·待实现' }}
        </span>
      </div>

      <p class="item-desc line-clamp-2" :title="descriptionText">{{ descriptionText }}</p>
    </div>

    <footer v-if="!preview" class="item-card-footer">
      <button type="button" class="button is-small is-primary is-light" :disabled="disabled" @click="emit('edit')">编辑</button>
      <button
        type="button"
        class="button is-small is-light"
        :class="{ 'is-loading': archiving }"
        :disabled="disabled || item.protected || archiving"
        :title="item.protected ? '核心货币 (ID 2/3/4) 受保护，不可归档' : item.archived ? '取消归档' : '归档道具'"
        @click="emit('toggle-archive')"
      >
        <template v-if="item.protected">🔒 核心受保护</template>
        <template v-else>{{ item.archived ? '取消归档' : '归档' }}</template>
      </button>
      <button
        v-if="item.origin === 'custom' && !item.protected"
        type="button"
        class="button is-small is-danger is-light ml-auto"
        :disabled="disabled"
        @click="emit('delete')"
      >
        删除
      </button>
    </footer>
  </article>
</template>

<style scoped>
.item-card {
  display: flex;
  flex-direction: column;
  background: var(--card-bg);
  border: 1px solid var(--border);
  border-top: 3px solid var(--card-accent, var(--smile));
  border-radius: 14px;
  box-shadow: var(--shadow);
  padding: 0.9rem;
  transition: transform 0.14s ease, box-shadow 0.14s ease, border-color 0.14s ease;
  height: 100%;
}
.item-card:not(.is-preview):hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 10px rgba(255, 102, 153, 0.1), 0 12px 28px rgba(43, 45, 66, 0.08);
}
.item-card.accent-smile {
  --card-accent: var(--smile);
  --card-accent-soft: var(--smile-soft);
}
.item-card.accent-pure {
  --card-accent: var(--pure);
  --card-accent-soft: var(--pure-soft);
}
.item-card.accent-cool {
  --card-accent: var(--cool);
  --card-accent-soft: var(--cool-soft);
}
.item-card.is-archived {
  border-style: dashed;
  border-color: #d0c8c5;
  border-top-style: dashed;
  background: #faf7f5;
  opacity: 0.78;
}
.item-card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.6rem;
  margin-bottom: 0.65rem;
}
.item-icon-box {
  width: 60px;
  height: 60px;
  flex: 0 0 60px;
  border-radius: 12px;
  background: var(--cream);
  border: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.item-icon-img {
  width: 52px;
  height: 52px;
  object-fit: contain;
  display: block;
}
.item-icon-fallback {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--card-accent-soft, var(--smile-soft));
  color: var(--card-accent, var(--smile));
  font-weight: 800;
  font-size: 1.1rem;
  letter-spacing: 0.02em;
}
.item-top-badges {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.25rem;
}
.item-top-badges .tag {
  font-size: 0.7rem;
  height: 1.55em;
  padding: 0 0.55em;
}
.item-card-body {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.item-id-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  margin-bottom: 0.25rem;
}
.item-id {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.76rem;
  color: var(--ink-soft);
  background: #f6f1ee;
  padding: 0.05rem 0.4rem;
  border-radius: 6px;
}
.item-subtype-tag {
  font-size: 0.7rem;
  height: 1.5em;
  padding: 0 0.5em;
  max-width: 60%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.item-name-primary {
  font-weight: 700;
  font-size: 0.96rem;
  color: var(--ink);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin: 0;
}
.item-name-secondary {
  font-size: 0.76rem;
  color: var(--ink-soft);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin: 0.1rem 0 0.45rem;
}
.item-name-secondary.is-placeholder {
  visibility: hidden;
}
.item-badges-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
  margin-bottom: 0.5rem;
}
.item-effect-tag,
.item-usable-tag {
  font-size: 0.72rem;
  font-weight: 600;
  height: 1.6em;
  padding: 0 0.55em;
}
.item-desc {
  font-size: 0.78rem;
  color: var(--ink-soft);
  line-height: 1.45;
  margin: 0;
  min-height: 2.3rem;
}
.item-card-footer {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin-top: 0.75rem;
  padding-top: 0.65rem;
  border-top: 1px solid var(--border);
}
</style>
