<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { effects, triggers, type Card, type Catalog } from './catalog'
import type { MemberText } from './text'
import { editableFields } from './editor'
import { createLibrary, typeLabel } from './skillTemplates'

const props=defineProps<{card:Card;data:Catalog;l:MemberText;library:ReturnType<typeof createLibrary>;current:number}>()
const emit=defineEmits<{cancel:[];apply:[sid:number]}>()
const {card,data,library}=props
const t=(s:string)=>props.l.t(s)
const dialog=ref<HTMLDialogElement>()
const sid=ref(props.current)
const initial=library.resolve(card,props.current).card
const effect=ref(initial.effect)
const trigger=ref(initial.trigger)
const choices=[...library.skills.values()].filter(c=>library.allowed(card,c))
const kinds=[...new Set(choices.map(c=>c.effect))].sort((a,b)=>a-b)
const conditions=computed(()=>[...new Set(choices.filter(c=>c.effect===effect.value).map(c=>c.trigger))].sort((a,b)=>a-b))
const count=(c:Card)=>c.sid?data.skillLevels[c.sid].length:0
const priority=(c:Card)=>c.sid===props.current?-2:c.sid===card.sid?-1:
  Number(c.rarity!==card.rarity)*100 + Math.abs(count(c)-(count(card)||16))*2 + Number(c.color!==card.color)
const options=computed(()=>choices.filter(c=>c.effect===effect.value&&c.trigger===trigger.value)
  .map(c=>c.sid===card.sid?card:c).sort((a,b)=>priority(a)-priority(b)||a.no-b.no))
const searching=ref(false)
const query=ref('')
const matching=computed(()=>{
  const q=query.value.trim().toLowerCase()
  if(!q)return options.value
  const num=q.match(/^(no\.?|id|#)?\s*(\d+)$/i)
  const hits=new Map<number,Card>()
  for(const c of data.cards){
    if(!c.sid||c.effect!==effect.value||c.trigger!==trigger.value||hits.has(c.sid))continue
    const found=num?((num[1]!=='id'&&c.no===+num[2])||((!num[1]||num[1]==='id')&&c.sid===+num[2]))
      :[props.l.name(c),props.l.skill(c),c.skill].some(v=>v.toLowerCase().includes(q))
    if(found)hits.set(c.sid,c)
  }
  return [...hits.values()]
})
const source=computed(()=>matching.value.find(c=>c.sid===sid.value))
function find(value:string){
  query.value=value
  if(!source.value)sid.value=matching.value[0]?.sid??0
}
function toggleSearch(){
  searching.value=!searching.value
  if(!searching.value)find('')
}
function update(){
  searching.value=false
  query.value=''
  if(!conditions.value.includes(trigger.value))trigger.value=conditions.value.includes(3)?3:conditions.value[0]??0
  sid.value=options.value[0]?.sid??0
}
function restore(){
  searching.value=false
  query.value=''
  effect.value=card.effect
  trigger.value=card.trigger
  sid.value=card.sid??0
}
const reference=computed(()=>{
  const c=source.value
  if(!c||!c.trigger)return []
  const samples=[...new Set([1,c.skillCap,count(c)])]
  const fields=editableFields(c,data)
  return samples.map(lv=>({lv,fields:fields.filter(f=>f.level===lv)}))
})
onMounted(()=>dialog.value?.showModal())
</script>

<template>
 <dialog ref="dialog" id="typeDialog" class="panel-card" aria-labelledby="chooseSkillTitle"
  @cancel.prevent="emit('cancel')" @click.self="emit('cancel')">
  <div class="line">
   <h2 id="chooseSkillTitle" class="panel-title mb-0">{{l.tr('更改技能类型','特技タイプを変更','Change skill type')}}</h2>
   <button class="delete ml-auto" :aria-label="t('关闭')" @click="emit('cancel')"></button>
  </div>
  <p class="current-type">{{card.no ? 'No.' + card.no + ' · ' + l.name(card) : card.name}}　{{l.tr('当前','現在','Current')}} · {{typeLabel(initial,l)}}</p>
  <div class="choice-grid">
   <label>{{l.tr('技能类型','特技タイプ','Skill type')}}
    <select id="skillType" v-model="effect" @change="update">
     <option v-for="e in kinds" :key="e" :value="e">{{t(effects[e])}}</option>
     <option :value="-1">{{t('无技能')}}</option>
    </select>
   </label>
   <label>{{t('技能发动条件')}}
    <select id="skillTrigger" v-model="trigger" :disabled="conditions.length<2" @change="update">
     <option v-if="!conditions.length" :value="0">{{t('无')}}</option>
     <option v-for="n in conditions" :key="n" :value="n">{{t(triggers[n])}}{{n===3?' (NOTE)':''}}</option>
    </select>
   </label>
  </div>
  <div v-if="effect!==-1" class="template-label">
   <div class="line">
    <label for="skillTemplate">{{l.tr('等级参数模板','レベル設定の参照元','Level template')}}
     <span class="muted"> · {{matching.length}} {{l.tr('种可选','件','available')}}</span>
    </label>
    <button v-if="options.length>1" id="findTemplate" class="ml-auto" :aria-expanded="searching" @click="toggleSearch">
      {{searching?l.tr('收起','閉じる','Close'):l.tr('查找模板','検索','Find template')}}
    </button>
   </div>
   <input v-if="searching" id="templateQuery" type="search" class="input is-small mt-2"
    :placeholder="l.tr('卡号、技能 ID、角色或技能名','カード番号、特技 ID、名前','Card No., skill ID, member or skill name')"
    :aria-label="l.tr('查找模板','検索','Find template')" :value="query" @input="find(($event.target as HTMLInputElement).value)" />
   <select id="skillTemplate" v-model="sid" :disabled="matching.length<=1">
    <option v-if="!matching.length" :value="0">{{l.tr('未找到匹配模板','該当なし','No matching template')}}</option>
    <option v-for="c in matching" :key="c.sid!" :value="c.sid">
      No.{{c.no}} {{l.name(c)}} · {{c.rarity}} · {{l.skill(c)}} · ID {{c.sid}}
    </option>
   </select>
  </div>
  <section v-if="source" class="type-sample">
   <div class="line">
    <b>{{typeLabel(source,l)}}</b>
    <span class="tag is-light ml-auto">Lv.1–{{count(source)}}</span>
   </div>
   <div v-for="row in reference" :key="row.lv" class="sample-row">
    <b>Lv.{{row.lv}}</b>
    <div>
     <span v-for="f in row.fields" :key="f.key">{{t(f.label)}} <strong>{{f.base}}{{f.unit?' '+t(f.unit):''}}</strong></span>
    </div>
   </div>
  </section>
  <p class="muted note-type" v-if="source">{{l.tr('按模板载入各等级参数，可继续逐级修改。保留卡片原有技能名、基础属性和主唱技能。','参照元の各レベルの値を読み込みます。元の特技名、ステータス、センタースキルは維持されます。','Load all levels for editing. Existing skill name, stats and leader skill stay unchanged.')}}</p>
  <p class="muted note-type" v-else-if="effect===-1">{{l.tr('移除本卡的卡片技能，基础属性和主唱技能保持不变。','特技のみを外します。ステータスとセンタースキルは変わりません。','Remove this skill only. Stats and leader skill stay unchanged.')}}</p>
  <div class="line type-actions">
   <button v-if="card.no" class="button is-small is-ghost" id="originalSkill" :disabled="sid===(card.sid??0)&&effect===card.effect" @click="restore">{{l.tr('选回原技能','元の特技','Original skill')}}</button>
   <button class="button is-light ml-auto" @click="emit('cancel')">{{t('取消')}}</button>
   <button id="applySkillType" class="button is-primary" :disabled="sid===current||(!source&&effect!==-1)" @click="emit('apply',sid)">{{l.tr('应用到编辑器','適用','Apply')}}</button>
  </div>
 </dialog>
</template>
<style scoped>
#typeDialog{width:min(94vw,620px);max-height:90dvh;overflow:auto;font-size:.88rem}
.current-type{color:var(--ink-soft);margin:.65rem 0 1.25rem;line-height:1.65}
.choice-grid{display:grid;grid-template-columns:1fr 1fr;gap:1rem}
label{min-width:0;display:block;font-weight:650}
select{display:block;width:100%;min-width:0;max-width:100%;margin-top:.4rem;padding:.6rem .55rem;background:white;color:var(--ink);font-size:.88rem;border:1px solid #dfd8df;border-radius:.55rem;cursor:pointer;line-height:1.6}
select:focus{outline:2px solid var(--smile);outline-offset:1px}
select:disabled{background:#f8f6f7;cursor:default}
.template-label,.type-sample{margin-top:1rem}
#findTemplate{color:#b72462;font-size:.8rem;white-space:nowrap}
.type-actions{margin-top:1rem}
.muted{font-size:.8rem;color:var(--ink-soft);font-weight:400}
.type-sample{background:var(--cream);padding:.9rem;border-radius:.7rem}
.type-sample .line{margin-bottom:.6rem;flex-wrap:wrap}
.sample-row{display:grid;grid-template-columns:3rem 1fr;gap:.45rem;align-items:baseline;border-top:1px solid var(--border);font-size:.8rem;padding:.48rem 0;line-height:1.65}
.sample-row:last-child{padding-bottom:0}
.sample-row>div{display:flex;gap:.15rem 1rem;flex-wrap:wrap;color:var(--ink-soft)}
.sample-row strong{color:#b72462}
.note-type{margin:1rem 0;line-height:1.6}
.type-actions{flex-wrap:wrap;gap:.45rem}
.type-actions .is-ghost{padding-inline:0}
@media(max-width:570px){
 #typeDialog{padding:.9rem}
 .choice-grid{grid-template-columns:minmax(0,1fr);gap:.7rem}
 .type-sample{padding:.65rem}
 .type-actions .button,select{font-size:.8rem}
 .template-label .line{flex-wrap:wrap;gap:.2rem}
 .current-type{font-size:.8rem}
 .type-actions .button{padding-inline:.5rem}
}
</style>
