<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { artHost, cardLevelCap, effects, number, statsAt, triggers, type Card, type Catalog } from './catalog'
import {
  attributes, changedSkillFields, editableFields, evaluateEdits, prepareSkillSync, previewEdits, readDraft, skillScope, writeDraft,
  type Changes, type Field, type Group,
} from './editor'
import type { MemberText } from './text'
import { buildGrowth, cellEdits, defaultGrowth, modes, restoreGrowth, type CellEdit } from './growth'
import GrowthEditor from './GrowthEditor.vue'
import GrowthChart from './GrowthChart.vue'
import MemberAvatar from './MemberAvatar.vue'
import MemberStats from './MemberStats.vue'
import SkillTargets from './SkillTargets.vue'

const props = defineProps<{ card: Card; data: Catalog; l: MemberText }>()
// The router keys this component by path. Each unit owns a fresh edit session.
const { card, data } = props
const t = (key: string) => props.l.t(key)
const fields = editableFields(card, data)
const tabs: { id: Group; name: string }[] = [
  { id: 'stats', name: '基础属性' }, { id: 'skill', name: '卡片技能' }, { id: 'leader', name: '主唱技能' },
]
const group = ref<Group>('stats')
const level = ref(1)
const showPreview = ref(false)
const levels = card.sid ? data.skillLevels[card.sid] : []
const top = card.stats[card.stats.length - 1][0]
const cap = cardLevelCap(card, data)
const presets = card.stats.map(row => row[0])
const defaults = defaultGrowth(presets, cap)
const settings = ref(defaultGrowth(presets, cap))
const previewLevel = ref(top)
const rank = ref(card.rank === 2 ? 1 : 0)
const artFailed = ref(false)
watch(rank, () => { artFailed.value = false })
const review = ref<HTMLDialogElement>()
const scope = skillScope(card, data)
const scopeLabel = computed(() => card.rarity + ' · ' + t(scope.promo ? '特典卡' : '非特典卡'))
const syncSkills = ref(false)
const syncDialog = ref<HTMLDialogElement>()
const pending = shallowRef<ReturnType<typeof prepareSkillSync>>()
const savedCount = ref(0)
const storageError = ref<'read' | 'write' | 'sync'>()
const saved = ref<Changes>({})
const cleared = ref(false)
try {
  const record = readDraft(localStorage, card.id, fields)
  settings.value = restoreGrowth(record.growth, settings.value)
  saved.value = record.changes
} catch { storageError.value = 'read' }
const edits = ref<Record<string, string>>(Object.fromEntries(Object.entries(saved.value).map(([key, n]) => [key, String(n)])))
const result = computed(() => evaluateEdits(fields, edits.value))
const syncNeeded = computed(() => syncSkills.value && scope.cards.length > 1
  && changedSkillFields(fields, saved.value, result.value.changes).length > 0)
const changed = computed(() => fields.filter(f => result.value.invalid.has(f.key) || f.key in result.value.changes))
const cells = computed(() => cellEdits(settings.value))
const invalidCells = computed(() => new Set(cells.value.filter(c => c.value === null).map(c => c.key)))
const invalid = computed(() => !!result.value.invalid.size || !!invalidCells.value.size)
const layoutChanged = computed(() => settings.value.levels.join() !== defaults.levels.join())
const growthCount = computed(() => cells.value.length + Number(layoutChanged.value))
const changeCount = computed(() => changed.value.length + growthCount.value)
const draftGrowth = computed(() => growthCount.value || changed.value.some(f => f.group === 'stats') ? settings.value : undefined)
const growthSnapshot = computed(() => JSON.stringify(draftGrowth.value))
const savedGrowth = ref(growthSnapshot.value)
const dirty = computed(() => invalid.value || growthSnapshot.value !== savedGrowth.value
  || fields.some(f => result.value.changes[f.key] !== saved.value[f.key]))
const preview = computed(() => previewEdits(card, data, result.value.changes))
const visible = computed(() => group.value === 'stats' && settings.value.mode !== 'original' ? []
  : fields.filter(f => f.group === group.value && (!f.level || f.level === level.value)))
const rowsFor = (unit: Card) => Array.from({ length: cap }, (_, i) => statsAt(unit, data, i + 1, settings.value.curve)!)
const originalRows = computed(() => rowsFor(card))
const curves = computed(() => buildGrowth(rowsFor(preview.value.card), settings.value.levels, cells.value))
const activeRows = computed(() => curves.value[settings.value.mode])
const growth = computed(() => [...new Set([...defaults.levels, previewLevel.value])].sort((a, b) => a - b)
  .map(lv => ({ lv, original: originalRows.value[lv - 1], edited: activeRows.value[lv - 1] })))
function tabCount(id: Group) {
  return changed.value.filter(f => f.group === id).length + (id === 'stats' ? growthCount.value : 0)
}
const status = computed(() => {
  if (invalid.value) return t('请检查输入')
  if (dirty.value) return t('有未保存的更改')
  if (savedCount.value) return t('已保存至本机') + ' · ' + props.l.count(savedCount.value)
  if (cleared.value) return t('已恢复原值')
  return changeCount.value ? t('已保存至本机') : t('主数据 59.4')
})

function difference(f: Field) {
  const value = result.value.changes[f.key]
  if (value === undefined) return '—'
  const diff = Number((value - f.base).toFixed(3))
  return (diff > 0 ? '+' : '') + diff
}
function parameterName(f: Field) {
  return t(f.label) + (f.unit ? ' (' + t(f.unit) + ')' : '')
}
function label(f: Field) {
  return (f.level ? 'Lv.' + f.level + ' · ' : '') + parameterName(f)
}
function errorText(f: Field) {
  const { tr } = props.l
  if (f.decimal) return tr('请输入非负数，最多 3 位小数', '0以上、小数点以下3桁まで', 'Use a nonnegative value with up to 3 decimals')
  return t('请输入整数') + (f.max ? ' · ' + f.min + '–' + f.max : ' ≥ ' + f.min)
}
function reveal(f: Field) {
  review.value?.close()
  group.value = f.group
  if (f.group === 'stats') settings.value.mode = 'original'
  if (f.level) level.value = f.level
  nextTick(() => document.getElementById(f.key)?.focus())
}
function revealCell(cell?: CellEdit) {
  review.value?.close()
  group.value = 'stats'
  settings.value.mode = cell?.mode ?? 'custom'
  previewLevel.value = cell?.lv ?? 1
  nextTick(() => document.getElementById(cell?.key ?? 'targetLevel')?.focus())
}
function reset() {
  if (window.confirm(t('确定将所有等级的数值恢复到原始版本吗？保存后将清除这张卡的本地草稿。'))) {
    edits.value = {}
    syncSkills.value = false
    savedCount.value = 0
    settings.value = defaultGrowth(presets, cap)
    previewLevel.value = top
  }
}
function save() {
  if (!dirty.value || invalid.value) return
  if (syncNeeded.value) {
    try {
      pending.value = prepareSkillSync(localStorage, card, data, saved.value, result.value.changes, draftGrowth.value)
      syncDialog.value?.showModal()
    } catch { storageError.value = 'sync' }
    return
  }
  finishSave()
}
function finishSave(plan?: ReturnType<typeof prepareSkillSync>) {
  try {
    if (plan) plan.apply()
    else writeDraft(localStorage, card.id, result.value.changes, draftGrowth.value)
    savedCount.value = plan?.cards.length ?? 0
    syncSkills.value = false
    savedGrowth.value = growthSnapshot.value
    saved.value = { ...result.value.changes }
    storageError.value = undefined
    cleared.value = !changeCount.value
  } catch { storageError.value = plan ? 'sync' : 'write' }
  finally { syncDialog.value?.close() }
}
function confirmLeave() {
  return !dirty.value || window.confirm(t('当前有未保存的修改，确定离开吗？'))
}
function beforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value) {
    event.preventDefault()
    event.returnValue = ''
  }
}
onBeforeRouteLeave(confirmLeave)
onBeforeRouteUpdate((to, from) => to.path === from.path || confirmLeave())
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))
</script>

<template>
  <div class="item-editor-grid member-edit-grid">
    <aside class="panel-card preview-panel">
      <div class="line mb-3">
        <h2 class="panel-title mb-0">{{ t('实时预览') }}</h2>
        <span class="muted ml-auto is-size-7">No.{{ card.no }} · ID {{ card.id }}</span>
      </div>
      <div class="card-summary">
        <div class="art-preview" :class="card.color">
          <img v-if="!artFailed" :key="rank" :src="artHost + 'card/v4/' + card.art[rank] + '.png'"
            :alt="l.name(card)" referrerpolicy="no-referrer" @error="artFailed = true" />
          <template v-else>
            <MemberAvatar :card="card" :name="l.name(card)" />
            <button class="button is-small" @click="artFailed = false">{{ t('重新加载') }}</button>
          </template>
        </div>
        <div>
          <div class="line title-row">
            <strong>{{ l.name(card) }}</strong>
            <span class="tag is-warning is-light ml-auto">{{ card.rarity }}</span>
            <span class="tag attr" :class="card.color">{{ card.color }}</span>
          </div>
          <p class="muted is-size-7">{{ l.title(card) || t(card.usage) }}</p>
          <div v-if="card.art[0] !== card.art[1] || card.rank === 2" class="buttons has-addons range-tabs mt-2 mb-0">
            <button v-if="card.rank === 1" class="button is-small mb-0" :class="{ 'is-active': !rank }"
              @click="rank = 0">{{ t('通常') }}</button>
            <button class="button is-small mb-0" :class="{ 'is-active': card.rank === 1 && rank }"
              :disabled="card.rank === 2" @click="rank = 1">{{ t('觉醒') }}</button>
            <button v-if="card.rank === 2 && card.art[0] !== card.art[1]" class="button is-small mb-0"
              @click="rank = 1 - rank">{{ t('切换卡面') }}</button>
          </div>
        </div>
      </div>
      <button class="button is-small is-light is-fullwidth mt-3 preview-toggle" aria-controls="preview-values"
        :aria-expanded="showPreview" @click="showPreview = !showPreview">
        {{ l.tr('属性和技能预览', '能力値と特技', 'Stats and skill preview') }} {{ showPreview ? '▴' : '▾' }}
      </button>
      <div id="preview-values" :class="{ expanded: showPreview }">
        <MemberStats v-model:skill-level="level" v-model:curve="settings.curve" v-model:preview-level="previewLevel"
          :rows="activeRows" :card="preview.card" :data="preview.data" :l="l" />
      </div>
    </aside>

    <div class="panels">
      <div class="panel-card edit-panel">
        <nav class="line edit-tabs" :aria-label="t('编辑数值')">
          <button v-for="tab in tabs" :key="tab.id" :data-group="tab.id" :aria-pressed="group === tab.id" @click="group = tab.id">
            {{ t(tab.name) }}
            <span v-if="tabCount(tab.id)" class="tag is-light"
              :class="(tab.id === 'stats' && invalidCells.size) || changed.some(f => f.group === tab.id && result.invalid.has(f.key)) ? 'is-danger' : 'is-primary'">
              {{ tabCount(tab.id) }}
            </span>
          </button>
        </nav>
        <GrowthEditor v-if="group === 'stats' && cap > 1" v-model="settings" v-model:preview="previewLevel"
          :rows="curves" :defaults="defaults.levels" :invalid="invalidCells" :l="l"
          :base-invalid="fields.some(f => f.group === 'stats' && result.invalid.has(f.key))" />
        <div v-if="group === 'stats' && settings.mode === 'original'" class="edit-context">
          <h2 class="line panel-title mb-1">
            {{ t(top === 1 ? '基础属性' : '觉醒满级') }}
            <span class="tag is-primary is-light">Lv.{{ top }}</span>
          </h2>
          <p v-if="top > 1">{{ l.tr('修改满级数值后，其他等级会按原成长曲线同步变化。', '最大レベルの値を変更すると、元の成長曲線に沿って他のレベルも変わります。', 'Changing the maximum stats shifts all levels along the original growth curve.') }}</p>
        </div>
        <div v-else-if="group === 'skill'" class="edit-context">
          <h2 class="panel-title mb-1">{{ l.skill(card) || t('无技能') }}
            <small v-if="card.sid" class="muted">ID {{ card.sid }}</small>
          </h2>
          <p v-if="card.sid && !visible.length">{{ t(effects[card.effect]) }} · {{ t('该技能没有可编辑的参数。') }}</p>
          <template v-else-if="card.sid">
            <p>{{ t(effects[card.effect]) }} · {{ t(triggers[card.trigger]) }} · {{ l.tr('仅修改所选等级', '選択したレベルのみ変更', 'Only this level changes') }}</p>
            <section v-if="scope.shared" class="scope mt-3">
              <div class="line choices" role="radiogroup" :aria-label="t('修改范围')">
                <b>{{ t('修改范围') }}</b>
                <label>
                  <input v-model="syncSkills" name="skill-scope" type="radio" :value="false" />
                  {{ t('仅当前卡片') }}
                </label>
                <label :class="{ muted: scope.cards.length === 1 }">
                  <input id="syncSkills" v-model="syncSkills" name="skill-scope" type="radio" :value="true"
                    :disabled="scope.cards.length === 1" aria-controls="skill-recipients" />
                  {{ t('同步修改') }} · {{ t('技能 ID') }} {{ card.sid }} · {{ scopeLabel }}
                  <strong v-if="scope.cards.length > 1">({{ l.count(scope.cards.length) }})</strong>
                </label>
              </div>
              <p v-if="scope.cards.length === 1" class="mt-1">{{ t('没有同时满足技能 ID、稀有度和特典身份的其他卡片。') }}</p>
              <div v-else-if="syncSkills" id="skill-recipients" class="mt-2">
                <p class="mb-2">{{ t('仅同步本次修改的技能参数，其他等级和属性保持原值。') }}</p>
                <SkillTargets :cards="scope.cards" :l="l" />
              </div>
            </section>
            <div class="line level-list mt-3" :aria-label="t('技能等级')">
              <button v-for="(_, i) in levels" :key="i" class="button is-small" :class="{
                'is-primary': level === i + 1, boosted: i >= card.skillCap, edited: changed.some(f => f.level === i + 1),
              }" :data-skill="i + 1" :aria-pressed="level === i + 1" @click="level = i + 1">{{ i + 1 }}</button>
            </div>
            <p class="mt-2">Lv.{{ level }} <span v-if="level > card.skillCap" class="tag is-light is-info">{{ t('临时提升') }}</span></p>
          </template>
        </div>
        <div v-else-if="group === 'leader'" class="edit-context">
          <h2 class="panel-title mb-1">{{ l.leaderName(card) || t(card.lead ? '主唱技能' : '无主唱技能') }}
            <small v-if="card.lid" class="muted">ID {{ card.lid }}</small>
          </h2>
          <p v-if="card.lead">{{ l.tr('保留原技能的属性和适用对象。', '元の属性と対象は変わりません。', 'The original attributes and targets stay the same.') }}</p>
        </div>

        <template v-if="visible.length">
          <div class="edit-row row-labels">
            <span>{{ t('参数') }}</span><span>{{ t('原始值') }}</span><span>{{ t('编辑值') }}</span><span>{{ t('变化') }}</span>
          </div>
          <div v-for="field in visible" :key="field.key" class="edit-row" :class="{ modified: field.key in result.changes }">
            <label :for="field.key">
              <span v-if="field.group === 'stats'" class="dot" :class="field.label"></span>{{ parameterName(field) }}
            </label>
            <span class="muted">{{ field.base }}</span>
            <input :id="field.key" class="input" :class="{ 'is-danger': result.invalid.has(field.key) }"
              :value="edits[field.key] ?? field.base" :inputmode="field.decimal ? 'decimal' : 'numeric'" autocomplete="off"
              :aria-invalid="result.invalid.has(field.key)" :aria-describedby="result.invalid.has(field.key) ? field.key + '-error' : undefined"
              @input="edits[field.key] = ($event.target as HTMLInputElement).value" />
            <span class="change" :class="{
              up: result.changes[field.key] > field.base, down: result.changes[field.key] < field.base,
            }">{{ difference(field) }}</span>
            <button class="button is-small is-ghost" :title="t('还原此项')" :aria-label="t('还原此项') + ' ' + label(field)"
              :disabled="!(field.key in edits)" @click="delete edits[field.key]">↶</button>
            <p v-if="result.invalid.has(field.key)" :id="field.key + '-error'" class="help is-danger">{{ errorText(field) }}</p>
          </div>
        </template>
      </div>

      <section v-if="group === 'stats' && growth.length > 1" class="panel-card growth">
        <div class="line mb-3">
          <h2 class="panel-title mb-0">{{ t('成长预览') }}</h2>
          <span v-if="cap > 100" class="tag is-light ml-auto">Lv.101+ · {{ t('突破曲线') }} {{ settings.curve }}</span>
        </div>
        <GrowthChart v-model:preview="previewLevel" :original="originalRows" :rows="activeRows" :l="l"
          :initial="attributes.indexOf(card.color)" />
        <div class="table-container">
          <table class="table is-fullwidth">
            <thead><tr><th>{{ t('等级') }}</th><th v-for="attr in attributes" :key="attr">{{ attr }}</th></tr></thead>
            <tbody>
              <tr v-for="row in growth" :key="row.lv" :class="{ selected: row.lv === previewLevel }">
                <th>Lv.{{ row.lv }}</th>
                <td v-for="(n, i) in row.edited" :key="i" :class="{ up: n > row.original[i], down: n < row.original[i] }">
                  <del v-if="n !== row.original[i]" class="muted">{{ number(row.original[i]) }}</del> {{ number(n) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section v-if="group === 'leader' && card.lead" class="panel-card leader">
        <h3 class="muted">{{ t('原始效果') }}</h3>
        <p>{{ l.leader(card) }}</p>
        <h3 class="mt-4">{{ t('编辑后') }}</h3>
        <p class="mt-1" aria-live="polite">{{ l.leader(preview.card) }}</p>
      </section>
      <p class="muted is-size-7">{{ l.tr('草稿仅保存在当前浏览器，图鉴原值和服务器数据保持不变。', '下書きはこのブラウザにのみ保存されます。図鑑とサーバーのデータは変わりません。', 'Drafts stay in this browser. The catalog and server data remain unchanged.') }}</p>
      <p v-if="storageError" class="notification is-danger is-light" role="alert">
        {{ storageError === 'read' ? l.tr('无法读取草稿，已显示原始数值。', '下書きを読み込めず、元の値を表示しています。', 'Could not read the draft. Showing original values.')
          : storageError === 'sync' ? t('同步失败，请检查草稿是否有变化及浏览器存储空间。')
          : l.tr('草稿保存失败。请检查浏览器存储权限或剩余空间。', '下書きを保存できません。ブラウザの権限と空き容量を確認してください。', 'Save failed. Check storage permissions and available space.') }}
      </p>
    </div>
  </div>

  <footer class="sticky-save-bar line">
    <span class="tag is-light" role="status" :class="invalid ? 'is-danger' : dirty ? 'is-warning' : changeCount ? 'is-success' : ''">
      {{ status }}
    </span>
    <button class="button is-small is-ghost" :disabled="!changeCount" @click="review?.showModal()">
      {{ t('查看改动') }} ({{ changeCount }})
    </button>
    <button class="button is-small is-light ml-auto" :disabled="!changeCount" @click="reset">{{ t('恢复原值') }}</button>
    <button id="saveDraft" class="button is-primary" :disabled="!dirty || invalid" @click="save">
      {{ syncNeeded ? t('同步保存') + ' (' + scope.cards.length + ')' : t('保存草稿') }}
    </button>
  </footer>
  <dialog ref="syncDialog" class="panel-card confirm-sync" aria-labelledby="syncTitle"
    @close="pending = undefined" @click.self="syncDialog?.close()">
    <template v-if="pending">
      <div class="line mb-2">
        <h2 id="syncTitle" class="panel-title mb-0">{{ t('确认同步技能') }} · {{ l.count(pending.cards.length) }}</h2>
        <button class="delete ml-auto" :aria-label="t('关闭')" @click="syncDialog?.close()"></button>
      </div>
      <p class="muted mb-2">{{ l.skill(card) }} · ID {{ card.sid }} · {{ scopeLabel }}</p>
      <SkillTargets :cards="pending.cards" :l="l" :overwrites="pending.overwrites" />
      <p v-if="pending.overwrites.size" class="has-text-danger mt-2">
        {{ t('将覆盖已有修改') }} · {{ l.count(pending.overwrites.size) }}
      </p>
      <div class="sync-fields mt-3">
        <div v-for="f in pending.fields" :key="f.key" class="line">
          <span>{{ label(f) }}</span>
          <b class="ml-auto">{{ saved[f.key] ?? f.base }} → {{ result.changes[f.key] ?? f.base }}</b>
        </div>
      </div>
      <p class="muted mt-3">{{ l.tr('仅同步上列技能参数到本机草稿。其他修改仅保存在当前卡。', '上記の特技項目のみをこの端末の下書きに同期します。ほかの変更は現在のカードだけに保存します。', 'Only the listed skill fields sync to local drafts. Other changes stay on the current card.') }}</p>
      <div class="line mt-4">
        <button class="button is-light ml-auto" @click="syncDialog?.close()">{{ t('取消') }}</button>
        <button id="confirmSync" class="button is-primary" @click="pending && finishSave(pending)">{{ t('同步保存') }}</button>
      </div>
    </template>
  </dialog>
  <dialog ref="review" class="panel-card review" aria-labelledby="reviewTitle" @click.self="review?.close()">
    <div class="line mb-3">
      <h2 id="reviewTitle" class="panel-title mb-0">{{ t('查看改动') }} · No.{{ card.no }}</h2>
      <button class="delete ml-auto" :aria-label="t('关闭')" @click="review?.close()"></button>
    </div>
    <button v-for="f in changed" :key="f.key" class="line review-link" @click="reveal(f)">
      <span>{{ label(f) }}</span>
      <span v-if="result.invalid.has(f.key)" class="ml-auto has-text-danger">{{ t('请检查输入') }}</span>
      <b v-else class="ml-auto">{{ f.base }} → {{ result.changes[f.key] }}</b> ›
    </button>
    <button v-if="layoutChanged" class="line review-link" @click="revealCell()">
      <span>{{ t('关键等级') }}</span>
      <b class="ml-auto">{{ settings.levels.join(' · ') }}</b> ›
    </button>
    <button v-for="cell in cells" :key="cell.key" class="line review-link" @click="revealCell(cell)">
      <span>{{ t(modes[cell.mode]) }} · Lv.{{ cell.lv }} · {{ attributes[cell.col] }}</span>
      <span v-if="cell.value === null" class="ml-auto has-text-danger">{{ t('请检查输入') }}</span>
      <b v-else class="ml-auto">{{ curves[cell.mode === 'custom' ? 'original' : 'custom'][cell.lv - 1][cell.col] }} → {{ cell.value }}</b> ›
    </button>
  </dialog>
</template>

<style scoped>
.member-edit-grid { grid-template-columns: minmax(305px, 30%) minmax(0, 1fr); }
.preview-panel { position: sticky; top: .9rem; }
.preview-toggle { display: none; }
.art-preview { background: linear-gradient(135deg, var(--tint), var(--cream)); border-radius: 12px; padding: .75rem; display: grid; place-items: center; gap: 1rem; }
.art-preview img { height: clamp(195px, 27vh, 290px); aspect-ratio: 512/720; object-fit: contain; border-radius: 9px; box-shadow: var(--shadow); }
.title-row { margin: .75rem 0 .2rem; gap: .35rem; flex-wrap: wrap; }
.panels { display: grid; gap: 1rem; min-width: 0; grid-template-columns: minmax(0, 1fr); }
.edit-panel { padding-top: 0; }
.edit-tabs { gap: 1.6rem; border-bottom: 1px solid var(--border); }
.edit-tabs button { padding: 1.1rem .3rem .9rem; color: var(--ink-soft); font-size: .95rem; font-weight: 700; border-bottom: 3px solid transparent; }
.edit-tabs button[aria-pressed=true] { border-color: var(--smile); color: #c3276c; }
.edit-tabs .tag { font-size: .72rem; height: 1.4em; vertical-align: middle; }
.edit-context { padding-block: 1.15rem; }
.edit-context p, .edit-context small { color: var(--ink-soft); font-size: .82rem; font-weight: 400; }
.level-list { flex-wrap: wrap; gap: .35rem; }
.scope { background: var(--cream); border: 1px solid var(--border); border-radius: .65rem; padding: .8rem; }
.choices { flex-wrap: wrap; gap: .5rem 1.2rem; font-size: .85rem; }
.choices label { display: inline-flex; flex-wrap: wrap; align-items: center; gap: .38rem; cursor: pointer; }
.choices label:has(:checked), .choices strong { color: #b72462; }
.choices label:has(:disabled) { cursor: default; }
.confirm-sync { width: min(95vw, 720px); font-size: .86rem; }
.sync-fields { max-height: 18vh; overflow-y: auto; }
.sync-fields .line { padding: .42rem; border-bottom: 1px solid var(--border); }
.sync-fields b { white-space: nowrap; }
.level-list button { min-width: 2rem; padding-inline: .4rem; }
.level-list .edited::after { content: ''; position: absolute; width: 7px; height: 7px; border-radius: 50%; right: -3px; top: -3px; background: var(--cool); }
.edit-row { display: grid; grid-template-columns: 1.35fr 1fr 1.35fr .9fr 2rem; gap: .25rem .85rem; align-items: center; padding: .7rem 1rem; font-size: .9rem; overflow-wrap: anywhere; }
.edit-row + .edit-row { border-top: 1px solid var(--border); }
.edit-row.modified { background: #fff9fc; }
.edit-row label { font-weight: 600; }
.edit-row .input { font-size: .95rem; font-weight: 600; }
.edit-row.modified .input { border-color: var(--brand); }
.edit-row .button { color: #b72462; font-size: 1.1rem; padding: .1rem; height: 2rem; }
.edit-row .help { grid-column: 3 / -1; }
.row-labels { border-radius: 9px 9px 0 0; color: var(--ink-soft); background: var(--cream); font-size: .8rem; }
.dot { display: inline-block; height: .65rem; width: .65rem; margin-right: .55rem; background: var(--accent, #9360db); border-radius: 50%; }
.change { font-weight: 600; color: var(--ink-soft); }
.up { color: #0a8150; }
.down { color: #c7385d; }
.growth tr.selected { background: #fff7fb; }
.growth table { font-size: .86rem; table-layout: fixed; }
.growth :is(th,td) { text-align: right; border-color: var(--border); padding: .48rem .6rem; vertical-align: middle; overflow-wrap: anywhere; }
.growth th:first-child { width: 17%; text-align: left; white-space: nowrap; }
.growth th:nth-child(2) { width: 11%; }
.growth thead th { background: var(--cream); font-size: .78rem; color: var(--ink-soft); }
.growth del { display: inline-block; font-size: .73rem; margin-right: .2rem; }
.leader h3 { font-size: .83rem; font-weight: 600; }
.leader p:last-child { background: var(--smile-soft); border-radius: .55rem; padding: .75rem; }
.review { width: min(95vw, 530px); }
.review-link { overflow-wrap: anywhere; width: 100%; text-align: left; border-top: 1px solid var(--border); padding: .85rem .45rem; font-size: .88rem; color: var(--ink); }
.review-link:hover { background: var(--cream); }
.sticky-save-bar { flex-wrap: wrap; }
@media (max-width: 1023px) {
  .member-edit-grid { grid-template-columns: minmax(260px, 33%) minmax(0,1fr); }
  .panel-card { padding: .95rem; }
  .edit-panel { padding-top: 0; }
  .edit-row { padding-inline: .4rem; gap: .35rem; }
}
@media (max-width: 820px) {
  .member-edit-grid { grid-template-columns: minmax(0, 1fr); }
  .preview-panel { position: static; }
  .preview-toggle { display: flex; }
  #preview-values:not(.expanded) { display: none; }
  .card-summary { display: grid; grid-template-columns: 100px minmax(0,1fr); align-items: center; gap: .85rem; }
  .art-preview { padding: .4rem; }
  .art-preview img { height: 118px; }
  .title-row { margin-top: 0; }
  .preview-panel :deep(#statBlock), .preview-panel :deep(#skillBlock) { margin-top: .7rem; padding-top: .65rem; }
}
@media (max-width: 600px) {
  .edit-tabs { gap: .45rem; justify-content: space-between; }
  .edit-tabs button { font-size: .81rem; padding-inline: .05rem; }
  .edit-row { padding: .6rem .1rem; grid-template-columns: 1.15fr .8fr 1.2fr .65fr 1.25rem; font-size: .77rem; gap: .25rem; }
  .edit-row .input { padding-inline: .38rem; font-size: .84rem; }
  .edit-row .help { grid-column: 1 / -1; }
  .dot { width: .45rem; height: .45rem; margin-right: .25rem; }
  .growth :is(th,td) { padding: .4rem .22rem; font-size: .76rem; }
  .growth del { display: block; margin-right: 0; font-size: .66rem; }
  .sticky-save-bar { padding: .6rem; gap: .3rem; }
  .sticky-save-bar .button { font-size: .77rem; padding-inline: .6rem; }
}
@media (max-width: 420px) {
  .sticky-save-bar { display: grid; grid-template-columns: auto 1fr auto; gap: .3rem .45rem; }
  .sticky-save-bar [role=status] { grid-column: 1 / 3; justify-self: start; }
  .sticky-save-bar .is-ghost { grid-column: 3; justify-self: end; }
  .sticky-save-bar #saveDraft { grid-column: 2 / 4; }
}
</style>
