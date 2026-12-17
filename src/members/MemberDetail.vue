<script setup lang="ts">
import { computed, nextTick, onActivated, ref, watch } from 'vue'
import type { MemberOverride } from '../api/members'
import { draftKey, previewEdits } from './editor'
import { artHost, cardLevelCap, kinds, number, statsAt, type Card } from './catalog'
import { buildGrowth, cellEdits, defaultGrowth, restoreGrowth } from './growth'
import { createLibrary } from './skillTemplates'
import type { MemberIndex } from './search'
import type { MemberText } from './text'
import MemberStats from './MemberStats.vue'
import MemberAvatar from './MemberAvatar.vue'

const props = defineProps<{
  card: Card; index: MemberIndex; position: number; total: number; l: MemberText
  override?: MemberOverride; unavailable?: boolean
}>()
const emit = defineEmits<{ move: [step: number]; close: []; album: [id: number] }>()
const rank = defineModel<number>('rank', { required: true })
const scroll = ref<HTMLElement>()
const failed = ref(false)
const artId = computed(() => props.card.art[rank.value])
const src = computed(() => artHost + 'card/v4/' + artId.value + '.png')
const two = computed(() => props.card.art[0] !== props.card.art[1])
const data = props.index.data
const library = createLibrary(data)
const original = ref(false)
const curve = ref(1)
watch(() => [props.card.id, props.override], () => {
  original.value = false
  curve.value = props.override?.growth?.curve ?? 1
}, { immediate: true })
const configured = computed(() => {
  if (!props.override) return
  try {
    const card = props.card
    const record = library.decode(card, JSON.stringify(props.override))
    const model = library.resolve(card, record.sid)
    const preview = previewEdits(model.card, model.data, record.changes)
    const cap = cardLevelCap(card, data)
    const growth = restoreGrowth(record.growth, defaultGrowth(card.stats.map(row => row[0]), cap))
    const base = Array.from({ length: cap }, (_, i) => statsAt(preview.card, data, i + 1, curve.value)!)
    const rows = buildGrowth(base, growth.levels, cellEdits(growth))[growth.mode]
    return { ...preview, rows }
  } catch { return undefined }
})
const display = computed(() => !original.value && configured.value || { card: props.card, data, rows: undefined })
const pairDialog = ref<HTMLDialogElement>()
const pairRank = ref(0)
const pairError = ref(false)
const pairReady = ref(false)
const views = computed(() => props.index.pairs.get(props.card.id))
const pair = computed(() => views.value?.[pairRank.value] || views.value?.[0])
const partner = computed(() => pair.value?.ids.map(id => props.index.byId.get(id)!).find(c => c.id !== props.card.id))
const pairCards = computed(() => pair.value?.ids.map(id => props.index.byId.get(id)!) || [])
const pairLabel = computed(() => pairCards.value.map(c => 'No.' + c.no + ' ' + props.l.name(c)).join(' × '))
const zoom = ref<HTMLDialogElement>()
const preview = ref({ url: '', alt: '' })
const hasDraft = ref(false)
function refreshDraft() {
  try {
    const record = library.decode(props.card, localStorage.getItem(draftKey(props.card.id)))
    hasDraft.value = record.sid !== (props.card.sid ?? 0) || !!record.growth || Object.keys(record.changes).length > 0
  } catch { hasDraft.value = false }
}
onActivated(refreshDraft)
watch(() => props.card.id, refreshDraft, { immediate: true })

const showImage = ref(false)
function openPair() {
  showImage.value = true
  pairRank.value = views.value?.length === 1 ? 0 : rank.value
  pairReady.value = false
  pairError.value = false
  pairDialog.value?.showModal()
}
function enlarge(url: string, alt: string) {
  preview.value = { url, alt }
  zoom.value?.showModal()
}
watch(artId, () => { failed.value = false })
watch(pairRank, () => { pairError.value = false; pairReady.value = false })
watch(() => props.card.id, async () => {
  await nextTick()
  if (scroll.value) scroll.value.scrollTop = 0
})
</script>

<template>
  <div class="line detail-head mb-3">
    <h2 class="panel-title mb-0">{{ l.t('卡片详情') }}</h2>
    <slot name="action">
    <router-link id="editMember" class="button is-small is-primary is-light"
      :to="{ name: 'member-edit', params: { unitId: card.id } }">
      {{ l.t(hasDraft ? '继续编辑' : '编辑数值') }}
    </router-link>
    </slot>
    <span class="is-size-7 muted ml-auto">{{ number(position) }} / {{ number(total) }}</span>
    <button class="button is-small" :aria-label="l.t('上一张')" :disabled="position === 1" @click="emit('move', -1)">‹</button>
    <button class="button is-small" :aria-label="l.t('下一张')" :disabled="position === total" @click="emit('move', 1)">›</button>
    <button class="delete detail-mobile" :aria-label="l.t('关闭详情')" @click="emit('close')"></button>
  </div>
  <div ref="scroll" class="detail-scroll">
    <div class="stage" :class="card.color">
      <div v-if="failed" class="art-failure">
        <MemberAvatar :card="card" :name="l.name(card)" />
        <p>{{ l.t('卡面未能加载') }}</p>
        <button class="button is-small" @click="failed = false">{{ l.t('重新加载') }}</button>
      </div>
      <button v-else class="art" :aria-label="l.t('放大卡面')" @click="enlarge(src, l.name(card))">
        <img :key="src" :src="src" :alt="l.name(card) + ' No.' + card.no" referrerpolicy="no-referrer" @error="failed = true" />
        <span aria-hidden="true">⛶</span>
      </button>
      <button v-if="partner" id="viewPair" class="button is-small is-fullwidth mt-2" @click="openPair">
        <b>{{ l.t('查看合卡') }}</b><span class="cut ml-auto">No.{{ partner.no }} {{ l.name(partner) }}</span> ›
      </button>
    </div>
    <div v-if="two || card.rank === 2" class="buttons has-addons is-centered range-tabs mt-3 mb-1">
      <button v-if="card.rank === 1" class="button is-small mb-0" :class="{ 'is-active': !rank }"
        :aria-pressed="!rank" data-art="0" @click="rank = 0">{{ l.t('通常') }}</button>
      <button class="button is-small mb-0" :class="{ 'is-active': card.rank === 1 && rank === 1, fixed: card.rank === 2 }"
        :aria-pressed="card.rank === 2 || rank === 1" :disabled="card.rank === 2" :title="l.t(card.rank === 2 ? '仅觉醒' : '觉醒')"
        data-art="1" @click="rank = 1">{{ l.t('觉醒') }}</button>
      <button v-if="card.rank === 2 && two" class="button is-small mb-0" @click="rank = 1 - rank">{{ l.t('切换卡面') }}</button>
    </div>
    <div id="profile" class="mt-3">
      <div class="line">
        <h3 class="has-text-weight-bold is-size-5">{{ l.name(card) }}</h3>
        <span class="muted ml-auto is-size-7">No.{{ card.no }} · ID {{ card.id }}</span>
      </div>
      <p :title="l.hint(data.zh.added.titles.includes(card.id), card.title)">{{ l.title(card) || l.t(card.usage) }}</p>
      <div class="tags mt-2 mb-2">
        <span class="tag is-warning is-light">{{ card.rarity }}</span><span class="tag attr" :class="card.color">{{ card.color }}</span>
        <span class="tag">{{ l.t(kinds[card.kind]) }}</span><span class="tag">{{ l.t(card.team) }}</span>
      </div>
      <div class="line">
        {{ l.t('小队') }} <b>{{ l.t(card.sub || '无小队标签') }}</b>
        <span class="tag ml-auto" :class="{ 'is-info is-light': card.subSource === '补充分类' }">{{ l.t(card.subSource) }}</span>
      </div>
      <div v-if="configured" class="buttons has-addons range-tabs mt-3 mb-0">
        <button id="showOverride" class="button is-small" :class="{'is-active': !original}" @click="original = false">
          {{l.tr('覆盖配置','上書き設定','Overrides')}}</button>
        <button id="showOriginal" class="button is-small" :class="{'is-active': original}" @click="original = true">
          {{l.tr('原版数据','元のデータ','Original')}}</button>
      </div>
      <p v-else-if="unavailable || override" class="muted mt-2">{{l.tr('覆盖配置不可用，当前显示原版。','元のデータを表示しています。','Overrides unavailable. Showing original values.')}}</p>
      <MemberStats v-model:curve="curve" :card="display.card" :data="display.data" :rows="display.rows" :l="l" />
      <section>
        <div class="line"><h3>{{ l.t('主唱技能') }}</h3><span v-if="card.lid" class="ml-auto muted">ID {{ card.lid }}</span></div>
        <b>{{ l.leaderName(card) }}</b>
          <p id="leaderEffect">{{ l.leader(display.card).replace(/＋/g, '\n＋') }}</p>
      </section>
      <section>
        <h3>{{ l.t('社员资料') }}</h3>
        <p>{{ l.t(card.team) }} · {{ l.t(card.year || '无年级') }}</p>
        <p>{{ l.t('原始小队') }}　{{ card.originalSub || l.t('无') }}</p>
        <p v-if="card.subReason">{{ card.subTeam && card.subTeam !== card.team ? l.t(card.subTeam) + ' · ' : '' }}{{ l.t(card.subReason) }}</p>
        <p>{{ l.bio(card.who) }}</p>
        <p>{{ l.t('内部 ID') }}　{{ card.id }} · {{ l.t('角色 ID') }}　{{ card.who }}</p>
        <p>{{ l.t('卡面 ID') }}　{{ artId }} · {{ l.t(card.usage) }}</p>
        <div class="tags mt-2"><span v-for="id in card.tag" :key="id" class="tag">{{ l.tag(id) }}</span></div>
      </section>
      <section>
        <h3>{{ l.t('所属套卡') }}</h3>
        <p v-if="!card.album.length">{{ l.t('未收录套卡') }}</p>
        <button v-for="id in card.album" :key="id" class="album-link" :data-album="id"
          :title="l.hint(!!data.zh.series[id], data.series[id][0])" @click="emit('album', id)">{{ l.album(id) }} ›</button>
      </section>
    </div>
  </div>

  <dialog v-if="views && pair" ref="pairDialog" class="panel-card pair" aria-labelledby="pairTitle"
    @click.self="pairDialog?.close()" @close="showImage = false">
    <div class="line mb-3">
      <h3 id="pairTitle">{{ l.t('双人合卡') }}</h3>
      <div v-if="views.length > 1" class="buttons has-addons range-tabs mb-0">
        <button v-for="(key, i) in ['通常','觉醒']" :key="key" class="button is-small mb-0" :class="{ 'is-active': pairRank === i }"
          :data-pair-rank="i" @click="pairRank = i">{{ l.t(key) }}</button>
      </div>
      <span v-else class="tag">{{ l.t('共用插图') }}</span>
      <button class="delete ml-auto" :aria-label="l.t('关闭合卡')" @click="pairDialog?.close()"></button>
    </div>
    <div v-if="pairError" class="notification is-light">
      {{ l.t('合卡图片加载失败，请检查网络。') }}
      <button class="button is-small" @click="pairError = false">{{ l.t('重新加载') }}</button>
    </div>
    <button v-else-if="showImage" class="pair-art" :aria-label="l.t('放大合卡')" :disabled="!pairReady"
      @click="enlarge(artHost + pair.path, pairLabel)">
      <span v-if="!pairReady">{{ l.t('正在加载合卡…') }}</span>
      <img :key="pair.path" :src="artHost + pair.path" :alt="pairLabel" referrerpolicy="no-referrer"
        @load="pairReady = true" @error="pairError = true" />
    </button>
    <div id="pairNames" class="line">
      <div v-for="c in pairCards" :key="c.id" class="has-text-centered is-flex-grow-1">
        <b>{{ l.name(c) }}</b> <span v-if="c.id === card.id" class="tag is-primary is-light">{{ l.t('当前') }}</span>
        <p class="muted is-size-7">No.{{ c.no }} · ID {{ c.id }}</p>
      </div>
    </div>
  </dialog>
  <dialog ref="zoom" class="zoom" @click="zoom?.close()" @close="preview.url = ''">
    <button class="delete" :aria-label="l.t('关闭大图')"></button>
    <img v-if="preview.url" :src="preview.url" :alt="preview.alt" referrerpolicy="no-referrer" />
  </dialog>
</template>

<style scoped>
.detail-head { gap: .4rem; flex-wrap: wrap; }
.detail-head .button { padding-inline: .55rem; }
.detail-scroll { min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 0 .3rem .9rem; margin-inline: -.3rem; scrollbar-width: thin; }
.stage { background: linear-gradient(145deg,var(--tint),var(--cream)); border-radius: 12px; padding: .75rem; text-align: center; }
.art { position: relative; cursor: zoom-in; display: block; margin: auto; }
.art img { height: clamp(205px, 31vh, 355px); aspect-ratio: 512/720; object-fit: contain; display: block; border-radius: .6rem; box-shadow: var(--shadow); }
.art span { position: absolute; right: .45rem; bottom: .45rem; background: white; border-radius: .4rem; padding: 0 .35rem; font-size: 1.2rem; }
.art-failure { padding: 1.6rem 0; font-size: .85rem; display: grid; justify-items: center; gap: 1rem; }
#viewPair { gap: .5rem; color: var(--ink); }
#viewPair b, .album-link { color: #bf316d; }
.fixed:disabled { background: #eff0f4; border-color: #e2e3eb; color: #717488; opacity: 1; }
#profile { font-size: .84rem; overflow-wrap: anywhere; }
#profile section { border-top: 1px solid var(--border); margin-top: .95rem; padding-top: .95rem; line-height: 1.7; }
h3 { font-weight: 700; }
section h3 { margin-bottom: .25rem; }
.muted { white-space: nowrap; }
#leaderEffect { white-space: pre-line; }
.album-link { display: block; text-align: left; }
.pair { width: min(94vw, 850px, 103dvh); padding: .9rem; }
.pair-art { display: block; width: 100%; cursor: zoom-in; }
.pair-art img { max-height: 68dvh; border-radius: .5rem; }
.zoom { border: none; padding: 0; background: transparent; cursor: zoom-out; }
.zoom img { display: block; max-height: 94dvh; max-width: 95vw; }
.zoom button { position: absolute; top: .5rem; right: .5rem; }
</style>
