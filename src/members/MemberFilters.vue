<script setup lang="ts">
import { computed, ref } from 'vue'
import { common, defaultKinds, labels, type Facet, type Filters } from './catalog'
import type { MemberIndex } from './search'
import type { MemberText } from './text'

const props = defineProps<{ index: MemberIndex; filters: Filters; l: MemberText; total: number }>()
const emit = defineEmits<{ set: [key: Facet, ids?: string[]]; pick: [key: Facet]; reset: []; close: []; apply: [] }>()
const sidebar = ref<HTMLElement>()
const basic: Facet[] = ['rarity', 'color', 'team', 'year']
const identity: Facet[] = ['who','sub','tag','album']
const ability: Facet[] = ['trigger','effect','lead','bonus']
const advanced: Facet[] = ['subSource','sid','lid','rate','threshold']
const shortcuts = ['基础','角色','种类','技能']
const types = computed(() => props.index.options.kind.map(o => o.id))
const activeTypes = computed(() => props.filters.kind ?? types.value)

function toggle(key: Facet, id: string) {
  const ids = new Set(key === 'kind' ? activeTypes.value : props.filters[key])
  if (ids.has(id)) ids.delete(id)
  else ids.add(id)
  const clear = ids.size === props.index.options[key].length || (!ids.size && key !== 'kind')
  emit('set', key, clear ? undefined : [...ids])
}
function summary(key: Facet) {
  const ids = props.filters[key]
  if (!ids) return props.l.t(key === 'who' ? '按团体选择' : '不限')
  if (key === 'who') {
    const roles = new Set(ids.map(id => props.index.roles.get(id) ?? id))
    if (roles.size === 1) {
      const [only] = roles
      return typeof only === 'string' ? props.l.option('who', only) : props.l.name(only.card)
    }
    return props.l.picked(roles.size)
  }
  return ids.length === 1 ? props.l.option(key, ids[0]) : props.l.picked(ids.length)
}
function jump(i: number) {
  const box = sidebar.value!
  const section = box.querySelectorAll('section')[i]
  box.scrollTop += section.getBoundingClientRect().top - box.getBoundingClientRect().top
}
function reset() {
  sidebar.value!.scrollTop = 0
  emit('reset')
}
</script>

<template>
  <header class="line mb-2">
    <h2 class="panel-title mb-0">{{ l.t('筛选条件') }}</h2>
    <button class="button is-small is-ghost ml-auto" @click="reset">{{ l.t('重置') }}</button>
    <button class="delete filter-mobile" :aria-label="l.t('关闭筛选')" @click="emit('close')"></button>
  </header>
  <nav class="buttons has-addons mb-2" :aria-label="l.t('快速定位筛选条件')">
    <button v-for="(key, i) in shortcuts" :key="key" class="button is-small is-light mb-0" @click="jump(i)">{{ l.t(key) }}</button>
  </nav>
  <div ref="sidebar" class="filter-scroll">
    <section>
      <div v-for="key in basic" :key="key" class="facet">
        <div class="line mb-2">
          <h3>{{ l.t(labels[key]) }}</h3>
          <button class="link ml-auto" @click="emit('set', key)">{{ l.t('不限') }}</button>
        </div>
        <div class="chips" :class="key">
          <button v-for="opt in index.options[key]" :key="opt.id" class="button is-small"
            :class="key === 'color' ? opt.id : ''" :aria-pressed="filters[key]?.includes(opt.id) ?? false"
            :data-toggle="key" :data-v="opt.id" @click="toggle(key, opt.id)">
            <span v-if="key === 'color'" class="dot"></span>{{ l.option(key, opt.id) }}
          </button>
        </div>
      </div>
    </section>
    <section class="stack">
      <button v-for="key in identity" :key="key" class="button is-small picker" :class="{ chosen: filters[key] }"
        :data-pick="key" @click="emit('pick', key)">
        {{ l.t(labels[key]) }}<span class="cut ml-auto">{{ summary(key) }}</span> ›
      </button>
    </section>
    <section>
      <div class="line mb-2">
        <h3>{{ l.t(labels.kind) }}</h3>
        <button class="link ml-auto" :class="{ muted: !defaultKinds(filters.kind) }" @click="emit('set','kind',[...common])">{{ l.t('常用') }}</button>
        <button class="link" @click="emit('set', 'kind', types.filter(id => !activeTypes.includes(id)))">{{ l.t('反选') }}</button>
      </div>
      <div v-for="opt in index.options.kind" :key="opt.id" class="line kind-row" :class="{ special: !common.includes(opt.id) }">
        <label class="line">
          <input type="checkbox" data-toggle="kind" :data-v="opt.id" :checked="activeTypes.includes(opt.id)" @change="toggle('kind', opt.id)" />
          {{ l.option('kind', opt.id) }}<small class="ml-auto muted">{{ opt.count.toLocaleString('en-US') }}</small>
        </label>
        <button class="link" :data-only="opt.id" @click="emit('set','kind',[opt.id])">{{ l.t('仅选') }}</button>
      </div>
    </section>
    <section class="stack">
      <h3>{{ l.t('技能筛选') }}</h3>
      <button v-for="key in ability" :key="key" class="button is-small picker" :class="{ chosen: filters[key] }"
        :data-pick="key" @click="emit('pick', key)">
        {{ l.t(labels[key]) }}<span class="cut ml-auto">{{ summary(key) }}</span> ›
      </button>
      <details>
        <summary>{{ l.t('更多条件') }}</summary>
        <button v-for="key in advanced" :key="key" class="button is-small picker mt-2" :class="{ chosen: filters[key] }"
          :data-pick="key" @click="emit('pick', key)">
          {{ l.t(labels[key]) }}<span class="cut ml-auto">{{ summary(key) }}</span> ›
        </button>
      </details>
    </section>
  </div>
  <button class="filter-mobile button is-primary is-small mt-3" @click="emit('apply')">{{ l.t('查看结果') }} · {{ l.count(total) }}</button>
</template>

<style scoped>
nav .button { flex: 1; padding-inline: .4rem; }
.filter-scroll { overflow: auto; scrollbar-width: thin; overscroll-behavior: contain; margin-inline: -.3rem; padding-inline: .3rem; }
section { padding-block: .8rem; }
section + section { border-top: 1px solid var(--border); }
h3 { font-size: .85rem; font-weight: 700; }
.facet + .facet { margin-top: 1rem; }
.chips { display: flex; flex-wrap: wrap; gap: .32rem; }
.chips .button { flex: 1 0 auto; padding-inline: .4rem; min-width: 0; }
.color .button, .year .button { flex-basis: 45%; }
.team .button { flex-basis: 28%; }
.dot { height: .55rem; width: .55rem; border-radius: 50%; background: var(--accent); margin-right: .35rem; }
.stack { display: grid; gap: .48rem; grid-template-columns: minmax(0, 1fr); }
.picker { box-sizing: border-box; width: 100%; justify-content: space-between; font-size: .8rem; gap: .4rem; min-height: 2.15rem; height: auto; white-space: normal; text-align: left; }
.picker span, summary { font-size: .75rem; color: var(--ink-soft); }
.picker.chosen, .chips .button[aria-pressed=true] { background: var(--tint, var(--smile-soft)); border-color: var(--accent,var(--smile)); font-weight: 600; }
.picker.chosen span { color: var(--ink); }
.kind-row { padding: .3rem 0; font-size: .8rem; }
.kind-row:not(.special) + .special { border-top: 1px dashed var(--border); padding-top: .65rem; margin-top: .35rem; }
.kind-row label { flex: 1; cursor: pointer; }
.kind-row small { font-size: .73rem; }
.link { font-size: .75rem; color: #bf316d; }
summary { cursor: pointer; padding: .25rem 0; }
</style>
