<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { artwork } from '../api/customMembers'
import { cardLevelCap, colors, rarities, statsAt, type Card } from './catalog'
import { activeSlot, customCard, defaults, growthBase, type Slot } from './custom'
import { editableFields, evaluateEdits, previewEdits, type Group } from './editor'
import { buildGrowth, cellEdits } from './growth'
import type { MemberIndex } from './search'
import { isSkill, typeLabel } from './skillTemplates'
import type { MemberText } from './text'
import { useCustomSession } from './useCustomSession'
import ArtUpload from './ArtUpload.vue'
import CustomPortrait from './CustomPortrait.vue'
import GrowthChart from './GrowthChart.vue'
import GrowthEditor from './GrowthEditor.vue'
import MemberFields from './MemberFields.vue'
import MemberPicker from './MemberPicker.vue'
import MemberStats from './MemberStats.vue'
import SkillComparison from './SkillComparison.vue'
import SkillTypeDialog from './SkillTypeDialog.vue'

const props = defineProps<{ identity?: number; index: MemberIndex; l: MemberText }>()
const { data } = props.index
const t = (s: string) => props.l.t(s)
const leaderOption = (text: string) => text.replace('{{effect_value}}', 'X')
const tr: MemberText['tr'] = (...args) => props.l.tr(...args)
const { form, edits, repository, saved, ready, busy, dirty, draft, changed, message, error, offline,
  remoteError, conflict, source, refresh, saveDraft, reset, publish, library, keepLocal } = useCustomSession(props, data)
const group = ref<'profile' | Group>('profile')
const tabs = computed(() => [
  { id:'profile', label:tr('资料与卡面','基本情報・画像','Profile & art') },
  { id:'stats', label:t('基础属性') }, { id:'skill', label:t('卡片技能') }, { id:'leader', label:t('主唱技能') },
] as const)
const level = ref(1)
const previewLevel = ref(100)
const awake = ref(false)
const uploading = ref(false)
const expanded = ref(false)
const typeDialog = ref(false)
const picker = ref<HTMLDialogElement>()
const review = ref<HTMLDialogElement>()
const zoom = ref<HTMLDialogElement>()
const plain = ref(false)
const base = computed(() => growthBase(data, form.value.rarity, form.value.color))
const baseLevels = computed(() => defaults(data, base.value).levels)
const cap = computed(() => cardLevelCap(base.value, data))
const full = computed(() => base.value.stats[base.value.stats.length - 1][0])
const name = computed(() => form.value.name.trim() || tr('未命名社员','名前未設定','Untitled member'))
const choosingName = ref(false)
const chosenId = ref<string>()
// A custom name remains free text. Keep the exact version highlighted for this session.
const nameSelection = computed(() => {
  const value = form.value.name.trim()
  const matches = (id: string) => props.index.texts.some(text => text.person(+id) === value)
  const id = chosenId.value && matches(chosenId.value) ? chosenId.value
    : props.index.options.who.find(option => matches(option.id))?.id
  return id ? [id] : []
})
function chooseName(id: string) {
  chosenId.value = id
  form.value.name = props.l.person(+id)
  choosingName.value = false
}
const slot = computed(() => activeSlot(form.value, awake.value))
const unskilled = computed(() => customCard(base.value, form.value))
const unit = computed(() => library.resolve(unskilled.value, form.value.sid).card)
const template = computed(() => library.skills.get(form.value.sid))
const levels = computed(() => data.skillLevels[form.value.sid] ?? [])
const previewText = computed(() => ({ ...props.l, skill: (c: Card) => form.value.skillName.trim() || props.l.skill(c) }))
const fields = computed(() => editableFields(unit.value, data))
const result = computed(() => evaluateEdits(fields.value, edits.value))
const cells = computed(() => cellEdits(form.value.growth))
const invalidCells = computed(() => new Set(cells.value.filter(c => c.value === null).map(c => c.key)))
const invalid = computed(() => invalidCells.value.size > 0 || result.value.invalid.size > 0)
const complete = computed(() => !!form.value.name.trim() && !!form.value.art.main)
const visible = computed(() => fields.value.filter(f => f.group === group.value
  && (!f.level || f.level === level.value) && (group.value !== 'stats' || form.value.growth.mode === 'original')))
const preview = computed(() => previewEdits(unit.value, data, result.value.changes))
const rows = (card: Card) => Array.from({ length: cap.value }, (_, i) => statsAt(card, data, i + 1, form.value.growth.curve)!)
const original = computed(() => rows(base.value))
const curves = computed(() => buildGrowth(rows(preview.value.card), form.value.growth.levels, cells.value))
const active = computed(() => curves.value[form.value.growth.mode])
const customList = computed(() => Object.entries(repository.value?.document.members ?? {}).reverse())
const status = computed(() => {
  if (invalid.value) return t('请检查输入')
  if (message.value) return message.value
  if (dirty.value) return t('有未保存的更改')
  if (draft.value) return tr('本机草稿','下書き','Local draft')
  return props.identity ? tr('已提交','保存済み','Committed') : tr('新建社员','新規部員','New member')
})
const remembered = new Map<number, { name: string; edits: Record<string,string> }>()
watch(form, () => {
  remembered.clear()
  awake.value = form.value.awakenedOnly
  previewLevel.value = awake.value ? full.value : base.value.stats[1][0]
  level.value = 1
})
watch(awake, value => {
  if (previewLevel.value === full.value || previewLevel.value === base.value.stats[1][0]) {
    previewLevel.value = value ? full.value : base.value.stats[1][0]
  }
})

function changeBase(rarity: string, color: string) {
  const next = growthBase(data, rarity, color)
  const f = form.value
  if (next.id === f.baseId) return
  if (rarity !== f.rarity) {
    const max = cardLevelCap(next, data)
    const dropped = cells.value.filter(cell => cell.lv > max)
    if (dropped.length && !confirm(tr('切换后会移除超过新等级上限的编辑，继续吗？',
      '新しい上限を超える編集が削除されます。続けますか？','Drop edits above the new level cap?'))) return
    for (const cell of dropped) delete f.growth.edits[cell.key]
    const keep = f.growth.levels.filter(n => n <= max && (!baseLevels.value.includes(n)
      || cells.value.some(c => c.mode === 'custom' && c.lv === n)))
    f.growth.levels = [...new Set([...defaults(data, next).levels, ...keep])].sort((a,b) => a-b)
    if (max <= 100) f.growth.curve = 1
  }
  Object.assign(f, { rarity, color, baseId: next.id })
  previewLevel.value = awake.value ? full.value : next.stats[1][0]
}
function setOnly(value: boolean) {
  const art = form.value.art
  if (value && art.awakened) {
    if (art.main && !confirm(tr('仅保留觉醒图作为卡面，继续吗？','覚醒画像のみを残しますか？','Keep only the awakened artwork?'))) return
    if (art.awakened === saved.value?.art.awakened && props.identity) {
      // Reusing a remote image in another slot requires its original bytes.
      void moveAwakened()
      return
    }
    art.main = art.awakened
    delete art.awakened
  }
  form.value.awakenedOnly = awake.value = value
}
async function moveAwakened() {
  uploading.value = true
  try {
    const response = await fetch(source('awakened')!)
    if (!response.ok) throw Error()
    const blob = await response.blob()
    const url = await new Promise<string>((resolve,reject) => {
      const reader = new FileReader()
      reader.onerror = reject
      reader.onload = () => resolve(String(reader.result))
      reader.readAsDataURL(blob)
    })
    form.value.art = { main: url }
    form.value.awakenedOnly = awake.value = true
  } catch { error.value = tr('无法读取觉醒图','画像を取得できません','Artwork unavailable') }
  finally { uploading.value = false }
}
function changeImage(key: Slot, value?: string) {
  if (value) form.value.art[key] = value
  else delete form.value.art[key]
  awake.value = form.value.awakenedOnly || key === 'awakened'
}
function changeSkill(sid: number) {
  typeDialog.value = false
  const entries = Object.entries(edits.value)
  remembered.set(form.value.sid, { name: form.value.skillName, edits: Object.fromEntries(entries.filter(([k]) => isSkill(k))) })
  const previous = remembered.get(sid)
  edits.value = { ...Object.fromEntries(entries.filter(([k]) => !isSkill(k))), ...previous?.edits }
  form.value.sid = sid
  form.value.skillName = previous?.name ?? ''
  level.value = 1
}
function tabInvalid(id: string) {
  return fields.value.some(f => f.group === id && result.value.invalid.has(f.key)) || (id === 'stats' && invalidCells.value.size)
}
function reviewMember() {
  if (!complete.value) { group.value = 'profile'; return }
  review.value?.showModal()
}
async function submit() {
  await publish(result.value.changes)
  review.value?.close()
}
</script>
<template>
  <div class="line actions mb-3">
    <span class="tag is-light">{{ identity ? '#' + identity : tr('新建','新規','New') }}</span>
    <span class="muted" v-if="repository">static-resources · {{ repository.base_commit_sha.slice(0,8) }}</span>
    <span v-else-if="offline" class="muted">{{tr('离线预览 · 仅本机草稿','オフライン · 下書きのみ','Offline · local drafts only')}}</span>
    <router-link v-if="identity" to="/members/custom/new" class="button is-small is-light">＋ {{tr('新建','新規','New')}}</router-link>
    <button v-if="!offline" class="button is-small is-light ml-auto" :disabled="busy" @click="picker?.showModal()">
      {{tr('已创建的社员','作成済み','My members')}} · {{customList.length}}
    </button>
    <button v-if="!offline" class="button is-small is-light" :disabled="busy" @click="refresh()">{{tr('刷新版本','更新','Refresh')}}</button>
  </div>
  <p v-if="remoteError" class="notification is-warning is-light">
    {{tr('暂时无法读取自定义社员仓库。','読み込みに失敗しました。','Could not load custom members.')}} {{remoteError}}
  </p>
  <div v-if="conflict" class="notification is-warning is-light" role="alert">
    <p>{{tr('仓库版本已变更。请保存草稿并刷新版本，重置将放弃本机修改。','保存先が更新されました。下書きに保存して更新してください。','Version changed. Save a draft and refresh. Reset discards your edits.')}}</p>
    <div v-if="saved" class="line actions mt-2">
      <b>{{tr('仓库版本','保存済み','Remote')}} · {{saved.name}} · {{saved.title}} · {{saved.rarity}} · {{saved.color}} · {{t('技能')}} ID {{saved.sid}}</b>
      <button class="button is-small" :disabled="busy" @click="keepLocal">{{tr('保留当前编辑','入力を維持','Keep my edits')}}</button>
      <button class="button is-small" :disabled="busy" @click="reset">{{tr('载入仓库版本','保存済みを開く','Use remote')}}</button>
    </div>
  </div>
  <progress v-if="!ready && busy" class="progress is-primary is-small" />
  <div v-if="ready" class="item-editor-grid custom-grid" :inert="busy || uploading">
    <aside class="panel-card preview-panel">
      <div class="summary">
        <div class="art-stage" :class="form.color">
          <CustomPortrait :src="source(slot)" :color="form.color" :rarity="form.rarity" :awake="awake" :label="name" />
          <button v-if="source(slot)" class="zoom" :aria-label="tr('查看大图','画像を拡大','Enlarge artwork')"
            @click="plain=false;zoom?.showModal()">
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="10" cy="10" r="7"/><path d="M15 15l6 6M10 6v8M6 10h8"/>
            </svg>
          </button>
        </div>
        <div>
          <div class="line mt-3 mb-1">
            <span class="rarity" :class="form.rarity">{{form.rarity}}</span>
            <b class="cut">{{name}}</b>
            <span class="tag attr ml-auto" :class="form.color">{{form.color}}</span>
          </div>
          <p v-if="form.title" class="muted cut">{{form.title}}</p>
          <div class="line switches mt-2">
            <button v-if="!form.awakenedOnly" class="button is-small" :aria-pressed="!awake" @click="awake=false">{{t('未觉醒')}}</button>
            <button class="button is-small" :disabled="form.awakenedOnly" :aria-pressed="awake" @click="awake=true">{{t('觉醒')}}</button>
            <span v-if="form.awakenedOnly" class="muted">{{tr('仅觉醒','覚醒のみ','Awakened only')}}</span>
            <button class="button is-small is-light ml-auto expand" :aria-expanded="expanded" @click="expanded=!expanded">
              {{tr('数值','数値','Stats')}} {{expanded ? '⌃' : '⌄'}}
            </button>
          </div>
        </div>
      </div>
      <div class="preview-values" :class="{expanded}">
        <MemberStats :key="base.id" :card="preview.card" :data="preview.data" :l="previewText" :rows="active"
          v-model:preview-level="previewLevel" v-model:curve="form.growth.curve" v-model:skill-level="level" />
      </div>
    </aside>

    <div class="panel-card settings">
      <nav class="line edit-tabs">
        <button v-for="tab in tabs" :key="tab.id" :data-tab="tab.id" :aria-pressed="group===tab.id" @click="group=tab.id">
          {{tab.label}}<span v-if="tabInvalid(tab.id)" class="has-text-danger"> !</span>
        </button>
      </nav>

      <section v-if="group==='profile'" class="profile">
        <div class="pair">
          <div>
            <label for="memberName">{{tr('社员名称','部員名','Member name')}} <span class="required">*</span></label>
            <div class="name-field">
              <input id="memberName" class="input" v-model="form.name" maxlength="80" required autocomplete="off"
                :placeholder="tr('输入名字或选择角色','名前を入力または選択','Enter a name or choose')"
                aria-haspopup="dialog" aria-keyshortcuts="ArrowDown" @keydown.down.prevent="choosingName=true" />
              <button type="button" id="chooseName" aria-haspopup="dialog" :aria-expanded="choosingName"
                @click="choosingName=true">{{ t('按团体选择') }} <span aria-hidden="true">▾</span></button>
            </div>
          </div>
          <label>{{tr('卡片称号','カード名','Card title')}}
            <input id="memberTitle" class="input" v-model="form.title" maxlength="80" :placeholder="tr('选填','任意','Optional')" />
          </label>
        </div>
        <div class="pair">
          <div>
            <h3>{{t('稀有度')}}</h3>
            <div class="line switches rarities">
              <button v-for="r in rarities" :key="r" class="button" :data-rarity="r" :aria-pressed="form.rarity===r"
                @click="changeBase(r,form.color)">{{r}}</button>
            </div>
          </div>
          <div>
            <h3>{{t('属性')}}</h3>
            <div class="line switches attrs">
              <button v-for="(c,i) in colors.slice(0,3)" :key="c" class="button" :class="c" :data-color="c"
                :aria-pressed="form.color===c" @click="changeBase(form.rarity,c)">
                <span>{{['♥','✦','☾'][i]}}</span>{{c}}
              </button>
            </div>
          </div>
        </div>
        <div class="art-settings">
          <div class="line">
            <h2 class="panel-title mb-0">{{tr('卡面原画','カード画像','Artwork')}} <span class="required">*</span></h2>
            <label class="line ml-auto">
              <input type="checkbox" id="onlyAwake" :checked="form.awakenedOnly"
                @change="($event.target as HTMLInputElement).checked=form.awakenedOnly;setOnly(!form.awakenedOnly)" />
              {{tr('仅觉醒','覚醒のみ','Awakened only')}}
            </label>
          </div>
          <p class="muted mt-2 mb-3">{{tr('只上传画面，星级和属性图标由系统叠加。','星と属性マークは自動で重なります。','Upload plain artwork. Stars and the attribute badge are added automatically.')}}</p>
          <div class="pair" :class="{single:form.awakenedOnly}">
            <ArtUpload :l="l" :label="form.awakenedOnly?t('觉醒'):tr('通常卡面','通常画像','Normal art')" :src="source('main')"
              :hint="tr('点击或拖入 PNG','PNGをドロップ','Click or drop a PNG')" @busy="uploading=$event" @change="changeImage('main',$event)" />
            <ArtUpload v-if="!form.awakenedOnly" :l="l" :label="tr('觉醒卡面','覚醒画像','Awakened art')" :src="source('awakened')"
              :hint="tr('默认沿用通常卡面','未設定なら通常画像を使用','Defaults to normal art')" @busy="uploading=$event" @change="changeImage('awakened',$event)" />
          </div>
          <p class="muted mt-2">PNG · ≤ 20 MiB · {{tr('建议 512 × 720，预览居中裁切，保留原图','推奨 512 × 720、プレビューのみ中央切り抜き','512 × 720 recommended. Only the preview is center-cropped.')}}</p>
        </div>
      </section>

      <section v-else-if="group==='stats'">
        <div class="line heading-row">
          <h2 class="panel-title mb-0">{{t('基础属性')}}</h2>
          <span class="tag is-light">{{form.rarity}} · Lv.1–{{cap}}</span>
          <span class="muted ml-auto">{{tr('成长基准','成長の基準','Growth base')}} · No.{{base.no}}</span>
        </div>
        <GrowthEditor :key="base.id" v-model="form.growth" v-model:preview="previewLevel" :rows="curves"
          :defaults="baseLevels" :invalid="invalidCells" :base-invalid="fields.some(f=>f.group==='stats'&&result.invalid.has(f.key))" :l="l" />
        <p v-if="visible.length" class="muted my-3">{{tr('编辑满级数值','最大レベルの値','Base values at')}} · Lv.{{full}}</p>
      </section>

      <section v-else-if="group==='skill'">
        <div class="line heading-row">
          <h2 class="panel-title mb-0">{{typeLabel(unit,l)}}</h2>
          <button class="button is-small is-primary ml-auto" id="changeSkillType" @click="typeDialog=true">
            {{form.sid?tr('更改技能类型','特技タイプを変更','Change type'):tr('选择技能类型','特技を選択','Choose skill')}}
          </button>
        </div>
        <p class="muted mb-3">{{tr('从现有技能选择参数模板。修改仅应用于本社员。','既存の特技を参照し、この部員だけに適用します。','Choose an existing template. Edits affect only this member.')}}</p>
        <template v-if="template">
          <label>{{tr('技能名称','特技名','Skill name')}}
            <input id="skillName" v-model="form.skillName" class="input" maxlength="80" :placeholder="l.skill(template)" />
          </label>
          <p class="muted my-3">{{tr('参数模板','参照元','Template')}} · No.{{template.no}} {{l.name(template)}} · ID {{form.sid}}</p>
          <div class="line level-list">
            <button v-for="(_,i) in levels" :key="i" class="button is-small" :class="{boosted:i>=unit.skillCap}"
              :data-skill="i+1" :aria-pressed="level===i+1" @click="level=i+1">
              {{i+1}}<span v-if="fields.some(f=>f.level===i+1 && result.invalid.has(f.key))">!</span>
            </button>
          </div>
          <p class="muted my-3">Lv.{{level}} · {{tr('仅修改所选等级','選択したレベルのみ変更','Only this level changes')}}</p>
        </template>
      </section>

      <section v-else class="profile">
        <label>{{t('主唱技能')}}
          <span class="select is-fullwidth"><select v-model="form.lead" id="leader">
            <option :value="0">{{t('无')}}</option>
            <option v-for="(text,id) in data.centers[l.lang].description" :key="id" :value="+id">
              {{leaderOption(text)}}
            </option>
          </select></span>
        </label>
        <div class="pair" v-if="form.lead">
          <label>{{t('额外主唱技能')}}
            <span class="select is-fullwidth"><select v-model="form.bonusTag" id="bonusTag">
              <option :value="0">{{t('无')}}</option>
              <option v-for="(_,id) in data.tags" :key="id" :value="+id">{{l.tag(+id)}}</option>
            </select></span>
          </label>
          <label v-if="form.bonusTag">{{t('属性')}}
            <span class="select is-fullwidth"><select v-model="form.bonusColor">
              <option v-for="(c,i) in colors.slice(0,3)" :key="c" :value="i+1">{{c}}</option>
            </select></span>
          </label>
        </div>
      </section>
      <MemberFields v-if="visible.length" v-model="edits" :l="l" :result="result" :visible="visible"
        :baseline="tr('模板值','参照値','Template')" />
      <GrowthChart v-if="group==='stats'" :key="base.id" v-model:preview="previewLevel" :original="original"
        :rows="active" :initial="colors.indexOf(form.color)+1" :l="l" />
      <SkillComparison v-if="group==='skill' && template" :card="template" :data="data" :l="l" :edited="unit"
        :template-id="form.sid" :level="level" :fields="visible" :changes="result.changes" :invalid="result.invalid" />
      <p v-if="group==='leader' && form.lead" class="leader-text">{{l.leader(preview.card)}}</p>
    </div>
  </div>
  <div v-if="ready" class="line sticky-save-bar">
    <p v-if="error" role="alert" class="has-text-danger">{{error}}</p>
    <span role="status">{{status}}</span>
    <button class="button is-ghost" :disabled="busy || uploading || (!!identity && !saved)" @click="reset">{{tr('重置','リセット','Reset')}}</button>
    <button class="button is-light ml-auto" id="saveDraft" :disabled="busy || uploading || invalid || !dirty"
      @click="saveDraft(result.changes)">{{t('保存草稿')}}</button>
    <button v-if="!offline" class="button is-primary" id="submitMember"
      :disabled="!repository || busy || uploading || invalid || !complete || conflict || !changed"
      @click="reviewMember">{{identity ? tr('提交修改','更新','Update') : tr('创建社员','作成','Create member')}}</button>
  </div>
  <MemberPicker v-if="choosingName" facet="who" single-role :index="index" :l="l" :filters="{ who: nameSelection }"
    @choose="chooseName" @close="choosingName=false" />
  <SkillTypeDialog v-if="typeDialog" :l="l" :card="unskilled" :data="data" :library="library"
    :current="form.sid" @apply="changeSkill" @cancel="typeDialog=false" />
  <dialog class="panel-card zoom-modal" ref="zoom" @click.self="zoom?.close()">
    <div class="line switches mb-3">
      <button class="button is-small" :aria-pressed="!plain" @click="plain=false">{{tr('卡面预览','プレビュー','Card preview')}}</button>
      <button class="button is-small" :aria-pressed="plain" @click="plain=true">{{tr('原图','元画像','Original')}}</button>
      <button class="delete ml-auto" :aria-label="t('关闭')" @click="zoom?.close()"></button>
    </div>
    <img v-if="plain" :src="source(slot)" :alt="name" />
    <CustomPortrait v-else :src="source(slot)" :color="form.color" :rarity="form.rarity" :awake="awake" :label="name" />
  </dialog>
  <dialog class="panel-card" ref="picker" @click.self="picker?.close()">
    <div class="line mb-4"><h2 class="panel-title mb-0">{{tr('已创建的社员','作成済み','Custom members')}}</h2>
      <button class="delete ml-auto" :aria-label="t('关闭')" @click="picker?.close()"></button>
    </div>
    <p v-if="!customList.length" class="muted">{{tr('还没有已提交的自定义社员。','まだ部員がいません。','No custom members yet.')}}</p>
    <router-link v-for="[key,c] in customList" :key="key" class="line saved-member"
      :to="'/members/custom/'+key+'/edit'" @click="picker?.close()">
      <CustomPortrait :src="artwork(+key,'main',repository!.base_commit_sha)" :color="c.color" :rarity="c.rarity"
        :awake="c.awakenedOnly" :label="c.name" />
      <span class="cut"><b>{{c.name}}</b> {{c.title}}<br><span class="muted">#{{key}} · {{c.rarity}} · {{c.color}}</span></span>
      <span class="ml-auto">›</span>
    </router-link>
  </dialog>
  <dialog class="panel-card" ref="review" @cancel="busy && $event.preventDefault()">
    <h2 class="panel-title">{{tr('确认社员配置','設定を確認','Review member')}}</h2>
    <div class="line review-art">
      <CustomPortrait :src="source('main')" :color="form.color" :rarity="form.rarity" :awake="form.awakenedOnly" :label="name" />
      <CustomPortrait v-if="form.art.awakened" :src="source('awakened')" :color="form.color" :rarity="form.rarity" awake :label="name" />
      <div>
        <b>{{name}} · {{form.rarity}} · {{form.color}}</b>
        <p>{{form.title}}</p>
        <p>Lv.{{previewLevel}} · HP {{active[previewLevel-1][0]}}</p>
        <p v-for="(c,i) in colors.slice(0,3)" :key="c">{{c}} {{active[previewLevel-1][i+1]}}</p>
      </div>
    </div>
    <p>{{t('卡片技能')}} · {{previewText.skill(unit) || t('无技能')}} · {{typeLabel(unit,l)}}</p>
    <p>{{t('主唱技能')}} · {{l.leader(preview.card)}}</p>
    <p class="muted my-3">{{tr('配置与原画将一起提交至 static-resources，游戏数据库保持不变。','設定と画像を static-resources に保存します。','Commit configuration and artwork to static-resources. Game data stays unchanged.')}}</p>
    <div class="line">
      <button class="button is-light ml-auto" :disabled="busy" @click="review?.close()">{{t('取消')}}</button>
      <button class="button is-primary" id="confirmMember" :class="{'is-loading':busy}" :disabled="busy" @click="submit">
        {{tr('确认提交','確定','Commit')}}
      </button>
    </div>
  </dialog>
</template>

<style scoped>
.actions, .heading-row, .level-list, .sticky-save-bar { flex-wrap: wrap; }
.muted, .actions, .sticky-save-bar { font-size: .83rem; }
.custom-grid { grid-template-columns: minmax(306px, 30%) minmax(0, 1fr); }
.custom-grid > * { min-width: 0; }
.preview-panel { position: sticky; top: .75rem; }
.art-stage { position: relative; display: grid; place-items: center; border-radius: 12px; padding: 1rem;
  background: linear-gradient(135deg, var(--tint), var(--cream)); }
.art-stage .portrait-art { height: clamp(226px,29vh,305px); }
.zoom { position: absolute; top: .45rem; right: .45rem; padding: .35rem; border-radius: 50%; background: #fffe; color: var(--ink-soft); }
.zoom svg { display: block; width: 18px; height: 18px; }
.zoom-modal { width: min(94vw, 554px); }
.zoom-modal :is(img,.portrait-art) { display: block; max-height: 75dvh; max-width: 100%; margin: auto; object-fit: contain; }
.zoom-modal .portrait-art { height: min(75dvh, 720px, calc((94vw - 3rem) * 1.40625)); }
.expand { display: none; }
.settings { padding: 0 1.45rem 1.45rem; }
.edit-tabs { gap: 1.4rem; border-bottom: 1px solid var(--border); }
.edit-tabs button { font-weight: 700; font-size: .95rem; color: var(--ink-soft); padding: 1.1rem .2rem .9rem; border-bottom: 3px solid transparent; }
.edit-tabs [aria-pressed=true] { color: #c3276c; border-color: var(--smile); }
.heading-row { margin: 1.2rem 0 .95rem; }
.profile { display: grid; gap: 1.55rem; margin: 1.5rem 0 .8rem; }
.pair { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 1.4rem; }
.pair.single { grid-template-columns: 1fr; }
.settings :is(label,h3) { font-size: .91rem; font-weight: 650; min-width: 0; }
.settings :is(.input,.select,.switches) { margin-top: .46rem; }
.settings :is(.input,select) { font-size: .94rem; }
.name-field { display: flex; align-items: stretch; margin-top: .46rem; }
.name-field .input { min-width: 0; margin: 0; border-radius: var(--bulma-input-radius) 0 0 var(--bulma-input-radius); }
.name-field button { flex: none; padding-inline: .7rem; background: #fff6fa; border: 1px solid #f2bad2; border-left: 0;
  border-radius: 0 6px 6px 0; color: #b72462; font-size: .82rem; font-weight: 650; }
.name-field button:hover { background: var(--smile-soft); }
.required { color: #ce256b; }
.switches { gap: .38rem; }
.switches .button { font-weight: 650; padding-inline: .75rem; }
.settings .switches .button { font-size: .9rem; padding-inline: .3rem; flex: 1; }
.switches [aria-pressed=true] { background: #fff1f7; border-color: var(--smile); color: #b62663; }
.attrs span { color: var(--accent); margin-right: .28rem; font-size: 1.1rem; }
.attrs [aria-pressed=true] { color: var(--ink); border-color: var(--accent); background: var(--tint); }
.art-settings { border-top: 1px solid var(--border); padding-top: 1.35rem; }
.level-list { gap: .35rem; }
.level-list button { min-width: 2rem; padding-inline: .4rem; }
.leader-text { margin-top: 1rem; padding: 1rem; background: var(--smile-soft); border-radius: 10px; }
.sticky-save-bar p { width: 100%; overflow-wrap: anywhere; }
dialog { width: min(94vw, 530px); font-size: .9rem; overflow-wrap: anywhere; }
.saved-member { padding-block: .6rem; border-top: 1px solid var(--border); color: var(--ink); }
.saved-member:hover { background: var(--cream); }
.saved-member .portrait-art { height: 64px; margin: .3rem; flex: none; }
.review-art { margin-bottom: 1.1rem; gap: 1rem; }
.review-art .portrait-art { height: 140px; flex: none; }
@media (max-width: 1050px) {
  .settings { padding-inline: .9rem; }
  .pair { gap: .7rem; }
  .edit-tabs { gap: .7rem; }
  .settings .switches .button { font-size: .82rem; }
}
@media (max-width: 920px) {
  .custom-grid { grid-template-columns: minmax(0,1fr); }
  .preview-panel { position: static; padding: .85rem; }
  .summary { display: grid; grid-template-columns: auto minmax(0,1fr); align-items: center; gap: .9rem; }
  .art-stage { padding: .5rem; }
  .art-stage .portrait-art { height: 130px; }
  .expand { display: inline-flex; }
  .preview-values:not(.expanded) { display: none; }
}
@media (max-width: 660px) {
  .pair { grid-template-columns: minmax(0,1fr); gap: 1rem; }
  .profile { gap: 1rem; margin-top: 1rem; }
  .edit-tabs { gap: .3rem; justify-content: space-between; flex-wrap: wrap; }
  .edit-tabs button { font-size: .8rem; padding-inline: 0; }
  .sticky-save-bar { padding: .65rem; gap: .35rem; }
  .sticky-save-bar .button, .switches .button { font-size: .76rem; padding-inline: .4rem; }
  .sticky-save-bar [role=status] { width: 100%; }
  .art-stage .portrait-art { height: 105px; }
  .summary .switches { flex-wrap: wrap; }
  .review-art .portrait-art { height: 90px; }
  .actions .muted { display: none; }
}
</style>
