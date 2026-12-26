<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { ApiError } from '../api/client'
import { cardPreview } from '../api/catalog'
import {
  loadOverride, memberDestination, readOverrideSnapshot, saveOverride, writableSnapshot,
  type MemberOverride, type OverrideReadSnapshot, type OverrideSnapshot,
} from '../api/members'
import { staleRevision, validRevision } from '../api/overlays'
import { cardLevelCap, effects, number, statsAt, triggers, type Card, type Catalog } from './catalog'
import {
  attributes, changedSkillFields, draftKey, editableFields, evaluateEdits, previewEdits, skillScope,
  type Changes, type Field, type Group,
} from './editor'
import { forgetDetail, loadPeerDetails, loadTemplate } from './loaders'
import type { MemberIndex } from './search'
import type { MemberText } from './text'
import { buildGrowth, cellEdits, defaultGrowth, modes, restoreGrowth, type CellEdit } from './growth'
import GrowthEditor from './GrowthEditor.vue'
import GrowthChart from './GrowthChart.vue'
import MemberAvatar from './MemberAvatar.vue'
import MemberStats from './MemberStats.vue'
import MemberFields from './MemberFields.vue'
import SkillTargets from './SkillTargets.vue'
import SkillTypeDialog from './SkillTypeDialog.vue'
import SkillComparison from './SkillComparison.vue'
import { canChoose, createLibrary, isSkill, typeLabel } from './skillTemplates'

const props = defineProps<{
  card: Card; data: Catalog; l: MemberText; index?: MemberIndex; initialSnapshot?: OverrideReadSnapshot
}>()
// The router keys this component by path. Each unit owns a fresh edit session.
const { card, data } = props
const t = (key: string) => props.l.t(key)
const library = createLibrary(data)
const originalSid = card.sid ?? 0
const savedSid = ref(originalSid)
const templateSid = ref(originalSid)
const typeDialog = ref(false)
const skillModel = computed(() => library.resolve(card,templateSid.value))
const unit = computed(() => skillModel.value.card)
const source = computed(() => library.skills.get(templateSid.value))
const fields = computed(() => editableFields(unit.value,skillModel.value.data))
const typeEdited = computed(() => templateSid.value !== originalSid)
const typeDirty = computed(() => templateSid.value !== savedSid.value)
const typeTitle = computed(() => props.l.tr('技能类型','特技タイプ','Skill type'))
const typeLabelFor = (sid:number) => typeLabel(library.resolve(card,sid).card,props.l) + (sid?' · ID '+sid:'')
const remembered = new Map<number,Record<string,string>>()
const tabs: { id: Group; name: string }[] = [
  { id: 'stats', name: '基础属性' }, { id: 'skill', name: '卡片技能' }, { id: 'leader', name: '主唱技能' },
]
const group = ref<Group>('stats')
const level = ref(1)
const showPreview = ref(false)
const levels = computed(() => data.skillLevels[templateSid.value] ?? [])
const top = card.stats[card.stats.length - 1][0]
const cap = cardLevelCap(card, data)
const presets = card.stats.map(row => row[0])
const defaults = defaultGrowth(presets, cap)
const settings = ref(defaultGrowth(presets, cap))
const previewLevel = ref(top)
const rank = ref(card.rank === 2 ? 1 : 0)
const artFailed = ref(false)
const artPreview = computed(() => cardPreview(card, rank.value ? 'rank_max' : 'normal', 'medium'))
watch(rank, () => { artFailed.value = false })
const review = ref<HTMLDialogElement>()
const peerIds = ref<number[]>(props.initialSnapshot?.original_peer_ids ?? [])
const scope = computed(() => skillScope(card, data, peerIds.value))
const scopeLabel = computed(() => card.rarity + ' · ' + t(scope.value.promo ? '特典卡' : '非特典卡'))
const syncSkills = ref(false)
const syncDialog = ref<HTMLDialogElement>()
type Plan = ReturnType<typeof library.prepare>
const pending = shallowRef<Plan>()
const replacedCards = computed(() => {
  const batch = pending.value
  return batch?.cards.filter(c => batch.replace.has(c.id)).map(c => 'No.'+c.no).join('、')
})
const savedCount = ref(0)
const storageError = ref<'read' | 'write' | 'sync'>()
const saved = ref<Changes>({})
const cleared = ref(false)
const localRaw = ref<string | null>(null)
const draftVersionKey = (id: number) => draftKey(id) + '.revision'
const draftRevision = ref<number | null>(null)
const repository = shallowRef<OverrideSnapshot>()
const loading = ref(false)
const publishing = ref(false)
const repositoryError = ref('')
const conflict = ref(false)
const fromRepository = ref(false)
const confirmRepository = ref(false)
const success = ref('')
const remoteRecord = computed(() => {
  const record = repository.value?.record
  return record ? JSON.stringify(record) : null
})
try {
  localRaw.value = localStorage.getItem(draftKey(card.id))
  const revisionText = localStorage.getItem(draftVersionKey(card.id))
  const revision = revisionText === null ? null : Number(revisionText)
  draftRevision.value = validRevision(revision) ? revision : null
  const record = library.decode(card,localRaw.value)
  settings.value = restoreGrowth(record.growth, settings.value)
  savedSid.value = templateSid.value = record.sid
  saved.value = record.changes
} catch { storageError.value = 'read' }
const edits = ref<Record<string, string>>(Object.fromEntries(Object.entries(saved.value).map(([key, n]) => [key, String(n)])))
function changeSkill(sid:number) {
  typeDialog.value=false
  if(templateSid.value===sid)return
  const rows=Object.entries(edits.value)
  remembered.set(templateSid.value,Object.fromEntries(rows.filter(([k])=>isSkill(k))))
  edits.value={...Object.fromEntries(rows.filter(([k])=>!isSkill(k))),...remembered.get(sid)}
  templateSid.value=sid
  level.value=Math.max(1,Math.min(level.value,levels.value.length))
  syncSkills.value=false
  savedCount.value=0
}
const result = computed(() => evaluateEdits(fields.value, edits.value))
const syncNeeded = computed(() => {
  if (!syncSkills.value || scope.value.cards.length < 2 || storageError.value === 'read') return false
  const local = library.decode(card, localRaw.value)
  return local.sid !== templateSid.value || changedSkillFields(fields.value, local.changes, result.value.changes).length > 0
})
const changed = computed(() => fields.value.filter(f => result.value.invalid.has(f.key) || f.key in result.value.changes))
const cells = computed(() => cellEdits(settings.value))
const invalidCells = computed(() => new Set(cells.value.filter(c => c.value === null).map(c => c.key)))
const invalid = computed(() => !!result.value.invalid.size || !!invalidCells.value.size)
const layoutChanged = computed(() => settings.value.levels.join() !== defaults.levels.join())
const growthCount = computed(() => cells.value.length + Number(layoutChanged.value))
const changeCount = computed(() => changed.value.length + growthCount.value + Number(typeEdited.value||typeDirty.value))
const draftGrowth = computed(() => growthCount.value || changed.value.some(f => f.group === 'stats') ? settings.value : undefined)
const growthSnapshot = computed(() => JSON.stringify(draftGrowth.value))
const savedGrowth = ref(growthSnapshot.value)
const dirty = computed(() => invalid.value || typeDirty.value || growthSnapshot.value !== savedGrowth.value
  || fields.value.some(f => result.value.changes[f.key] !== saved.value[f.key]))
function signature(raw: string | null) {
  if (!raw) return ''
  return JSON.stringify(JSON.parse(raw), (_, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)
}
const encoded = computed(() => library.encode(card, templateSid.value, result.value.changes, draftGrowth.value))
const remoteDirty = computed(() => !!repository.value && signature(encoded.value) !== signature(remoteRecord.value))
const hasLocal = computed(() => !!localRaw.value && storageError.value !== 'read')
const localDirty = computed(() => storageError.value !== 'read' && signature(encoded.value) !== signature(localRaw.value))
const reviewFields = computed(() => {
  const plan = pending.value
  if (!plan) return []
  if (!confirmRepository.value) return plan.fields
  return [...fields.value.filter(f => f.group !== 'skill'
    && plan.saved.changes[f.key] !== result.value.changes[f.key]), ...plan.fields]
})
const growthReview = computed(() => {
  const plan = pending.value
  if (!plan || !confirmRepository.value) return []
  const before = restoreGrowth(plan.saved.growth, defaults)
  const after = draftGrowth.value ?? defaults
  const lines: string[] = []
  if (before.mode !== after.mode) lines.push(t(modes[before.mode]) + ' → ' + t(modes[after.mode]))
  if (before.curve !== after.curve) lines.push(t('突破曲线') + ' ' + before.curve + ' → ' + after.curve)
  if (before.levels.join() !== after.levels.join()) lines.push(t('关键等级') + ' ' + before.levels.join(' / ') + ' → ' + after.levels.join(' / '))
  const cells = new Map([...cellEdits(before), ...cellEdits(after)].map(cell => [cell.key, cell]))
  for (const [key, cell] of cells) {
    const from = before.edits[key], to = after.edits[key]
    if (from !== to) lines.push(t(modes[cell.mode]) + ' Lv.' + cell.lv + ' · ' + attributes[cell.col] + '　' +
      (from ?? '—') + ' → ' + (to ?? '—'))
  }
  return lines
})
const preview = computed(() => previewEdits(unit.value, skillModel.value.data, result.value.changes))
const visible = computed(() => group.value === 'stats' && settings.value.mode !== 'original' ? []
  : fields.value.filter(f => f.group === group.value && (!f.level || f.level === level.value)))
const rowsFor = (unit: Card) => Array.from({ length: cap }, (_, i) => statsAt(unit, data, i + 1, settings.value.curve)!)
const originalRows = computed(() => rowsFor(card))
const curves = computed(() => buildGrowth(rowsFor(preview.value.card), settings.value.levels, cells.value))
const activeRows = computed(() => curves.value[settings.value.mode])
const growth = computed(() => [...new Set([...defaults.levels, previewLevel.value])].sort((a, b) => a - b)
  .map(lv => ({ lv, original: originalRows.value[lv - 1], edited: activeRows.value[lv - 1] })))
function tabCount(id: Group) {
  return changed.value.filter(f => f.group === id).length + (id === 'stats' ? growthCount.value : 0)
    + Number(id==='skill'&&(typeEdited.value||typeDirty.value))
}
const status = computed(() => {
  if (invalid.value) return t('请检查输入')
  if (dirty.value) return t('有未保存的更改')
  if (fromRepository.value && remoteDirty.value) return props.l.tr('请核对已保存值','保存値の確認','Review repository values')
  if (fromRepository.value) return remoteRecord.value ? props.l.tr('已保存配置','リポジトリ設定','Repository settings') : t('主数据 59.4')
  if (savedCount.value) return t('已保存至本机') + ' · ' + props.l.count(savedCount.value)
  if (cleared.value) return t('已恢复原值')
  return changeCount.value ? t('已保存至本机') : t('主数据 59.4')
})

function parameterName(f: Field) {
  return t(f.label) + (f.unit ? ' (' + t(f.unit) + ')' : '')
}
function label(f: Field) {
  return (f.level ? 'Lv.' + f.level + ' · ' : '') + parameterName(f)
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
    remembered.clear()
    templateSid.value=originalSid
    level.value=1
    edits.value = {}
    syncSkills.value = false
    savedCount.value = 0
    settings.value = defaultGrowth(presets, cap)
    previewLevel.value = top
  }
}
function loadRecord(raw: string | null, remote: boolean) {
  if (dirty.value && !confirmLeave()) return
  const record = library.decode(card, raw)
  const growth = restoreGrowth(record.growth, defaultGrowth(presets, cap))
  remembered.clear()
  templateSid.value = savedSid.value = record.sid
  edits.value = Object.fromEntries(Object.entries(record.changes).map(([key, n]) => [key, String(n)]))
  saved.value = record.changes
  settings.value = growth
  savedGrowth.value = growthSnapshot.value
  level.value = Math.min(level.value, levels.value.length || 1)
  syncSkills.value = false
  savedCount.value = 0
  cleared.value = false
  fromRepository.value = remote
}
function describeError(error: unknown) {
  const current = staleRevision(error)
  if (current !== null) {
    conflict.value = true
    return `版本冲突：编辑基准 ${repository.value?.revision ?? '未知'}，当前版本 ${current}。输入已保留，请刷新并核对后再保存。`
  }
  return error instanceof Error ? error.message : t('请检查输入')
}
async function applySnapshot(snapshot: OverrideReadSnapshot, initial: boolean) {
  const revision = writableSnapshot(snapshot)
  const raw = snapshot.record
  if (raw?.skillTemplate?.sid && props.index && !data.skillLevels[raw.skillTemplate.sid]?.length) {
    await loadTemplate(props.index, raw.skillTemplate.sid)
    library.refresh()
  }
  const record = library.decode(card, raw ? JSON.stringify(raw) : null)
  restoreGrowth(record.growth, defaultGrowth(presets, cap))
  const follow = initial ? raw || !localRaw.value : fromRepository.value && !conflict.value
  repository.value = { ...snapshot, ...revision }
  if (initial && localRaw.value) {
    conflict.value = draftRevision.value === null || draftRevision.value !== snapshot.revision
    if (conflict.value) repositoryError.value = `本机草稿基准 ${draftRevision.value ?? '未知'}，当前版本 ${snapshot.revision}。请刷新并复核后保存。`
  } else {
    draftRevision.value = snapshot.revision
    conflict.value = false
  }
  if (follow && !conflict.value && !dirty.value && !savedCount.value && !typeDialog.value && !pending.value) {
    loadRecord(remoteRecord.value, true)
  }
}
async function applyInitialSnapshot(snapshot: OverrideReadSnapshot) {
  try {
    await applySnapshot(snapshot, true)
  } catch (error) {
    repository.value = undefined
    repositoryError.value = describeError(error)
  }
}
async function refresh(initial = false) {
  if (!initial && conflict.value && !window.confirm('保留当前输入并载入最新覆盖版本？请重新核对后再保存。')) return
  loading.value = true
  repositoryError.value = ''
  success.value = ''
  try {
    const snapshot = await readOverrideSnapshot(card.id)
    if (props.index && snapshot.original_peer_ids.length) {
      await loadPeerDetails(props.index, [card.id, ...snapshot.original_peer_ids], {
        storage: typeof localStorage !== 'undefined' ? localStorage : undefined,
        draftKey,
        extraSids: snapshot.record?.skillTemplate?.sid ? [snapshot.record.skillTemplate.sid] : [],
      })
      library.refresh()
    }
    peerIds.value = snapshot.original_peer_ids
    if (scope.value.cards.length < 2) syncSkills.value = false
    await applySnapshot(snapshot, initial)
  } catch (error) {
    repository.value = undefined
    repositoryError.value = describeError(error)
  } finally { loading.value = false }
}
async function reviewRepository() {
  if (!repository.value || conflict.value || invalid.value || !remoteDirty.value || publishing.value) return
  loading.value = true
  repositoryError.value = ''
  try {
    const entries: Record<string, MemberOverride> = {}
    if (repository.value.record) entries[card.id] = repository.value.record
    if (syncSkills.value && scope.value.cards.length > 1) {
      const peers = await Promise.all(
        scope.value.cards.filter(r => r.id !== card.id).map(r => loadOverride(r.id))
      )
      for (const peer of peers) {
        if (peer.revision !== repository.value.revision) {
          conflict.value = true
          repositoryError.value = `同组数据版本已变化：编辑基准 ${repository.value.revision}，当前版本 ${peer.revision}。请刷新并核对。`
          return
        }
        if (peer.record) entries[peer.record.unitId] = peer.record
      }
      if (props.index) {
        const missingSids = [...new Set(Object.values(entries)
          .map(e => e.skillTemplate?.sid)
          .filter((s): s is number => !!s && !data.skillLevels[s]?.length))]
        if (missingSids.length) {
          await Promise.all(missingSids.map(s => loadTemplate(props.index!, s)))
          library.refresh()
        }
      }
    }
    const snapshot = new Map<string, string>()
    for (const r of scope.value.cards) {
      if (entries[r.id]) snapshot.set(draftKey(r.id), JSON.stringify(entries[r.id]))
    }
    const storage = {
      getItem: (key: string) => snapshot.get(key) ?? null,
      setItem: (key: string, value: string) => { snapshot.set(key, value) },
      removeItem: (key: string) => { snapshot.delete(key) },
    }
    const plan = (sync: boolean) => library.prepare(storage, card, remoteRecord.value, templateSid.value,
      result.value.changes, draftGrowth.value, sync, peerIds.value)
    const single = plan(false)
    pending.value = syncSkills.value && (single.typeChanged || single.fields.length) ? plan(true) : single
    confirmRepository.value = true
    syncDialog.value?.showModal()
  } catch (error) { repositoryError.value = describeError(error) }
  finally { loading.value = false }
}
async function publish(plan: Plan) {
  if (!repository.value || publishing.value || !confirmRepository.value || pending.value !== plan) return
  publishing.value = true
  repositoryError.value = ''
  success.value = ''
  try {
    const record = plan.source ? JSON.parse(plan.source) : { unitId: card.id, changes: {} }
    const ids = plan.cards.length > 1 ? plan.cards.map(c => c.id) : []
    if (!validRevision(draftRevision.value)) throw Error('缺少草稿版本，请刷新并复核。')
    const next = await saveOverride(draftRevision.value, record, ids)
    if (props.index) forgetDetail(props.index, card.id)
    repository.value = { ...next, original_peer_ids: peerIds.value }
    draftRevision.value = next.revision
    savedSid.value = templateSid.value
    saved.value = { ...result.value.changes }
    savedGrowth.value = growthSnapshot.value
    fromRepository.value = true
    syncSkills.value = false
    remembered.clear()
    success.value = '覆盖配置已保存为待应用变更 · 版本 ' + next.revision
  } catch (error) { repositoryError.value = describeError(error) }
  finally {
    publishing.value = false
    syncDialog.value?.close()
  }
}
function prepare(sync:boolean) {
  return library.prepare(localStorage,card,localRaw.value,templateSid.value,result.value.changes,draftGrowth.value,sync,peerIds.value)
}
function save() {
  if (!localDirty.value || invalid.value) return
  confirmRepository.value = false
  if (syncNeeded.value) {
    try {
      pending.value = prepare(true)
      syncDialog.value?.showModal()
    } catch { storageError.value = 'sync' }
    return
  }
  finishSave()
}
function finishSave(plan?: Plan) {
  try {
    const batch = plan ?? prepare(false)
    const previousDrafts = new Map(batch.cards.map(c => [c.id, localStorage.getItem(draftKey(c.id))]))
    batch.apply()
    for (const target of batch.cards) {
      const key = draftVersionKey(target.id)
      if (!localStorage.getItem(draftKey(target.id))) localStorage.removeItem(key)
      else if (target.id === card.id || !previousDrafts.get(target.id)) {
        if (validRevision(draftRevision.value)) localStorage.setItem(key, String(draftRevision.value))
        else localStorage.removeItem(key)
      }
    }
    localRaw.value = batch.source
    fromRepository.value = false
    savedSid.value = templateSid.value
    remembered.clear()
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
  if (publishing.value) return false
  return !dirty.value || window.confirm(t('当前有未保存的修改，确定离开吗？'))
}
function beforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value || publishing.value) {
    event.preventDefault()
    event.returnValue = ''
  }
}
onBeforeRouteLeave(confirmLeave)
onBeforeRouteUpdate((to, from) => to.path === from.path || confirmLeave())
onMounted(() => {
  window.addEventListener('beforeunload', beforeUnload)
  if (props.initialSnapshot) void applyInitialSnapshot(props.initialSnapshot)
  else void refresh(true)
})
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
          <img v-if="!artFailed && artPreview" :key="rank" :src="artPreview"
            :alt="l.name(card)" @error="artFailed = true" />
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
          <div class="line skill-heading mb-2">
            <h2 class="panel-title mb-0">{{ l.skill(unit) || t('无技能') }}
              <small v-if="unit.sid" class="muted">ID {{ unit.sid }}</small>
            </h2>
            <button v-if="canChoose(card)" id="changeSkillType" class="button is-small ml-auto" @click="typeDialog=true">
              {{ l.tr('更改技能类型','特技タイプを変更','Change skill type') }}
            </button>
          </div>
          <div v-if="unit.sid || typeEdited" class="line skill-type">
            <span class="tag is-light is-primary">{{t(effects[unit.effect])}}</span>
            <span v-if="unit.trigger" class="tag is-light">{{t(triggers[unit.trigger])}}{{unit.trigger===3?' (NOTE)':''}}</span>
            <small v-if="typeEdited && source">{{l.tr('参数模板','参照元','Template')}} · No.{{source.no}} · ID {{templateSid}}</small>
            <button v-if="typeEdited" id="restoreSkill" class="button is-small is-ghost" @click="changeSkill(originalSid)">
              {{l.tr('恢复原技能','元の特技に戻す','Restore original skill')}}
            </button>
          </div>
          <p v-if="unit.sid && !visible.length" class="mt-2">{{ t('该技能没有可编辑的参数。') }}</p>
          <template v-if="visible.length || scope.shared">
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
                  {{ t('同步修改') }} · {{typeEdited?l.tr('原技能 ID','元の特技 ID','Original skill ID'):t('技能 ID')}} {{ card.sid }} · {{ scopeLabel }}
                  <strong v-if="scope.cards.length > 1">({{ l.count(scope.cards.length) }})</strong>
                </label>
              </div>
              <p v-if="scope.cards.length === 1" class="mt-1">{{ t('没有同时满足技能 ID、稀有度和特典身份的其他卡片。') }}</p>
              <div v-else-if="syncSkills" id="skill-recipients" class="mt-2">
                <p class="mb-2">{{typeEdited||typeDirty?l.tr('技能模板不同的卡将替换整套技能参数，保存前可查看影响范围。','参照元が異なるカードは特技全体を変更します。','Cards with a different template will receive all skill levels.'):t('仅同步本次修改的技能参数，其他等级和属性保持原值。')}}</p>
                <SkillTargets :cards="scope.cards" :l="l" />
              </div>
            </section>
            <div v-if="visible.length" class="line level-list mt-3" :aria-label="t('技能等级')">
              <button v-for="(_, i) in levels" :key="i" class="button is-small" :class="{
                'is-primary': level === i + 1, boosted: i >= unit.skillCap, edited: changed.some(f => f.level === i + 1),
              }" :data-skill="i + 1" :aria-pressed="level === i + 1" @click="level = i + 1">{{ i + 1 }}</button>
            </div>
            <p v-if="visible.length" class="mt-2">Lv.{{ level }} · {{l.tr('仅修改所选等级','選択したレベルのみ変更','Only this level changes')}} <span v-if="level > unit.skillCap" class="tag is-light is-info">{{ t('临时提升') }}</span></p>
          </template>
        </div>
        <div v-else-if="group === 'leader'" class="edit-context">
          <h2 class="panel-title mb-1">{{ l.leaderName(card) || t(card.lead ? '主唱技能' : '无主唱技能') }}
            <small v-if="card.lid" class="muted">ID {{ card.lid }}</small>
          </h2>
          <p v-if="card.lead">{{ l.tr('保留原技能的属性和适用对象。', '元の属性と対象は変わりません。', 'The original attributes and targets stay the same.') }}</p>
        </div>

        <MemberFields v-if="visible.length" v-model="edits" :visible="visible" :l="l" :result="result"
          :baseline="group==='skill' && typeEdited ? l.tr('模板值','参照値','Template') : t('原始值')" />
        <SkillComparison v-if="group==='skill' && typeEdited" :card="card" :data="data" :l="l"
          :edited="unit" :template-id="templateSid" :level="level" :fields="visible"
          :changes="result.changes" :invalid="result.invalid" />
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
      <section class="panel-card repository" id="memberOverrides" :aria-busy="loading || publishing">
        <div class="line">
          <b>{{l.tr('覆盖配置','上書き設定','Overrides')}}</b>
          <span v-if="repository" class="tag is-light">{{repository.revision}}</span>
          <span v-if="repository" class="muted">{{remoteRecord ? l.tr('已配置','設定済み','Configured') : l.tr('原版','オリジナル','Original')}}</span>
          <button id="refreshOverrides" class="button is-small is-light ml-auto" :disabled="loading || publishing" @click="refresh()">
            {{l.tr('刷新版本','更新','Refresh')}}</button>
        </div>
        <p class="muted mt-2">{{l.tr('草稿保存在本机。覆盖配置保存在服务端，应用后生效。','下書きは端末内に、上書き設定はサーバーに保存されます。','Drafts stay on this device. Saved overrides take effect after Apply.')}}</p>
        <div class="line mt-2" v-if="repository && (remoteDirty || (hasLocal && localDirty))">
          <button v-if="remoteDirty" class="button is-small is-light" id="loadRepository" @click="loadRecord(remoteRecord,true)">
            {{l.tr('载入已保存值','保存済み設定を読む','Load repository values')}}</button>
          <button v-if="hasLocal && localDirty" class="button is-small is-light" id="loadLocal" @click="loadRecord(localRaw,false)">
            {{l.tr('载入本地草稿','下書きを読む','Load local draft')}}</button>
        </div>
        <p v-if="success && !remoteDirty" class="has-text-success mt-2" role="status">{{success}}</p>
        <p v-if="repositoryError" class="has-text-danger mt-2" role="alert">{{repositoryError}}</p>
      </section>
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
    <button id="saveDraft" class="button is-light" :disabled="!localDirty || invalid || publishing" @click="save">
      {{ syncNeeded ? l.tr('同步草稿','下書き同期','Sync drafts') + ' (' + scope.cards.length + ')' : t('保存草稿') }}
    </button>
    <button id="saveOverrides" class="button is-primary" :disabled="!remoteDirty || invalid || loading || publishing || conflict"
      @click="reviewRepository">{{ l.tr('保存覆盖配置','上書き保存','Save overrides') }}</button>
  </footer>
  <SkillTypeDialog v-if="typeDialog" :l="l" :data="data" :card="card" :current="templateSid" :library="library" :index="index"
    @cancel="typeDialog=false" @apply="changeSkill"/>
  <dialog ref="syncDialog" class="panel-card confirm-sync" aria-labelledby="syncTitle"
    @close="pending = undefined" @cancel="publishing && $event.preventDefault()" @click.self="!publishing && syncDialog?.close()">
    <template v-if="pending">
      <div class="line mb-2">
        <h2 id="syncTitle" class="panel-title mb-0">{{ confirmRepository ? l.tr('确认保存覆盖配置','上書きを確認','Confirm overrides') : t('确认同步技能') }} · {{ l.count(pending.cards.length) }}</h2>
        <button class="delete ml-auto" :disabled="publishing" :aria-label="t('关闭')" @click="syncDialog?.close()"></button>
      </div>
      <p class="muted mb-2">{{ l.skill(card) || t('无技能') }} · ID {{ card.sid ?? '—' }} · {{ scopeLabel }}</p>
      <div v-if="confirmRepository" class="repository-note">
        <b class="member-destination">{{memberDestination(repository)}}</b>
        <p>{{pending.source ? l.tr('更新本卡完整配置，保留其他卡独立属性。','この部員の設定を更新します。','Replace this card’s configuration.') : l.tr('移除此卡的覆盖配置，恢复原版。','設定を削除して元に戻します。','Remove this override and restore original values.')}}</p>
        <p>{{l.tr('保存后需在顶部应用变更，不会直接修改玩家数据库。','保存後に変更を適用してください。','Apply the saved changes from the status bar.')}}</p>
      </div>
      <SkillTargets :cards="pending.cards" :l="l" :overwrites="pending.overwrites" />
      <p v-if="pending.overwrites.size" class="has-text-danger mt-2">
        {{ t('将覆盖已有修改') }} · {{ l.count(pending.overwrites.size) }}
      </p>
      <div v-if="pending.typeChanged||pending.replace.size" class="type-summary mt-3">
        <b>{{typeTitle}} · {{typeLabelFor(templateSid)}}</b>
        <p v-if="pending.typeChanged">{{typeLabelFor(pending.saved.sid)}} → {{typeLabelFor(templateSid)}}</p>
        <p>{{l.tr('整套替换技能的其他卡片','特技全体を入れ替えるほかのカード','Other cards receiving the entire skill')}} · {{l.count(pending.replace.size)}}</p>
        <p v-if="pending.replace.size">{{replacedCards}}</p>
      </div>
      <div class="sync-fields mt-3">
        <div v-for="f in reviewFields" :key="f.key" class="line">
          <span>{{ label(f) }}</span>
          <b class="ml-auto">{{ pending.typeChanged && f.group==='skill' ? f.base : pending.saved.changes[f.key] ?? f.base }} → {{ result.changes[f.key] ?? f.base }}</b>
        </div>
        <p v-for="line in growthReview" :key="line" class="line">{{line}}</p>
      </div>
      <p v-if="pending.cards.length>1" class="muted mt-3">{{ l.tr('模板不同的卡会替换所有等级的技能参数，模板相同的卡只同步本次修改项。其他修改仅保存在当前卡。', '参照元が異なる場合は全レベル、同じ場合は変更項目のみ同期します。その他の変更は現在のカードのみです。', 'Different templates replace all skill levels. Matching templates sync only changed fields. Other edits stay on this card.') }}</p>
      <div class="line mt-4">
        <button class="button is-light ml-auto" :disabled="publishing" @click="syncDialog?.close()">{{ t('取消') }}</button>
        <button v-if="confirmRepository" id="confirmOverride" class="button is-primary" :class="{'is-loading':publishing}"
          :disabled="publishing" @click="pending && publish(pending)">{{l.tr('确认提交','確定','Commit')}}</button>
        <button v-else id="confirmSync" class="button is-primary" @click="pending && finishSave(pending)">{{ t('同步保存') }}</button>
      </div>
    </template>
  </dialog>
  <dialog ref="review" class="panel-card review" aria-labelledby="reviewTitle" @click.self="review?.close()">
    <div class="line mb-3">
      <h2 id="reviewTitle" class="panel-title mb-0">{{ t('查看改动') }} · No.{{ card.no }}</h2>
      <button class="delete ml-auto" :aria-label="t('关闭')" @click="review?.close()"></button>
    </div>
    <button v-if="typeEdited||typeDirty" class="review-link" id="skillTypeDiff" @click="review?.close();group='skill';typeDialog=true">
      <strong>{{typeTitle}} · {{l.tr('参数模板','参照元','Template')}}</strong>
      <div>{{typeLabelFor(typeDirty?savedSid:originalSid)}} → {{typeLabelFor(templateSid)}} ›</div>
    </button>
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
.skill-heading, .skill-type { flex-wrap: wrap; gap: .45rem; }
.skill-heading h2 { overflow-wrap: anywhere; }
#changeSkillType { border-color: #f2a1c4; color: #b72462; background: #fff6fa; font-weight: 650; }
#changeSkillType:hover { background: #ffe6f2; }
.type-summary { background: var(--cream); border: 1px solid var(--border); padding: .8rem; border-radius: .6rem; overflow-wrap: anywhere; }
#skillTypeDiff div { margin-top: .35rem; color: #b72462; }
.skill-type .is-ghost { height: 1.5rem; padding-inline: 0; }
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
.repository, .repository-note { font-size: .83rem; overflow-wrap: anywhere; }
.repository .line { flex-wrap: wrap; gap: .45rem; }
.repository-note { padding: .75rem; background: var(--cream); margin-bottom: .8rem; border-radius: .65rem; }
@media (max-width: 1023px) {
  .member-edit-grid { grid-template-columns: minmax(260px, 33%) minmax(0,1fr); }
  .panel-card { padding: .95rem; }
  .edit-panel { padding-top: 0; }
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
  .growth :is(th,td) { padding: .4rem .22rem; font-size: .76rem; }
  .growth del { display: block; margin-right: 0; font-size: .66rem; }
  .sticky-save-bar { padding: .6rem; gap: .3rem; }
  .sticky-save-bar .button { font-size: .77rem; padding-inline: .6rem; }
}
@media (max-width: 560px) {
  .sticky-save-bar { display: grid; grid-template-columns: auto 1fr auto; gap: .3rem .45rem; }
  .sticky-save-bar [role=status] { grid-column: 1 / 3; justify-self: start; }
  .sticky-save-bar .is-ghost { grid-column: 3; justify-self: end; }
  .sticky-save-bar #saveDraft { grid-column: 2; }
  .sticky-save-bar #saveOverrides { grid-column: 3; }
  .sticky-save-bar .button { padding-inline: .35rem; white-space: normal; height: auto; }
}
</style>
