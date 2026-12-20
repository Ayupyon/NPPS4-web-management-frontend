<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { labels, normalize, searchablePickers, specialGroupByTag, specialGroups, words, type Facet, type Filters } from './catalog'
import type { MemberText } from './text'
import type { MemberIndex, Role } from './search'
import MemberAvatar from './MemberAvatar.vue'

const props = defineProps<{ facet: Facet; index: MemberIndex; filters: Filters; l: MemberText; singleRole?: boolean }>()
const emit = defineEmits<{ close: []; apply: [values?: string[]]; choose: [id: string] }>()
const modal = ref<HTMLDialogElement>()
const search = ref('')
const categories = ['全部', ...Object.keys(specialGroups)]
const category = ref('全部')
const grouped = ref(props.facet === 'who')
const draft = ref(new Set(props.filters[props.facet] || []))
const expanded = ref(new Set([
  ...(props.filters.team || []).filter(t => t !== '其他'),
  ...[...draft.value].map(id => props.index.roles.get(id)?.group).filter(Boolean),
]))
const tokens = computed(() => words(search.value))
const options = computed(() => {
  const list = props.singleRole
    ? props.index.options[props.facet].filter(o => !!props.index.data.people[+o.id])
    : props.index.options[props.facet]
  if (!searchablePickers.has(props.facet)) return list
  const direct = props.facet === 'who' && normalize(search.value).match(/^(?:id:?)?(\d+)$/)
  return list.filter(o => {
    if (props.facet === 'tag' && category.value !== '全部' && specialGroupByTag.get(o.id) !== category.value) return false
    return direct ? o.id === direct[1] : tokens.value.every(w => o.search.includes(w))
  })
})
const groups = computed(() => {
  const exact = props.index.groups.find(g => props.index.texts.some(l => normalize(l.t(g.name)) === normalize(search.value)))
  return props.index.groups.filter(g => !exact || g === exact).map(g => ({
    name: g.name,
    members: g.members.filter(m =>
      (!props.singleRole || m.ids.some(id => !!props.index.data.people[+id]))
      && tokens.value.every(w => m.search.includes(w))),
  })).filter(g => g.members.length)
})
const visible = computed(() => grouped.value ? groups.value.flatMap(g => g.members.flatMap(m => m.ids)) : options.value.map(o => o.id))
const chosenCount = computed(() => grouped.value
  ? new Set([...draft.value].map(id => props.index.roles.get(id) ?? id)).size
  : draft.value.size)
const placeholder = computed(() => props.l.t(grouped.value ? '搜索团体、角色名或别名' :
  props.facet === 'who' ? '输入角色 ID 或搜索角色名' : props.facet === 'album' ? '搜索套卡名称、团队或系列 ID' : '搜索选项'))

function set(ids: string[], mode: 'all' | 'none' | 'invert' = 'all') {
  for (const id of ids) {
    if (mode === 'none' || (mode === 'invert' && draft.value.has(id))) draft.value.delete(id)
    else draft.value.add(id)
  }
}
function checked(ids: string[]) {
  if (props.singleRole) return ids.some(id => draft.value.has(id))
  return ids.every(id => draft.value.has(id))
}
function toggle(ids: string[]) {
  if (props.singleRole) return emit('choose', ids[0])
  set(ids, checked(ids) ? 'none' : 'all')
}
function expand(name: string) {
  if (expanded.value.has(name)) expanded.value.delete(name)
  else expanded.value.add(name)
}
function selected(members: Role[]) {
  return members.filter(m => m.ids.some(id => draft.value.has(id))).length
}
function confirm() {
  const unrestricted = props.facet !== 'tag' && draft.value.size === props.index.options[props.facet].length
  emit('apply', unrestricted ? undefined : [...draft.value])
}
watch(grouped, () => { search.value = '' })
onMounted(() => modal.value?.showModal())
</script>

<template>
  <dialog ref="modal" class="member-picker panel-card" aria-labelledby="picker-title" @cancel.prevent="emit('close')"
    @click.self="emit('close')">
    <div class="picker-layout">
      <div class="line">
        <h2 id="picker-title" class="has-text-weight-bold">{{ singleRole ? l.tr('选择角色','部員を選択','Choose character') : l.t(labels[facet]) }}</h2>
        <div v-if="facet === 'who'" class="buttons has-addons range-tabs mb-0">
          <button class="button is-small mb-0" :class="{ 'is-active': grouped }" @click="grouped = true">{{ l.t('按团体') }}</button>
          <button class="button is-small mb-0" :class="{ 'is-active': !grouped }" @click="grouped = false">{{ l.t('按角色 ID') }}</button>
        </div>
        <button class="delete ml-auto" :aria-label="l.t('取消')" @click="emit('close')"></button>
      </div>
      <input v-if="searchablePickers.has(facet)" v-model="search" class="input is-small" type="search"
        :placeholder="placeholder" :aria-label="placeholder" autofocus />
      <nav v-if="facet === 'tag'" class="line categories" :aria-label="l.t('特殊分组')">
        <button v-for="name in categories" :key="name" class="button is-small is-rounded is-light"
          :aria-pressed="category === name" :data-category="name"
          @click="category = name">{{ l.t(name) }}</button>
      </nav>
      <div v-if="!singleRole" class="line">
        <button class="button is-small is-light" @click="set(visible)">{{ l.t('全选') }}</button>
        <button class="button is-small is-light" @click="set(visible, 'none')">{{ l.t('全不选') }}</button>
        <button class="button is-small is-light" @click="set(visible, 'invert')">{{ l.t('反选') }}</button>
        <span class="ml-auto is-size-7">{{ l.picked(chosenCount) }}</span>
      </div>
      <div :key="search + grouped + category" class="choices">
        <div v-if="!visible.length" class="has-text-centered py-5">{{ l.t('没有匹配选项') }}</div>
        <template v-else-if="grouped">
          <section v-for="group in groups" :key="group.name">
            <div class="line group-head">
              <button class="line expand" :aria-expanded="!!search || expanded.has(group.name)" @click="expand(group.name)">
                <span>{{ search || expanded.has(group.name) ? '▾' : '▸' }}</span>{{ l.t(group.name) }}
                <span class="tag is-light"><template v-if="!singleRole">{{ selected(group.members) }} / </template>{{ group.members.length }}</span>
              </button>
              <button v-if="!singleRole" class="button is-small is-ghost" @click="toggle(group.members.flatMap(m => m.ids))">
                {{ l.t(checked(group.members.flatMap(m => m.ids)) ? '取消全选' : '全选') }}
              </button>
            </div>
            <div v-if="search || expanded.has(group.name)" class="people">
              <button v-for="m in group.members" :key="m.ids[0]" class="person line" :data-person="m.ids[0]"
                :aria-pressed="checked(m.ids) ? true : m.ids.some(id => draft.has(id)) ? 'mixed' : false"
                :title="l.t('角色 ID') + ' ' + m.ids.join(', ')" @click="toggle(m.ids)">
                <MemberAvatar :card="m.card" :name="l.name(m.card)" />
                <span>{{ l.name(m.card) }}<small>{{ selected([m]) && !checked(m.ids) ? l.t('部分版本') : l.count(m.count) }}</small></span>
                <span v-if="selected([m])" class="ml-auto">{{ checked(m.ids) ? '✓' : '−' }}</span>
              </button>
            </div>
          </section>
        </template>
        <div v-else-if="singleRole">
          <button v-for="opt in options" :key="opt.id" class="line choice role-choice" :data-opt="opt.id"
            :aria-pressed="draft.has(opt.id)" :class="{ chosen: draft.has(opt.id) }" @click="emit('choose', opt.id)">
            {{ l.option('who', opt.id) }}
            <small class="ml-auto">{{ l.count(opt.count) }}</small>
          </button>
        </div>
        <div v-else :class="{ 'special-choices': facet === 'tag' }">
          <label v-for="opt in options" :key="opt.id" class="line choice" :class="{ chosen: draft.has(opt.id) }">
            <input type="checkbox" :data-opt="opt.id" :checked="draft.has(opt.id)" @change="toggle([opt.id])" />
            {{ l.option(facet, opt.id) }}
            <small class="ml-auto">{{ l.count(opt.count) }}</small>
          </label>
        </div>
      </div>
      <footer class="line">
        <button v-if="!singleRole" class="button is-small is-ghost" @click="emit('apply')">{{ l.t('恢复不限') }}</button>
        <button class="button is-small is-light ml-auto" @click="emit('close')">{{ l.t('取消') }}</button>
        <button v-if="!singleRole" class="button is-small is-primary" @click="confirm">{{ l.t('应用筛选') }}</button>
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.member-picker { width: min(720px, 96vw); padding: 0; }
.picker-layout { display: flex; flex-direction: column; gap: .75rem; height: min(78dvh, 690px); padding: 1rem; }
.choices { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; }
.categories { flex-wrap: wrap; gap: .4rem; }
.categories .button[aria-pressed=true] { background: var(--smile-soft); color: #ad1d59; border-color: var(--brand); font-weight: 600; }
@media (max-width: 480px) {
  .categories { gap: .25rem; }
  .categories .button { padding-inline: .4rem; }
}
@media (min-width: 650px) {
  .special-choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .15rem .5rem; }
}
section { border-bottom: 1px solid var(--border); }
.group-head { padding-block: .35rem; }
.expand { flex: 1; color: var(--ink); font-weight: 700; text-align: left; padding: .35rem; }
.people { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .55rem; padding: .35rem .3rem .75rem; }
.person, .choice { color: var(--ink); font-size: .875rem; border: 1px solid var(--border); padding: .65rem; border-radius: 10px; text-align: left; }
.person { --size: 36px; gap: .8rem; line-height: 1.25; overflow-wrap: anywhere; }
.person :deep(.symbol) { display: none; }
.choice { cursor: pointer; border-color: transparent; }
.role-choice { width: 100%; overflow-wrap: anywhere; }
small { color: var(--ink-soft); display: block; white-space: nowrap; }
.person:hover, .choice:hover { background: var(--cream); }
.person:not([aria-pressed=false]), .chosen { background: var(--smile-soft); border-color: var(--smile); }
footer { border-top: 1px solid var(--border); padding-top: .85rem; }
@media (max-width: 630px) {
  .people { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .picker-layout { padding: .75rem; }
  .person { --size: 30px; font-size: .78rem; gap: .45rem; padding: .55rem .38rem; }
  .line { flex-wrap: wrap; }
  .person.line { flex-wrap: nowrap; }
}
</style>
