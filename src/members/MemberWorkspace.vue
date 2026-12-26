<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, ref, shallowRef, watch } from 'vue'
import { listUnits, unitListPath, type PageSize, type UnitPage, type UnitQuery, type UnitSummary } from '../api/catalog'
import {
  colors, common, defaultFilters, defaultKinds, directKey, effects, kindOrder, kinds, labels, languages,
  pageNumbers, type Facet, type Filters, type Language,
} from './catalog'
import { remember, type MemberIndex } from './search'
import MemberAvatar from './MemberAvatar.vue'
import MemberFilters from './MemberFilters.vue'
import MemberDetail from './MemberDetail.vue'
import MemberPicker from './MemberPicker.vue'

const props = defineProps<{ index: MemberIndex; eventFocus?: number[]; eventTeam?: string; eventRarity?: string; eventSlotLabel?: string }>()
const emit = defineEmits<{ pick: [id: number] }>()
const language = defineModel<Language>('language', { required: true })
const l = computed(() => props.index.texts[languages.indexOf(language.value)])
const t = (text: string) => l.value.t(text)
const query = ref('')
// Typing is debounced. Submitting, lookups and filter changes apply at once.
const applied = ref('')
const filters = ref<Filters>(defaultFilters())
const picker = ref<Facet>()
const page = ref(1)
const size = ref<PageSize>(24)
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

const result = shallowRef<UnitPage>()
const loading = ref(true)
const failure = ref('')
const alternate = ref(false)
const rows = computed<UnitSummary[]>(() => result.value?.items ?? [])
const total = computed(() => result.value?.total ?? 0)
const end = computed(() => Math.ceil(total.value / size.value))
const selected = computed(() => rows.value.find(c => c.id === current.value) || rows.value[0])
const position = computed(() => (page.value - 1) * size.value + Math.max(0, rows.value.indexOf(selected.value!)))
const pages = computed(() => pageNumbers(page.value, end.value))
const sortOptions = computed(() => [
  ...['相册编号','稀有度','属性','角色'].map(t),
  ...['Lv.1','未觉醒满级','觉醒满级'].flatMap(s => colors.slice(0,3).map(c => t(s) + ' · ' + c)),
])
function sortKey(value: number) {
  if (value < 4) return ['number', 'rarity', 'color', 'role'][value]
  return 'stat:' + Math.floor((value - 4) / 3) + ':' + ['smile', 'pure', 'cool'][(value - 4) % 3]
}
const request = computed<UnitQuery>(() => ({
  q: applied.value, filters: filters.value, sort: sortKey(order.value),
  direction: dir.value === 1 ? 'asc' : 'desc', page: page.value, page_size: size.value,
}))

let controller: AbortController | undefined
let select: 'first' | 'last' | 'only' | undefined
let restore: { id?: number; rank: number; top: number } | undefined
async function load() {
  controller?.abort()
  const mine = controller = new AbortController()
  loading.value = true
  failure.value = ''
  try {
    const data = await listUnits(request.value, mine.signal)
    if (mine.signal.aborted) return
    remember(props.index, data.items)
    const last = Math.ceil(data.total / size.value)
    if (data.total && page.value > last) { page.value = last; return }
    result.value = data
    if (select === 'first') current.value = data.items[0]?.id
    else if (select === 'last') current.value = data.items[data.items.length - 1]?.id
    else if (select === 'only' && data.items.length === 1) pick(data.items[0])
    select = undefined
    const target = restore
    restore = undefined
    if (target?.id !== undefined && data.items.some(c => c.id === target.id)) {
      current.value = target.id
    }
    alternate.value = false
    if (!data.items.length && !direct.value && filters.value.kind) {
      const rest = { ...filters.value, kind: kindOrder }
      const other = await listUnits({ q: applied.value, filters: rest, page_size: 24 }, mine.signal)
      if (!mine.signal.aborted) alternate.value = other.total > 0
    }
    loading.value = false
    if (target) {
      await nextTick()
      if (!mine.signal.aborted) {
        if (target.id === selected.value?.id) rank.value = target.rank
        if (results.value) results.value.scrollTop = target.top
      }
    }
  } catch (error) {
    if (mine.signal.aborted) return
    failure.value = error instanceof Error ? error.message : t('无法加载社员数据，请检查网络后重试。')
    loading.value = false
  }
}
watch(() => unitListPath(request.value), () => void load(), { immediate: true })
onBeforeUnmount(() => { controller?.abort(); clearTimeout(timer) })

let before: { page: number; id?: number; rank: number; top: number } | undefined
let timer: ReturnType<typeof setTimeout> | undefined
watch(query, q => {
  // Preserve the original page while typing or backspacing a prefix such as "ID:".
  const prefix = q.normalize('NFKC').trim().toLowerCase().replace(/\s*:$/, '')
  const lookup = directKey(q) || (prefix && ['id', 'unit_id', 'no.', '#'].some(key => key.startsWith(prefix)))
  if (lookup && !before) {
    before = { page: page.value, id: current.value, rank: rank.value, top: results.value?.scrollTop || 0 }
  }
  clearTimeout(timer)
  if (!q.trim() && before) {
    const saved = before
    const prevPath = unitListPath(request.value)
    restore = { id: saved.id, rank: saved.rank, top: saved.top }
    applied.value = ''
    page.value = saved.page
    current.value = saved.id
    if (unitListPath(request.value) === prevPath && !loading.value) {
      const target = restore
      restore = undefined
      void nextTick(() => {
        if (target.id === selected.value?.id) rank.value = target.rank
        if (results.value) results.value.scrollTop = target.top
      })
    }
  } else {
    restore = undefined
    go(1)
    if (directKey(q)) applied.value = q
    else timer = setTimeout(() => { applied.value = q }, 250)
  }
  if (!lookup) before = undefined
}, { flush: 'sync' })
watch([order, dir], () => go(1))
watch(selected, card => {
  current.value = card?.id
  rank.value = card?.rank === 2 ? 1 : 0
}, { immediate: true })

const pills = computed(() => {
  const list: { key: Facet; title: string; ids?: string[] }[] = []
  for (const [key, ids] of checks.value) {
    if (key === 'kind' && defaultKinds(ids)) continue
    if (key === 'who' && ids.length) {
      const people = [...new Set(ids.map(id => props.index.roles.get(id) ?? id))]
      if (people.length > 3) list.push({ key, title: t(labels[key]) + ' · ' + l.value.picked(people.length) })
      else for (const m of people) {
        if (typeof m === 'string') {
          list.push({ key, title: t(labels[key]) + ' · ' + l.value.option('who', m), ids: [m] })
        } else {
          const partial = !m.ids.every(id => ids.includes(id))
          list.push({ key, title: [l.value.name(m.card), t(m.group), partial ? t('部分版本') : ''].filter(Boolean).join(' · '), ids: m.ids })
        }
      }
    } else if (!ids.length || ids.length > 3) list.push({ key, title: t(labels[key]) + ' · ' + l.value.picked(ids.length) })
    else for (const id of ids) list.push({ key, title: t(labels[key]) + ' · ' + l.value.option(key, id), ids: [id] })
  }
  return list
})

function go(n: number) {
  restore = undefined
  page.value = Math.max(1, end.value ? Math.min(n, end.value) : n)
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
  size.value = Number((event.target as HTMLSelectElement).value) as PageSize
  go(Math.floor(pos / size.value) + 1)
  reveal()
}
function pick(c: UnitSummary) {
  current.value = c.id
  if (matchMedia('(max-width: 1150px)').matches) drawer.value = 'detail'
}
function move(step: number) {
  restore = undefined
  const pos = position.value + step
  if (pos < 0 || pos >= total.value) return
  const target = Math.floor(pos / size.value) + 1
  if (target === page.value) {
    current.value = rows.value[pos - (page.value - 1) * size.value]?.id
  } else {
    select = step > 0 ? 'first' : 'last'
    page.value = target
  }
  reveal()
}
function search() {
  clearTimeout(timer)
  select = 'only'
  const same = applied.value === query.value
  applied.value = query.value
  go(1)
  if (same) void load()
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
  restore = undefined
  query.value = ''
  applied.value = ''
  filters.value = defaultFilters()
  order.value = 0
  dir.value = -1
  go(1)
}
function album(id: number) {
  before = undefined
  restore = undefined
  query.value = ''
  applied.value = ''
  filters.value = { album: [String(id)] }
  drawer.value = undefined
  go(1)
}
function closeFilters() {
  drawer.value = undefined
  if (rows.value.length === 1) pick(rows.value[0])
}
const tableStats = (c: UnitSummary) => c.stats[order.value < 4 ? 2 : Math.floor((order.value - 4) / 3)] || c.stats[0]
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
  if (drawer.value && !widths[0].matches) closeDrawer()
  document.addEventListener('keydown', keydown)
  widths.forEach(w => w.addEventListener('change', closeDrawer))
})
onDeactivated(() => {
  document.removeEventListener('keydown', keydown)
  widths.forEach(w => w.removeEventListener('change', closeDrawer))
})
watch(() => [props.eventTeam, props.eventRarity] as const, ([team, rarity]) => {
  if (team || rarity) {
    reset()
    filters.value = {
      ...defaultFilters(),
      ...(team ? { team: [team] } : {}),
      ...(rarity ? { rarity: [rarity] } : {}),
    }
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
        <MemberFilters :index="index" :filters="filters" :l="l" :total="total"
          @set="setFilter" @pick="picker = $event" @reset="reset" @close="closeDrawer" @apply="closeFilters" />
      </aside>
      <section class="catalog panel-card" :inert="!!drawer">
        <div class="line result-bar">
          <button class="button is-small filter-mobile" @click="drawer = 'filters'">{{ t('筛选') }}</button>
          <h2 class="panel-title mb-0">{{ t('社员图鉴') }}</h2>
          <output id="count" class="tag is-primary is-light" aria-live="polite">{{ l.count(total) }}</output>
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
          <div v-if="failure" class="empty" role="alert">
            <b>{{ failure }}</b>
            <button class="button is-small is-primary" @click="load">{{ t('重新加载') }}</button>
          </div>
          <div v-else-if="loading && !rows.length" class="empty"><progress class="progress is-primary is-small" :aria-label="t('正在加载社员数据')" /></div>
          <div v-else-if="!rows.length" class="empty">
            <b>{{ t(direct ? '此编号没有对应卡片' : '没有符合条件的卡片') }}</b>
            <p class="muted">{{ t(direct ? '纯数字查相册编号，内部编号请用 ID:数字' : alternate ? '请在「卡片种类」中勾选其他符合条件的种类。' : '请检查关键词，或移除部分条件。') }}</p>
            <button class="button is-small is-primary" @click="direct ? query = '' : reset()">{{ t(direct ? '返回原筛选' : '重置筛选') }}</button>
          </div>
          <div v-else-if="!table" class="tiles">
            <button v-for="c in rows" :key="c.id" class="member-tile" :class="c.color" :aria-pressed="selected?.id === c.id" :data-id="c.id"
              :title="[l.name(c), l.title(c), c.color, t(kinds[c.kind]), t(c.sub || '无小队标签'), t(c.subSource), 'ID ' + c.id].join(' · ')" @click="pick(c)">
              <span class="line"><span class="rarity" :class="c.rarity">{{ c.rarity }}</span><small class="ml-auto muted">No.{{ c.no }}</small></span>
              <MemberAvatar :card="c" :name="l.name(c)" />
              <strong class="cut">{{ l.name(c) }}</strong>
              <span class="cut muted">{{ l.title(c) || t(kinds[c.kind]) }}</span>
            </button>
          </div>
          <table v-else class="table is-fullwidth is-hoverable is-narrow">
            <thead><tr><th v-for="col in ['头像','相册 / ID','角色 / 种类','小队 / 来源','属性','等级','HP','Smile','Pure','Cool','技能 / 主唱']" :key="col">{{ t(col) }}</th></tr></thead>
            <tbody>
              <tr v-for="c in rows" :key="c.id" :data-id="c.id" :aria-selected="selected?.id === c.id" @click="pick(c)">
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
        <nav v-if="end" id="pager" :aria-busy="loading" class="line" :aria-label="t('翻页')">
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
          :total="total" @move="move" @album="album" @close="closeDrawer">
          <template v-if="eventFocus" #action>
            <button class="button is-primary is-small" :disabled="selected.id === 3989" @click="emit('pick', selected!.id)">
              {{ selected.id === 3989 ? '占位卡不可选' : eventSlotLabel ? (eventFocus.includes(selected.id) ? '已选 · ' + eventSlotLabel : '选为' + eventSlotLabel) : (eventFocus.includes(selected.id) ? '移除焦点卡' : '选为焦点卡') }}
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
      <p>{{ t('主数据 59.4') }}</p>
    </dialog>
  </div>
</template>
