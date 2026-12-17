<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, ref, shallowRef, watch } from 'vue'
import { loadOverrides, type OverrideSnapshot } from '../api/members'
import {
  colors, common, defaultFilters, defaultKinds, directKey, effects, kinds, labels, languages, matches,
  pageNumbers, sortCards, words, type Card, type Facet, type Filters, type Language,
} from './catalog'
import type { MemberIndex } from './search'
import MemberAvatar from './MemberAvatar.vue'
import MemberFilters from './MemberFilters.vue'
import MemberDetail from './MemberDetail.vue'
import MemberPicker from './MemberPicker.vue'

const props = defineProps<{ index: MemberIndex; eventFocus?: number[]; eventTeam?: string }>()
const emit = defineEmits<{ pick: [id: number] }>()
const overrides = shallowRef<OverrideSnapshot>()
const unavailable = ref(false)
let requestId = 0
async function refreshOverrides() {
  if (location.protocol === 'file:') return
  const id = ++requestId
  unavailable.value = false
  overrides.value = undefined
  try {
    const latest = await loadOverrides()
    if (id === requestId) overrides.value = latest
  } catch {
    if (id === requestId) unavailable.value = true
  }
}
const language = defineModel<Language>('language', { required: true })
const l = computed(() => props.index.texts[languages.indexOf(language.value)])
const t = (text: string) => l.value.t(text)
const query = ref('')
const filters = ref<Filters>(defaultFilters())
const picker = ref<Facet>()
const page = ref(1)
const size = ref(24)
const order = ref(0)
const dir = ref(-1)
const table = ref(false)
const current = ref<number>()
const rank = ref(0)
const drawer = ref<'filters' | 'detail'>()
const results = ref<HTMLElement>()
const help = ref<HTMLDialogElement>()
const input = ref<HTMLInputElement>()
const direct = computed(() => directKey(query.value))
const checks = computed(() => Object.entries(filters.value) as [Facet, string[]][])
const sortOptions = computed(() => [
  ...['相册编号','稀有度','属性','角色'].map(t),
  ...['Lv.1','未觉醒满级','觉醒满级'].flatMap(s => colors.slice(0,3).map(c => t(s) + ' · ' + c)),
])
const found = computed(() => {
  if (direct.value) {
    const { internal, value } = direct.value
    const card = (internal ? props.index.byId : props.index.byNo).get(value)
    return card ? [card] : []
  }
  const terms = words(query.value)
  const criteria = checks.value
  return props.index.entries.filter(entry => matches(entry, criteria, terms)).map(v => v.card).sort(sortCards(order.value, dir.value))
})
const alternate = computed(() => {
  if (direct.value || found.value.length || !filters.value.kind) return false
  const terms = words(query.value)
  const criteria = checks.value.filter(([key]) => key !== 'kind')
  return props.index.entries.some(entry => matches(entry, criteria, terms))
})
const end = computed(() => Math.ceil(found.value.length / size.value))
const rows = computed(() => found.value.slice((page.value - 1) * size.value, page.value * size.value))
const selected = computed(() => rows.value.find(c => c.id === current.value) || rows.value[0])
const position = computed(() => found.value.indexOf(selected.value))
const pages = computed(() => pageNumbers(page.value, end.value))
const pills = computed(() => {
  const list: { key: Facet; title: string; ids?: string[] }[] = []
  for (const [key, ids] of checks.value) {
    if (key === 'kind' && defaultKinds(ids)) continue
    if (key === 'who' && ids.length) {
      const people = [...new Set(ids.map(id => props.index.roles.get(id)!))]
      if (people.length > 3) list.push({ key, title: t(labels[key]) + ' · ' + l.value.picked(people.length) })
      else for (const m of people) {
        const partial = !m.ids.every(id => ids.includes(id))
        list.push({ key, title: [l.value.name(m.card), t(m.group), partial ? t('部分版本') : ''].filter(Boolean).join(' · '), ids: m.ids })
      }
    } else if (!ids.length || ids.length > 3) list.push({ key, title: t(labels[key]) + ' · ' + l.value.picked(ids.length) })
    else for (const id of ids) list.push({ key, title: t(labels[key]) + ' · ' + l.value.option(key, id), ids: [id] })
  }
  return list
})

let before: { page: number; id?: number; rank: number; top: number } | undefined
watch(query, q => {
  // Preserve the original page while typing or backspacing a prefix such as "ID:".
  const prefix = q.normalize('NFKC').trim().toLowerCase().replace(/\s*:$/, '')
  const lookup = directKey(q) || (prefix && ['id', 'unit_id', 'no.', '#'].some(key => key.startsWith(prefix)))
  if (lookup && !before) {
    before = { page: page.value, id: current.value, rank: rank.value, top: results.value?.scrollTop || 0 }
  }
  if (!q.trim() && before) {
    const saved = before
    page.value = Math.min(saved.page, end.value || 1)
    current.value = saved.id
    nextTick(() => {
      if (saved.id === selected.value?.id) rank.value = saved.rank
      if (results.value) results.value.scrollTop = saved.top
    })
  } else go(1)
  if (!lookup) before = undefined
}, { flush: 'sync' })
watch([order, dir], () => go(1))
watch(selected, card => {
  current.value = card?.id
  rank.value = card?.rank === 2 ? 1 : 0
}, { immediate: true })

function go(n: number) {
  page.value = Math.min(Math.max(1, n), end.value || 1)
  if (results.value) results.value.scrollTop = 0
}
function jump(event: Event) {
  const el = event.target as HTMLInputElement
  const n = Number(el.value)
  if (Number.isInteger(n) && n > 0 && n <= end.value) go(n)
  el.value = String(page.value)
}
function reveal() {
  nextTick(() => results.value?.querySelector('[data-id="' + current.value + '"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
}
function resize(event: Event) {
  const pos = position.value
  size.value = Number((event.target as HTMLSelectElement).value)
  go(Math.floor(pos / size.value) + 1)
  reveal()
}
function select(c: Card) {
  current.value = c.id
  if (matchMedia('(max-width: 1150px)').matches) drawer.value = 'detail'
}
function move(step: number) {
  const pos = position.value + step
  const card = found.value[pos]
  if (!card) return
  page.value = Math.floor(pos / size.value) + 1
  current.value = card.id
  reveal()
}
function search() {
  if (found.value.length === 1) select(found.value[0])
  else go(1)
}
function setFilter(key: Facet, ids?: string[]) {
  picker.value = undefined
  if (direct.value) { before = undefined; query.value = '' }
  if (ids === undefined) delete filters.value[key]
  else filters.value[key] = ids
  go(1)
}
function remove(key: Facet, ids?: string[]) {
  const remaining = ids && filters.value[key]?.filter(v => !ids.includes(v))
  setFilter(key, remaining?.length ? remaining : key === 'kind' ? [...common] : undefined)
}
function applyPicker(values?: string[]) {
  if (picker.value) setFilter(picker.value, values)
}
function reset() {
  before = undefined
  query.value = ''
  filters.value = defaultFilters()
  order.value = 0
  dir.value = -1
  go(1)
}
function album(id: number) {
  before = undefined
  query.value = ''
  filters.value = { album: [String(id)] }
  drawer.value = undefined
  go(1)
}
function closeFilters() {
  drawer.value = undefined
  if (found.value.length === 1) select(found.value[0])
}
const tableStats = (c: Card) => c.stats[order.value < 4 ? 2 : Math.floor((order.value - 4) / 3)] || c.stats[0]
function keydown(e: KeyboardEvent) {
  if (e.defaultPrevented || document.querySelector('dialog[open]') || e.isComposing) return
  if (e.key === 'Escape') { drawer.value = undefined; return }
  if ((e.target as HTMLElement)?.matches('input,select,textarea') || e.ctrlKey || e.altKey || e.metaKey) return
  if (e.key === '/') {
    e.preventDefault()
    drawer.value = undefined
    nextTick(() => input.value?.focus())
  } else if (drawer.value !== 'filters' && ['ArrowLeft','ArrowRight'].includes(e.key)) {
    e.preventDefault()
    move(e.key === 'ArrowLeft' ? -1 : 1)
  }
}
const widths = ['(max-width: 1150px)', '(max-width: 800px)'].map(q => matchMedia(q))
function closeDrawer() { drawer.value = undefined }
onActivated(() => {
  void refreshOverrides()
  if (drawer.value && !widths[0].matches) closeDrawer()
  document.addEventListener('keydown', keydown)
  widths.forEach(w => w.addEventListener('change', closeDrawer))
})
onDeactivated(() => {
  requestId++
  document.removeEventListener('keydown', keydown)
  widths.forEach(w => w.removeEventListener('change', closeDrawer))
})
watch(() => props.eventTeam, team => {
  if (team) {
    reset()
    filters.value = { ...defaultFilters(), team: [team] }
  }
}, { immediate: true })
defineExpose({ preview: (id: number) => { query.value = 'ID:' + id; nextTick(search) } })
</script>

<template>
  <div class="members" :lang="language">
    <form class="panel-card toolbar line" role="search" :inert="!!drawer" @submit.prevent="search">
      <div class="line"><h1 class="panel-title mb-0">{{ t('社员管理') }}</h1><span class="tag is-light">59.4</span></div>
      <div class="field has-addons search-field mb-0">
        <div class="control is-expanded">
          <input id="query" ref="input" v-model="query" type="search" class="input" autocomplete="off" :aria-label="t('检索社员')"
            :placeholder="t('搜索相册编号、角色、称号、套卡或 ID:132')" />
        </div>
        <div class="control"><button class="button is-primary">{{ t('检索') }}</button></div>
      </div>
      <div class="line ml-auto">
        <router-link v-if="!eventFocus" to="/members/custom/new" class="button is-small is-primary">＋ {{ l.tr('自定义社员','カスタム部員','Custom member') }}</router-link>
        <div class="select is-small">
          <select id="language" v-model="language" :aria-label="t('语言')">
            <option value="zh-CN">简体中文</option><option value="ja">日本語</option><option value="en">English</option>
          </select>
        </div>
        <button type="button" class="button is-small is-light is-rounded" :aria-label="t('使用说明')" @click="help?.showModal()">?</button>
      </div>
    </form>
    <div class="member-grid">
      <div v-if="drawer" class="shade" @click="closeDrawer"></div>
      <aside class="panel-card member-filters" :class="{ open: drawer === 'filters' }" :aria-label="t('筛选条件')" :inert="drawer === 'detail'">
        <MemberFilters :index="index" :filters="filters" :l="l" :total="found.length"
          @set="setFilter" @pick="picker = $event" @reset="reset" @close="closeDrawer" @apply="closeFilters" />
      </aside>
      <section class="catalog panel-card" :inert="!!drawer">
        <div class="line result-bar">
          <button class="button is-small filter-mobile" @click="drawer = 'filters'">{{ t('筛选') }}</button>
          <h2 class="panel-title mb-0">{{ t('社员图鉴') }}</h2>
          <output id="count" class="tag is-primary is-light" aria-live="polite">{{ l.count(found.length) }}</output>
          <div class="line result-tools ml-auto">
            <div class="select is-small">
              <select v-model="order" :aria-label="t('排序依据')">
                <option v-for="(name,i) in sortOptions" :key="i" :value="i">{{ name }}</option>
              </select>
            </div>
            <button class="button is-small" :aria-label="t(dir === 1 ? '升序' : '降序')" @click="dir *= -1">{{ dir === 1 ? '↑' : '↓' }}</button>
            <div class="buttons has-addons range-tabs mb-0">
              <button v-for="(label,i) in ['网格视图','列表视图']" :key="label" class="button is-small mb-0 view-btn"
                :class="{ 'is-active': table === !!i }" :title="t(label)" :aria-label="t(label)" :aria-pressed="table === !!i"
                @click="table = !!i; reveal()">
                <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                  <path v-if="i" d="M1 2h14v2H1zM1 7h14v2H1zM1 12h14v2H1z" />
                  <path v-else d="M1 1h6v6H1zM9 1h6v6H9zM1 9h6v6H1zM9 9h6v6H9z" />
                </svg>
              </button>
            </div>
          </div>
        </div>
        <div v-if="direct || pills.length || query" class="line member-pills">
          <button v-if="direct" class="tag is-primary is-light" @click="query = ''">{{ t('全库编号直达 · 返回原筛选') }} ×</button>
          <template v-else>
            <button v-for="pill in pills" :key="pill.key + pill.title" class="tag is-primary is-light" @click="remove(pill.key, pill.ids)">
              {{ pill.title }} ×
            </button>
            <button v-if="query" class="tag" @click="query = ''">{{ query }} ×</button>
          </template>
        </div>
        <div id="results" ref="results">
          <div v-if="!rows.length" class="empty">
            <b>{{ t(direct ? '此编号没有对应卡片' : '没有符合条件的卡片') }}</b>
            <p class="muted">{{ t(direct ? '纯数字查相册编号，内部编号请用 ID:数字' : alternate ? '请在「卡片种类」中勾选其他符合条件的种类。' : '请检查关键词，或移除部分条件。') }}</p>
            <button class="button is-small is-primary" @click="direct ? query = '' : reset()">{{ t(direct ? '返回原筛选' : '重置筛选') }}</button>
          </div>
          <div v-else-if="!table" class="tiles">
            <button v-for="c in rows" :key="c.id" class="member-tile" :class="c.color" :aria-pressed="selected === c" :data-id="c.id"
              :title="[l.name(c), l.title(c), c.color, t(kinds[c.kind]), t(c.sub || '无小队标签'), t(c.subSource), 'ID ' + c.id].join(' · ')" @click="select(c)">
              <span class="line"><span class="rarity" :class="c.rarity">{{ c.rarity }}</span><small class="ml-auto muted">No.{{ c.no }}</small></span>
              <MemberAvatar :card="c" :name="l.name(c)" />
              <strong class="cut">{{ l.name(c) }}</strong>
              <span class="cut muted">{{ l.title(c) || t(kinds[c.kind]) }}</span>
            </button>
          </div>
          <table v-else class="table is-fullwidth is-hoverable is-narrow">
            <thead><tr><th v-for="col in ['头像','相册 / ID','角色 / 种类','小队 / 来源','属性','等级','HP','Smile','Pure','Cool','技能 / 主唱']" :key="col">{{ t(col) }}</th></tr></thead>
            <tbody>
              <tr v-for="c in rows" :key="c.id" :data-id="c.id" :aria-selected="selected === c" @click="select(c)">
                <td><MemberAvatar :card="c" :name="l.name(c)" /></td>
                <td>No.{{ c.no }}<small>ID {{ c.id }}</small></td>
                <td><button>{{ l.name(c) }}</button><small>{{ t(kinds[c.kind]) }}</small></td>
                <td>{{ t(c.sub || '无小队标签') }}<small>{{ t(c.subSource) }}</small></td>
                <td>{{ c.rarity }}<small>{{ c.color }}</small></td>
                <td v-for="(n,i) in tableStats(c)" :key="i">{{ i ? n : 'Lv.' + n }}</td>
                <td>{{ t(effects[c.effect]) }}<small>{{ l.leader(c) }}</small></td>
              </tr>
            </tbody>
          </table>
        </div>
        <nav v-if="end" id="pager" class="line" :aria-label="t('翻页')">
          <div class="line pages">
            <button class="pagination-link" :disabled="page === 1" :aria-label="t('上一页')" @click="go(page-1)">‹</button>
            <template v-for="(n,i) in pages" :key="i">
              <button v-if="n" class="pagination-link" :class="{ 'is-current': n === page }" :data-page="n"
                :aria-current="n === page ? 'page' : undefined" @click="go(n)">{{ n }}</button>
              <span v-else>…</span>
            </template>
            <button class="pagination-link" :disabled="page === end" :aria-label="t('下一页')" @click="go(page+1)">›</button>
          </div>
          <div class="line">
            <div class="select is-small">
              <select :value="size" :aria-label="t('每页张数')" @change="resize">
                <option v-for="n in [24,48,96]" :key="n" :value="n">{{ n }} / {{ t('页') }}</option>
              </select>
            </div>
            <label for="jump">{{ t('跳至') }}</label>
            <input id="jump" class="input is-small" inputmode="numeric" :value="page" @keydown.enter="jump" @change="jump" />
          </div>
        </nav>
      </section>
      <aside id="detail" class="panel-card" :class="{ open: drawer === 'detail' }" :aria-label="t('卡片详情')" :inert="drawer === 'filters'">
        <MemberDetail v-if="selected" v-model:rank="rank" :index="index" :l="l" :card="selected" :position="position + 1"
          :override="overrides?.document.overrides[selected.id]" :unavailable="unavailable"
          :total="found.length" @move="move" @album="album" @close="closeDrawer">
          <template v-if="eventFocus" #action>
            <button class="button is-primary is-small" @click="emit('pick', selected!.id)">
              {{ eventFocus.includes(selected.id) ? '移除焦点卡' : '选为焦点卡' }}
            </button>
          </template>
        </MemberDetail>
        <p v-else class="empty muted">{{ t('请选择一张卡片') }}</p>
      </aside>
    </div>
    <MemberPicker v-if="picker" :facet="picker" :index="index" :filters="filters" :l="l" @close="picker = undefined" @apply="applyPicker" />
    <dialog ref="help" class="panel-card member-help" @click.self="help?.close()">
      <div class="line"><b>{{ t('检索与筛选') }}</b><button class="delete ml-auto" :aria-label="t('关闭')" @click="help?.close()"></button></div>
      <p>{{ l.tr('输入 127、No.127、#127 或 ID:132 全库直达。清空编号可回到之前的筛选。按 / 搜索，方向键切卡。',
        '127、No.127、#127、ID:132 で全件検索。番号を消すと前の状態に戻ります。/ で検索、矢印で移動。',
        'Use 127, No.127, #127 or ID:132 for a full catalog lookup. Clear the number to return. Press / to search or arrows to navigate.') }}</p>
      <p>{{ l.tr('角色、套卡、称号和技能支持三语混合搜索，空格分词。可搜索「合卡」「技能:58」「主唱:40」。同组多选匹配任一项，跨组条件同时生效。部分中文名称为补译。',
        '名前、シリーズ、称号、特技を3言語で検索できます。ペア、skill:58、leader:40 も使えます。同じ項目内はOR、異なる項目間はANDです。',
        'Search names, sets, titles and skills in any supported language. Try pair, skill:58 or leader:40. Choices in one filter use OR. Different filters use AND.') }}</p>
      <p>{{ l.tr('属性不含绊和技能石。可培养的 UR 超过 Lv.100 默认使用 NPPS4 突破曲线 1。超过技能常规上限时显示临时提升效果。',
        '絆とスキルの補正は含みません。URのLv.101以上は既定の上限解放パターン1を使用します。通常上限を超える特技は一時強化です。',
        'Stats exclude bonds and equipment. UR levels above 100 default to NPPS4 limit curve 1. Skill levels beyond the normal cap show temporary boosts.') }}</p>
      <p>{{ t('主数据 59.4') }} · <a href="https://card.ganbaru.by/" target="_blank" rel="noopener noreferrer">LLSIF Card Search</a></p>
    </dialog>
  </div>
</template>
