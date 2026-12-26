import { actions, differences, phase } from './publication.js'
import { imageChanges, matchesRevision, resolveRewards, restoreEvent, sharedEvent } from './configuration.js'

// The Vue route owns the authenticated session, catalogs and slotted member workspace.
export function mountEditor(root, snapshot, memberService, rewardDownloads, api, cover, showMembers) {
let {revision:head, document:shared}=snapshot
const targetLabel='本地覆盖'
const validRevision=value=>Number.isSafeInteger(value)&&value>=0
const templateRevisions=Object.create(null)
let ruleRevision=head
let templateCatalogRevision=head,ruleBaseSnapshot=null,ruleNeedsReview=false,ruleLoadSeq=0
const dailyTracks=new Set()
const trackImages=Object.create(null)
let tracks=[]
const byTrack=new Map()
const settings=new Map()
function buildTrackRow(t){
 if(t.daily)dailyTracks.add(t.live_track_id)
 const path=t.charts.find(c=>c.live_icon_asset)?.live_icon_asset||t.cover_asset
 if(path)trackImages[path]=cover(path)
 const charts=t.charts.map(c=>[c.live_setting_id,c.difficulty,c.stage_level,c.attribute_icon_id,c.s_rank_combo,c.swing_flag,c.ac_flag])
 const detailed=t.detailed!==false
 return [t.live_track_id,t.name,t.name_en||'',Math.round(t.live_time||0),path||'',charts,t.member_category||0,detailed]
}
function registerTrackRow(row){
 byTrack.set(row[0],row)
 if(row[7])for(const c of row[5])if(c[0])settings.set(c[0],{t:row,c})
}
function syncTracks(list){
 dailyTracks.clear()
 byTrack.clear()
 settings.clear()
 tracks=list.map(t=>{
  const row=buildTrackRow(t)
  registerTrackRow(row)
  return row
 })
}
function mergeTrackDetail(t){
 const existing=byTrack.get(t.live_track_id)
 const row=buildTrackRow({...t,cover_asset:t.cover_asset||existing?.[4],daily:t.daily||dailyTracks.has(t.live_track_id),detailed:true})
 if(existing){
  for(const c of existing[5])if(c[0])settings.delete(c[0])
  const pos=tracks.indexOf(existing)
  if(pos>=0)tracks[pos]=row
 }else tracks.push(row)
 registerTrackRow(row)
 return row
}
if(Array.isArray(snapshot.tracks))syncTracks(snapshot.tracks)
let tracksLoaded=Array.isArray(snapshot.tracks),tracksPromise=null,trackListFailed=false
const trackDetailPromises=new Map(),trackDetailFailed=new Set()
async function ensureTracks(){
 if(tracksLoaded)return
 if(!tracksPromise)tracksPromise=api.loadTracks().then(list=>{syncTracks(list);tracksLoaded=true;trackListFailed=false})
  .catch(error=>{trackListFailed=true;throw error}).finally(()=>{tracksPromise=null})
 await tracksPromise
}
async function ensureTrackDetails(ids){
 if(!api.loadTrackDetail)return
 const targets=[...new Set(ids)].filter(id=>Number.isInteger(id)&&id>0&&!trackDetailFailed.has(id)&&!byTrack.get(id)?.[7])
 if(!targets.length)return
 const concurrency=8
 for(let i=0;i<targets.length;i+=concurrency){
  await Promise.all(targets.slice(i,i+concurrency).map(async id=>{
   let pending=trackDetailPromises.get(id)
   if(!pending){
    pending=api.loadTrackDetail(id,dailyTracks.has(id))
     .then(detail=>{trackDetailFailed.delete(id);return mergeTrackDetail(detail)})
     .catch(()=>{trackDetailFailed.add(id)})
     .finally(()=>{trackDetailPromises.delete(id)})
    trackDetailPromises.set(id,pending)
   }
   await pending
  }))
 }
}
async function ensureSongRefs(d){
 await ensureTracks()
 if(!d)return
 const trackIds=[],settingIds=[]
 for(const item of [...(d.songs||[]),...(d.tokenCandidates||[])]){
  if(typeof item==='number')trackIds.push(item)
  else if(Array.isArray(item)){
   if(typeof item[1]==='string'&&/^t\d+$/.test(item[1]))trackIds.push(+item[1].slice(1))
   else if(typeof item[1]==='number'&&!settings.has(item[1]))settingIds.push(item[1])
  }else if(typeof item==='string'&&/^chart:\d+$/.test(item)){
   const sid=+item.slice(6)
   if(!settings.has(sid))settingIds.push(sid)
  }
 }
 if(trackIds.length)await ensureTrackDetails(trackIds)
 if(!settingIds.length||!api.loadTrackDetail)return
 const unresolved=()=>settingIds.some(id=>!settings.has(id))
 if(!unresolved())return
 const candidates=tracks.filter(t=>!t[7]&&!trackDetailFailed.has(t[0])).map(t=>t[0])
 for(let i=0;i<candidates.length&&unresolved();i+=8){
  await ensureTrackDetails(candidates.slice(i,i+8))
 }
}
const cardCache=new Map()
function toTuple(c){
 return [c.id,c.no,c.who,c.zhName||c.name,c.zhTitle||c.title||'',c.rarity,c.color,c.team,c.name,c.title||'',c.sub||'',c.kind,c]
}
function getCachedCard(id){
 if(cardCache.has(id))return cardCache.get(id)
 const c=memberService.getCard(id)
 if(!c)return undefined
 const tuple=toTuple(c)
 cardCache.set(id,tuple)
 return tuple
}
async function ensureCards(ids){
 const missing=[...new Set(ids)].filter(id=>Number.isInteger(id)&&id>0&&!getCachedCard(id))
 if(!missing.length)return
 const loaded=await memberService.ensureCards(missing)
 for(const c of loaded)cardCache.set(c.id,toTuple(c))
}
const jpRewards=snapshot.jpRewards||{}, prizes=snapshot.prizes||[]

const kinds=[
 ['marathon','Token Collection','#7155dd','M9 18V5l12-3v13M9 9l12-3M9 18a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0M21 15a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0'],
 ['score_match','Score Match','#197fc9','M3 4l4 1 12 12-2 2L5 7zM15 20l5-5M18 18l3 3M3 21l3-3M4 15l5 5M5 17l4-4M15 9l4-5 2-1-1 4-4 4'],
 ['medley_festival','Medley Festival','#bd527f','M2 11v2M6 6v12M10 3v18M14 8v8M18 5v14M22 10v4'],
 ['team_duty','Companion Match','#168576','M12 21C9 18 2 14 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 6-7 10-10 13M6 12h4l2-3 2 5 1-2h3'],
 ['challenge_festival','Challenge Festival','#bb6c1d','M6 3h12v6a6 6 0 0 1-12 0zM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 15v5M7 21h10'],
 ['adventure_stroll','Adventure Stroll','#277c98','M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15']
]
const steps=['活动类型','活动卡配置','配置曲目','配置奖励','活动素材','活动时间','核对配置','确认提交']
const ico=(d,w=21)=>`<svg aria-hidden="true" width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const btn=(id,text,cls='')=>`<button type="button" class="cursor-interaction ${cls}" data-act="${id}">${text}</button>`

const groups=['累计 PT','PT 排名','分数排名','SM 评分排名','共同目标','地点任务']
const labels=['活动开始','活动结束','活动奖励结算','活动页面关闭']
const format=v=>v?v.replace('T',' '):'待填写'
const itemGroups={"currency":"核心货币","scouting_ticket":"招募券","general":"常规道具","recovery_percentage":"LP 百分比回复","recovery_fixed":"LP 固定值回复","buff":"增益道具","unit_reinforce":"社员强化","unit_enhance":"社员养成","change_delegate":"看板切换","user_rank_up":"等级提升","lottery_ticket":"抽奖券","item_exchange":"道具兑换"}
// Item identity follows the management API. IDs are only unique within a kind.
const itemKey=(kind,id)=>kind+':'+id
const isItem=p=>typeof p==='string'&&/^(general|recovery):[1-9]\d*$/.test(p)
const legacyItems=['general:3','general:2','general:4','general:1']
const legacyName=Object.fromEntries(legacyItems.map((k,i)=>[k,prizes[i]]))
const jpItemNames=Object.fromEntries(Object.entries({"5":"辅助券","61":"经验提升御守","62":"金币提升御守","63":"绊点提升御守","422":"大感谢祭 1st 招募券","423":"大感谢祭 2nd 招募券","424":"大感谢祭 3rd 招募券","1200":"活动剧情解锁钥匙"}).map(([id,name])=>['general:'+id,name]))
Object.assign(jpItemNames,{'recovery:1':'方糖 [LP50]','recovery:2':'糖罐 [LP50%]','recovery:3':'糖罐 [LP100%]','recovery:7':'糖浆 [LP5]'})
const canonicalPrize=p=>typeof p==='number'&&legacyItems[p]?legacyItems[p]:p

function itemMap(list){
 const map=new Map()
 for(const item of list){
  if(item.archived)continue
  if(!['general','recovery'].includes(item.kind)||!Number.isSafeInteger(item.item_id)||item.item_id<=0)throw Error('目录中存在无效道具编号')
  const key=itemKey(item.kind,item.item_id)
  if(map.has(key))throw Error('道具编号重复 · '+key)
  map.set(key,item)
 }
 return map
}
let itemCatalog=new Map(),itemSource='未加载',itemFeedback='',itemBusy=false,itemPick=null,itemsLoaded=false,itemsPromise=null
async function ensureItems(force=false){
 if(itemsLoaded&&!force)return
 if(!itemsPromise||force){
  itemsPromise=api.loadItems().then(list=>{
   itemCatalog=itemMap(list)
   itemSource='已同步'
   itemsLoaded=true
  }).finally(()=>{itemsPromise=null})
 }
 await itemsPromise
}
const itemLabel=(item,key=itemKey(item.kind,item.item_id))=>legacyName[key]||item.name||item.name_en||'未命名道具'
function itemText(key){
 const item=itemCatalog.get(key)
 return item?(jpItemNames[key]||itemLabel(item,key))+' · '+key:'道具已失效 · '+key
}
function basicChoices(current){
 const entries=prizes.map((p,k)=>[canonicalPrize(k),k<4?itemText(legacyItems[k]):p]).filter(([key])=>!isItem(key)||itemCatalog.has(key))
 for(const p of current)if(isItem(p)&&itemCatalog.has(p)&&!entries.some(([key])=>key===p))entries.push([p,itemText(p)])
 return entries
}
function parseItem(text,prefix){
 const q=text.normalize('NFKC').trim().toLowerCase()
 if(isItem(q)){
  if(!itemCatalog.has(q))fail(prefix+'的道具不存在或已归档 · '+q)
  return q
 }
 const matches=[...itemCatalog].filter(([key,item])=>[item.name,item.name_en,legacyName[key]].some(s=>s&&s.normalize('NFKC').trim().toLowerCase()===q))
 if(matches.length>1)fail(prefix+'的道具名称重复，请填 general:编号 或 recovery:编号')
 if(!matches.length)fail(prefix+'的奖励内容未匹配道具管理，请核对类别和编号')
 return matches[0][0]
}
function catalogInfo(){
 return `<div class="itemSource flex"><small data-source-note>${esc(sourceLabel())}</small>${catalogTools()}</div>`
}
function sourceLabel(){
 return '道具管理 · '+itemSource+' '+itemCatalog.size+' 项'+(itemBusy?' · 更新中…':itemFeedback?' · '+itemFeedback:'')
}
function openItemPicker(g,i=-1){
 const rows=screenMode==='policies'?rule.rows:data.rows
 const p=rows[i]?.[3]
 itemPick={g,i,kind:isItem(p)?p.split(':')[0]:'general',q:'',sub:'',page:0}
}
function itemPickerView(){
 const {kind,g,i,q,sub}=itemPick
 const group=(k,label)=>`<button type="button" class="cursor-interaction" aria-pressed="${kind===k}" data-act="items-kind-${k}">${label}</button>`
 const subtypes=[...new Set([...itemCatalog.values()].filter(x=>x.kind===kind).map(x=>x.subtype))]
 return `<section class="itemPicker stack"><div class="flex between"><h3>${groups[g]} · ${i<0?'添加道具':'选择道具'}</h3>${btn('items-close','返回奖励','link')}</div>
 ${catalogInfo()}
 <div class="itemFilters"><div class="modes">${group('general','常规道具')}${group('recovery','LP 回复道具')}</div>
 <input type="search" data-item-filter="q" aria-label="搜索道具" placeholder="名称、英文名或编号" value="${esc(q)}">
 <select class="cursor-interaction" data-item-filter="sub" aria-label="道具子类型"><option value="">全部子类型</option>${subtypes.map(v=>`<option value="${esc(v)}" ${sub===v?'selected':''}>${esc(itemGroups[v]||v)}</option>`).join('')}</select></div>
 <div id="itemMatches">${itemResults()}</div></section>`
}
function itemResults(){
 const {kind,q,sub}=itemPick
 const term=q.normalize('NFKC').trim().toLowerCase()
 const found=[...itemCatalog].filter(([key,item])=>item.kind===kind&&(!sub||item.subtype===sub)&&(!term||(/^\d+$/.test(term)?String(item.item_id)===term:[key,legacyName[key],item.name,item.name_en,item.effect_summary].filter(Boolean).join(' ').normalize('NFKC').toLowerCase().includes(term))))
 const pages=Math.ceil(found.length/12)
 const pos=itemPick.page=Math.min(itemPick.page,Math.max(0,pages-1))
 const results=found.slice(pos*12,pos*12+12).map(([key,item])=>{
  const hint=[itemGroups[item.subtype]||item.subtype,item.effect_summary,item.origin==='custom'?'自制':'',item.in_game_usable===false?'仅静态数据':''].filter(Boolean).join(' · ')
  return `<button type="button" class="itemOption cursor-interaction" data-act="items-use-${key}"><span><strong>${esc(itemLabel(item,key))}</strong><small>${esc(key)} · ${esc(hint)}</small></span><span>选用</span></button>`
 }).join('')
 return `<div class="flex between"><small aria-live="polite">找到 ${found.length} 项</small><div class="flex">${pos?btn('items-prev','上一页','link'):''}<small>${pages?(pos+1)+' / '+pages:''}</small>${pos+1<pages?btn('items-next','下一页','link'):''}</div></div><div class="itemResults">${results||'<small>没有匹配的道具</small>'}</div>`
}
root.addEventListener('input',e=>{
 const field=e.target.dataset.itemFilter
 if(!field||!itemPick)return
 itemPick[field]=e.target.value;itemPick.page=0
 root.querySelector('#itemMatches').innerHTML=itemResults()
})
function itemAction(act){
 msg='';info=''
 if(act==='items-refresh'){refreshItems();return}
 if(act.startsWith('items-add-'))openItemPicker(+act.slice(10))
 else if(!itemPick)return
 else if(act==='items-close')itemPick=null
 else if(act.startsWith('items-kind-')){itemPick.kind=act.slice(11);itemPick.sub='';itemPick.q='';itemPick.page=0}
 else if(act==='items-prev'||act==='items-next')itemPick.page+=act==='items-prev'?-1:1
 else if(act.startsWith('items-use-')){
  const key=act.slice(10),{g,i}=itemPick
  if(!itemCatalog.has(key))return
  const template=screenMode==='policies',rows=template?rule.rows:data.rows
  if(i>=0)rows[i][3]=key
  else{
   const n=rows.filter(r=>r[0]===g).length
   if(n>=100){msg='本类奖励已达到 100 项';render();return}
   rows.push(row(g,'',isRank(g)?'':0,key,1));page=Math.floor(n/6)
  }
  if(!template){markEdit(g);groupOpen=g}
  else{waitingAction=null;branchNote=''}
  itemPick=null
 }
 render();store()
}
function catalogTools(){
 const path=location.pathname.startsWith('/admin/')?'/admin/items':'/items'
 return `${btn('items-refresh','刷新目录','link')}<a class="sheetlink" href="${path}" target="_blank" rel="noopener">打开道具管理 ↗</a>`
}
async function refreshItems(){
 if(itemBusy)return
 itemBusy=true;itemFeedback=''
 for(const note of root.querySelectorAll('[data-source-note]'))note.textContent=sourceLabel()
 try{
  itemCatalog=itemMap(await api.loadItems())
  itemSource='已同步'
  itemsLoaded=true
 }catch(e){
  itemFeedback=e.message||'更新失败，沿用原目录'

 }finally{
  itemBusy=false
  if(itemPick){itemPick.page=0;itemPick.sub=''}
  if(itemPick||screenMode==='deploy'&&step>=6&&!finished)render()
  else for(const note of root.querySelectorAll('[data-source-note]'))note.textContent=sourceLabel()
 }
}
const row=(g,a,b,p,n)=>[g,String(a),String(b),canonicalPrize(p),String(n)]
const defaults=k=>({k,...(k===1?{song_pool_mode:'phased'}:{}),team:1,art:[null,null],name:'',focus:[],songs:[],multi:true,files:{},rows:[],times:['2027-01-02T16:00','2027-01-09T15:00','2027-01-09T15:10','2027-01-16T15:00']})
let data=defaults(0),step=0,draft=null,rev=0,finished=false,msg='',pending=null
const same=()=>eventId===draftEventId&&JSON.stringify(data)===JSON.stringify(draft)
const stateText=()=>finished?'活动配置已保存为待应用变更':rev?'草稿 v'+rev+(!same()?' · 有未保存的修改':draftMessage.startsWith('本机存储不可用')?' · 仅当前页面':draftMessage==='正在保存…'?' · 正在保存…':' · 已保存'):'尚未保存'

function store(){
 if(draftMessage==='已保存到本机'&&!same()){draftMessage='';updateSaveLabel()}
}
const options=(list,chosen,ids=list.map((_,i)=>i))=>ids.map(i=>`<option value="${i}" ${i===chosen?'selected':''}>${list[i]}</option>`).join('')
const available=(k=data.k)=>[[0,1,2],[0,1,3],[0,1,2],[0,1,2,4],[0,1],[0,1,2,5]][k]
const isRank=g=>[1,2,3].includes(g)
// The member catalog uses team names. Song tracks use member_category.
const teamNames=['其他',"μ's",'Aqours','虹ヶ咲','Liella!']
function eventTeam(d=data){
 if(d?.team===1||d?.team===2)return d.team
 const teams=[...(d?.focus||[]).map(id=>teamNames.indexOf(index.get(id)?.[7])),
  ...[...(d?.songs||[]),...(d?.tokenCandidates||[])].map(item=>songRef(d,item)?.[6])]
 return teams.includes(2)&&!teams.includes(1)?2:1
}
function ensureTeam(d){
 if(!d||d.team===1||d.team===2)return
 d.team=eventTeam(d)
}
function teamField(){
 const selected=data.focus.length||data.songs.length
 return `<div class="activityTeam">
 <b>活动团体</b><div class="modes" role="group" aria-label="活动团体">${[1,2].map(n=>`<button type="button" class="cursor-interaction" data-act="team-${n}" aria-pressed="${eventTeam()===n}">${teamNames[n]}</button>`).join('')}</div>
 <small>${selected?'切换团体会更新默认筛选，已选社员和曲目会保留。':'选卡和选曲时默认筛选该团体，可手动切换。'}</small>
 </div>`
}
function songTeamFilter(){
 return `<select class="cursor-interaction" aria-label="曲目团体" data-song="team">${[-1,1,2,3,4,0].map(n=>`<option value="${n}" ${+music.team===n?'selected':''}>${n===-1?'全部团体':teamNames[n]}</option>`).join('')}</select>`
}
function setEventTeam(n){
 if(data.team===n||![1,2].includes(n))return
 data.team=n
 // Keep event placements and chosen IDs. Only the library filters change.
 Object.assign(music,{team:String(n),q:'',attr:'0',page:0,only:false})

}
function types(){
 const k=data.k
 return `${teamField()}<div class="playTypes" role="group" aria-label="活动类型">${kinds.map(([,en,color,path],i)=>`<button type="button" class="type cursor-interaction" data-act="kind${i}" aria-pressed="${i===k}"><span class="symbol" style="--tone:light-dark(${color},color-mix(in srgb,${color},white 40%))">${ico(path)}</span><strong>${en}</strong><span class="radio"></span></button>`).join('')}</div>
 ${pending!==null?`<div class="box" role="alert">切换至 ${kinds[pending][1]} 将清空${data.tokenCandidates?.length?'旧草稿候选曲目、':data.songs.length?'已选曲目及其分组、':''}不适用的奖励类别，其余配置保留。<div class="flex">${btn('cancel','取消','link')}${btn('switch','确认切换')}</div></div>`:''}`
}
const index={has:id=>!!getCachedCard(id),get:id=>getCachedCard(id)}
const labelCard=id=>{const c=index.get(id);return c?'No.'+c[1]+' '+c[3]+' · ID '+id:'卡片 ID '+id}
const prizeText=p=>isItem(p)?itemText(p):typeof p==='string'&&p.startsWith('u')?labelCard(+p.slice(1)):prizes[p]
const rosterIssue=(ids,multi)=>{
 if(data.noFocus)return ids.length?'请先移除焦点卡':''
 if(ids.some(id=>!index.has(id)))return '选中的社员卡已失效，请重新选择'
 if(!multi&&ids.length!==1)return '单人活动请选择一张焦点卡'
 if(multi&&new Set(ids.map(id=>index.get(id)[2])).size<2)return '多人活动请至少选择两位不同的焦点社员'
 return ''
}
let groupOpen=null
function downloads(g){
 return ['xlsx','csv'].map(ext=>{
  const name=groups[g]+'.'+ext
  return '<a class="sheetlink" download="'+name+'" href="'+rewardDownloads[name]+'">下载 '+ext.toUpperCase()+'</a>'
 }).join('')
}
function lineup(){
 const mode=(multi,name)=>`<button type="button" class="cursor-interaction" aria-pressed="${!data.noFocus&&data.multi===multi}" data-act="${multi?'multi':'solo'}">${name}</button>`
 const hint=data.noFocus?'本期不设焦点卡':data.multi?'至少两位不同社员，每位一张卡':'请选择一张焦点卡'
 return `<div class="lineup">
  <div class="modes" role="group" aria-label="活动卡配置">${mode(false,'单人活动')}${mode(true,'多人活动')}${jpEntry(data.k,9)?`<button type="button" class="cursor-interaction" data-act="nofocus" aria-pressed="${!!data.noFocus}">无活动卡</button>`:''}</div>
  <b aria-live="polite">焦点卡 · ${data.focus.length}</b>
  <div class="picktags">${data.focus.map((id,i)=>`<span class="chip">${btn('preview-'+id,(i+1)+'　'+esc(labelCard(id)))}<button type="button" data-act="select-${id}" class="cursor-interaction" aria-label="移除 ${esc(labelCard(id))}">×</button></span>`).join('')||'<small>'+hint+'</small>'}</div>
  ${focusHint()}</div>
  ${checkRef(data.focus)?`<small class="error">${esc(checkRef(data.focus))}</small>`:''}`
}
function toggleCard(id){
 if(id===3989){msg='原生占位卡 3989 不可选为活动卡';return}
 const ids=data.focus
 if(ids.includes(id)){data.focus=ids.filter(x=>x!==id);return}
 if(!index.has(id))return
 if(data.noFocus)return
 if(!data.multi){data.focus=[id];return}
 const pos=ids.findIndex(x=>index.get(x)?.[2]===index.get(id)[2])
 if(pos>=0)ids[pos]=id
 else ids.push(id)
}
const before=document.createElement('div'),library=document.createElement('div'),after=document.createElement('div')
library.id='library';library.hidden=true
root.append(before,library,after)
library.append(document.createElement('slot'))
function pickView(){return awards()}
let slotPickTarget=null
function syncDirectory(preview){
 if(policyReview&&slotPickTarget){
  const [label,rarity]=bonusSlots[slotPickTarget]
  const currentId=policyReview.assign[slotPickTarget]
  void showMembers(currentId?[currentId]:[],teamNames[eventTeam()],preview,rarity,label)
  return
 }
 void showMembers([...data.focus],teamNames[eventTeam()],preview)
}
function clearDirectory(){slotPickTarget=null;void showMembers(null)}
function pick(id){
 if(root.inert||library.hidden||screenMode!=='deploy')return
 if(policyReview&&slotPickTarget){
  if(id===3989){msg='原生占位卡 3989 不可选为活动卡';render();return}
  const c=index.get(id),[,rarity]=bonusSlots[slotPickTarget]
  if(!c||c[5]!==rarity){msg='请选择 '+rarity+' 稀有度卡片';render();return}
  if(data.focus.includes(id)){msg='附加奖励卡不能与焦点卡重复';render();return}
  policyReview.assign[slotPickTarget]=id
  slotPickTarget=null
  msg='';info='';clearDirectory();render();store();return
 }
 msg='';info='';toggleCard(id);render();store()
}

const levels=['全部难度','Easy','Normal','Hard','Expert','Tech','Master']
const attrs=['全部属性','Smile','Pure','Cool']
const poolNames=['活动曲','匹配曲池','串烧曲池','协力曲池','挑战曲池','地点曲目']
// Shared pools store live_track_id once. Other event types still use [placement, live_setting_id].
const wholeSong=(d=data)=>[0,2,3,4].includes(d.k)
const tokenModes=[
 {label:'EASY',level:1},{label:'NORMAL',level:2},{label:'HARD',level:3},
 {label:'EXPERT',level:4},{label:'EX 随机',level:4,random:true},{label:'MASTER',level:6}
]
const sharedRule=()=>data.k===4?'勾选本期曲目，统一使用一份曲目列表':'所有难度共用同一份曲目列表'
const tokenRule='自动包含 '+tokenModes.map(m=>'<span class="tokenMode">'+m.label+'</span>').join(' · ')
// Derive all modes from the one selected song. EX random reuses the regular Expert chart.
function tokenCharts(t){
 if(!t)return []
 return tokenModes.map(({label,level,random=false})=>{
  const chart=t[5].find(c=>c[1]===level&&!c[6]&&(level!==4||!c[5]))
  return {label,live_track_id:t[0],difficulty:level,live_setting_id:chart?.[0]??null,is_random:random}
 })
}
const tokenGaps=t=>tokenCharts(t).filter(c=>c.live_setting_id==null).map(c=>c.label)
function selectTokenTrack(id){
 data.songs=id==null?[]:[id]
 delete data.tokenCandidates
 if(id==null)music.only=false
}
const songReferencePending=()=>trackListFailed||trackDetailFailed.size>0||!tracksLoaded||trackDetailPromises.size>0
function tokenHints(){
 const old=data.tokenCandidates
 if(old?.length){
  const items=old.map(id=>{
   const t=byTrack.get(id)
   return t?`<option value="${t[0]}">#${t[0]} · ${esc(t[1])}</option>`:`<option disabled>${songReferencePending()?'待加载':'已失效'} · ${esc(id)}</option>`
  }).join('')
  return `<div class="poolNote tokenPick"><label for="token-legacy">旧草稿有 ${old.length} 首活动曲，请选一首</label><select id="token-legacy" data-song="legacy"><option value="">从旧草稿中选择</option>${items}</select></div>`
 }
 const t=byTrack.get(data.songs[0])
 if(!t)return ''
 const missing=tokenGaps(t)
 return `<div class="poolNote tokenPick" aria-live="polite">${trackCover(t)}<span>已选 <b>${esc(t[1])}</b><small class="trackNo">#${t[0]}</small>${missing.length?'<small class="error tokenMissing">曲库缺少 '+missing.join('、')+'</small>':''}</span>${btn('token-clear','清除选择','link')}</div>`
}
function normalizeSongs(d){
 if(!d)return
 if(!Array.isArray(d.songs))d.songs=[]
 if(d.k===1&&d.song_pool_mode!=='merged')d.song_pool_mode='phased'
 if(!wholeSong(d))return
 // Preserve unresolved legacy IDs for review instead of turning them into track IDs.
 const trackId=item=>{
  if(typeof item==='string'&&/^chart:\d+$/.test(item))return settings.get(+item.slice(6))?.t[0]??item
  if(!Array.isArray(item))return item
  const id=item[1]
  if(typeof id==='string'&&/^t\d+$/.test(id))return Number(id.slice(1))
  return settings.get(id)?.t[0]??'chart:'+id
 }
 d.songs=[...new Set(d.songs.map(trackId))]
 if(Array.isArray(d.tokenCandidates))d.tokenCandidates=[...new Set(d.tokenCandidates.map(trackId))]
 // Old multi-song drafts are suggestions only. Never silently choose a song for the operator.
 if(d.k===0&&d.songs.length>1&&!d.songs.some(item=>typeof item==='string'&&/^chart:\d+$/.test(item))){d.tokenCandidates=d.songs;d.songs=[]}
}
async function hydrateSongState(event){
 const current=data,previousTeam=eventTeam(data)
 try{await ensureSongRefs(event)}catch{/* A failed catalog request can be retried without discarding the draft. */}
 reconcileSongState(current,previousTeam)
}
function teamReferencesReady(event){
 return !!event&&tracksLoaded&&(event.focus||[]).every(id=>index.has(id))&&
  [...(event.songs||[]),...(event.tokenCandidates||[])].every(item=>!!songRef(event,item))
}
function reconcileSongState(current,previousTeam){
 normalizeSongs(data)
 normalizeSongs(draft)
 if(teamReferencesReady(draft))ensureTeam(draft)
 const updateFilter=data===current&&data.team!==1&&data.team!==2&&music.team===String(previousTeam)
 if(teamReferencesReady(data))ensureTeam(data)
 if(updateFilter&&(data.team===1||data.team===2))music.team=String(data.team)
}
function songLoadNotice(){
 if(!trackListFailed&&!trackDetailFailed.size)return ''
 const message=trackListFailed?'曲目列表加载失败':'部分谱面信息加载失败'
 return `<div class="box error" role="alert">${message}，已保留选曲。${btn('retry-songs','重试','link')}</div>`
}
async function retrySongs(){
 trackListFailed=false
 trackDetailFailed.clear()
 const pending=hydrateSongState(data)
 render()
 await pending
 render()
}
// Existing grouped drafts can still refer to individual charts. New picks refer to a whole track.
function songRef(d,item){
 if(wholeSong(d))return byTrack.get(item)
 return typeof item[1]==='string'&&item[1].startsWith('t')?byTrack.get(+item[1].slice(1)):settings.get(item[1])?.t
}
const smDifficulties=['Easy','Normal','Hard','Expert','Technical']
const dailyOnly=t=>data.k===1&&dailyTracks.has(t[0])
const smRoute=t=>dailyTracks.has(t[0])?'日替 · 仅 Technical':''
const smRegular=c=>!c[5]&&!c[6]&&c[1]>=1&&c[1]<=4
const smFixedChart=t=>t[5].find(c=>c[1]===4&&smRegular(c))
const smUnavailable=t=>!t[7]?(trackDetailFailed.has(t[0])?'谱面信息加载失败，请重试':'正在加载谱面信息…'):dailyTracks.has(t[0])?(!smFixedChart(t)?'日替曲缺少可用的 Technical 来源谱面':''):(!t[5].some(smRegular)?'没有适用于 Score Match 的谱面':'')
const smPhases={'0':'第一阶段','1':'第二阶段',merged:'统一阶段'}
const mergedSM=(d=data)=>d.k===1&&d.song_pool_mode==='merged'
// Keep the original phase on each selection so switching to merged and back is reversible.
// All merged tracks are available from the start, including new picks.
const songKey=(d,entry)=>wholeSong(d)?'':mergedSM(d)?'0':String(entry[0])
function smPhaseControl(){
 const active=mergedSM()?'merged':music.phase
 const buttons=Object.entries(smPhases).map(([key,label])=>
  `<button type="button" class="cursor-interaction" data-act="sm-phase-${key}" aria-pressed="${key===active}">${label}</button>`).join('')
 return `<div class="modes smPhases" role="group" aria-label="匹配阶段">${buttons}</div>`
}
// Match the server's distinction between fixed Technical songs and regular Expert aliases.
function scorePools(d){
 const result=[]
 if(d.k!==1)return result
 for(const {t,key,charts} of chosenTracks(d).values()){
  const phase=Number(key)
  const add=(difficulty,c,fixed=false)=>result.push({phase,live_track_id:t[0],live_setting_id:c[0],difficulty,technical_fixed:fixed})
  if(dailyTracks.has(t[0])){
   const source=smFixedChart(t)
   if(source)add(5,source,true)
   continue
  }
  for(const c of t[5]){
   if(!smRegular(c)||(charts&&!charts.has(c[0])))continue
   add(c[1],c)
   if(c[1]===4)add(5,c)
  }
 }
 return result
}
function scoreHints(){
 if(data.k!==1)return ''
 const list=[...chosenTracks().values()].filter(o=>o.key===placement())
 const n=list.filter(o=>dailyOnly(o.t)).length
 return `<div class="poolNote flex between"><span>日替曲仅进入 <b>Technical</b></span><span>${mergedSM()?'全程共用':poolTitle(music.phase)} · 已选 ${list.length} 首，含日替 ${n} 首</span></div>`
}
const trackCount=()=>new Set(data.songs.map(item=>songRef(data,item)?.[0]).filter(id=>id!=null)).size
const songCount=()=>'已选 '+trackCount()+' 首'
const initMusic=()=>({q:'',team:String(eventTeam()),attr:'0',page:0,size:'16',only:false,phase:'0',place:'',daily:false})
let music=initMusic()
function placement(){
 if(data.k===1)return mergedSM()?'0':music.phase
 if(data.k===5)return music.place.trim()
 return ''
}
function poolTitle(key){
 if(data.k===1)return smPhases[mergedSM()?'merged':String(key)]
 if(data.k===5)return key||'未填写地点'
 return poolNames[data.k]
}
function chosenTracks(d=data){
 const result=new Map()
 for(const entry of d.songs){
  const song=songRef(d,entry)
  if(!song)continue
  const key=songKey(d,entry),stamp=JSON.stringify([key,song[0]])
  let pick=result.get(stamp)
  if(!pick){
   pick={t:song,key,checked:true,charts:d.k===1?new Set():null}
   result.set(stamp,pick)
  }
  // A whole-track pick covers all old chart-specific selections for that track.
  if(pick.charts){
   if(typeof entry[1]==='number')pick.charts.add(entry[1])
   else pick.charts=null
  }
 }
 return result
}
function songIssue(){
 if(data.k===0&&data.songs.length!==1)return data.tokenCandidates?.length?'旧草稿有多首活动曲，请重新选择一首':'请选择一首活动曲'
 if(!data.songs.length)return '请至少勾选一首曲目'
 for(const entry of data.songs){
  const t=songRef(data,entry)
  if(!t)return trackListFailed||trackDetailFailed.size?'曲目资料加载失败，请重试':!tracksLoaded||trackDetailPromises.size?'曲目资料正在加载':'有曲目已失效，请取消后重选'
  if(!t[7]&&api.loadTrackDetail)return '「'+t[1]+'」'+(trackDetailFailed.has(t[0])?'谱面信息加载失败，请重试':'正在加载谱面信息')
  if(data.k===1&&smUnavailable(t))return '「'+t[1]+'」'+smUnavailable(t)+'，请取消后重选'
  if(data.k===5&&!entry[0].trim())return '请填写活动地点'
 }
 return ''
}

function songMatches(){
 const norm=x=>x.normalize('NFKC').toLowerCase().replace(/\s+/g,'')
 const q=norm(music.q),key=placement(),id=q.match(/^(?:(?:id|track):?|#)?(\d+)$/)
 const selected=chosenTracks()
 const list=music.only?[...selected.values()]:tracks.map(t=>({t,key,checked:selected.has(JSON.stringify([key,t[0]]))}))
 return list.filter(({t})=>(data.k!==1||!music.daily||dailyOnly(t))&&(music.only||(+music.team===-1||t[6]===+music.team)&&(!+music.attr||(t[5][0]?.[3]??0)===+music.attr))&&(id?t[0]===+id[1]:!q||norm(t[1]+' '+t[2]).includes(q)))
}
function trackCover(t){
 if(!trackImages[t[4]])return '<span class="coverPlaceholder" aria-hidden="true">♪</span>'
 return '<img alt="" src="'+trackImages[t[4]]+'" width="48" height="48">'
}
function songList(){
 const list=songMatches(),size=+music.size,pages=Math.ceil(list.length/size)
 music.page=Math.max(0,Math.min(music.page,pages-1))
 const start=music.page*size
 const pageItems=list.slice(start,start+size)
 const missingDetails=pageItems.filter(({t})=>!t[7]&&!trackDetailFailed.has(t[0])).map(({t})=>t[0])
 if(missingDetails.length&&api.loadTrackDetail){
  const current=data,previousTeam=eventTeam(data)
  void ensureTrackDetails(missingDetails).then(()=>{
   reconcileSongState(current,previousTeam)
   if(step!==2||screenMode!=='deploy')return
   const results=root.querySelector('#music-results')
   if(results)results.innerHTML=songList()
   const hints=root.querySelector('#pool-hints')
   if(hints)hints.innerHTML=data.k===0?tokenHints():scoreHints()
  })
 }
 const control=data.k===0?'type="radio" name="token-track"':'type="checkbox"'
 const entries=pageItems.map(({t,key,checked},i)=>{
  const duration=Math.floor(t[3]/60)+':'+String(t[3]%60).padStart(2,'0')
  const unavailable=data.k===1?smUnavailable(t):''
  const note=!t[7]?(trackDetailFailed.has(t[0])?'<small class="error">谱面信息加载失败，请重试</small>':'<small class="muted">正在加载谱面信息…</small>'):unavailable?'<small class="error">'+unavailable+'</small>':dailyOnly(t)?'<small class="dailyTag">'+smRoute(t)+'</small>':''
  return `<label class="track cursor-interaction"><input class="cursor-interaction" ${control} data-track="${t[0]}" data-pool="${esc(key)}" aria-label="${esc(t[1])}${key?' · '+esc(poolTitle(key)):''}" ${checked?'checked':unavailable?'disabled':''}>${trackCover(t)}<span class="songname"><strong>${esc(t[1])}</strong><small>#${t[0]}　${teamNames[t[6]]} · ${attrs[t[5][0]?.[3]??0]} · ${duration}${music.only&&key?' · '+esc(poolTitle(key)):''}</small>${note}</span></label>`
 }).join('')
 const stale=data.songs.map((entry,i)=>songRef(data,entry)?'':`<div class="flex between error">${songReferencePending()?'待加载':'已失效'} · ${esc(wholeSong()?entry:entry[1])}${btn('unsong-'+i,'移除','link')}</div>`).join('')
 return `${songLoadNotice()}${stale}<div class="songGrid">${!tracksLoaded?'<small>'+(trackListFailed?'曲目列表加载失败':'正在加载曲目列表…')+'</small>':entries||'<small>没有匹配的曲目</small>'}</div>
 <div class="flex between songPager"><small aria-live="polite">找到 ${list.length} 首</small><div class="flex"><select aria-label="每页曲目数" data-song="size" class="cursor-interaction">${[16,32,48].map(n=>`<option value="${n}" ${size===n?'selected':''}>每页 ${n} 首</option>`).join('')}</select>${music.page?btn('songprev','上一页','link'):''}<small>${pages?(music.page+1)+' / '+pages:''}</small>${music.page+1<pages?btn('songnext','下一页','link'):''}</div></div>`
}
function songsView(){
 const sel=(field,label,items,offset=0)=>`<select class="cursor-interaction" aria-label="${label}" data-song="${field}">${items.map((v,i)=>`<option value="${i+offset}" ${+music[field]===i+offset?'selected':''}>${v}</option>`).join('')}</select>`
 const dest=data.k===1?smPhaseControl():data.k===5?`<input aria-label="活动地点" data-song="place" placeholder="填写地点名称" maxlength="32" value="${esc(music.place)}">`:''
 const rule=data.k===0?tokenRule:wholeSong()?sharedRule():data.k===1?'':'分组方式待定'
 return `<div class="stack music">
 <div class="flex between"><div class="destination flex${data.k===1?' smDestination':''}"><h3>${poolNames[data.k]}${data.k===0?' · 限选一首':''}</h3>${music.only&&data.k!==1?'':dest}${rule?'<small>'+rule+'</small>':''}</div>
 <div class="flex">${data.k===1?`<label class="selectedOnly cursor-interaction"><input type="checkbox" data-song="daily" ${music.daily?'checked':''}>只看日替</label>`:''}<label class="selectedOnly cursor-interaction"><input type="checkbox" class="cursor-interaction" data-song="only" ${music.only?'checked':''}>只看已选</label></div></div>
 <div id="pool-hints">${data.k===0?tokenHints():scoreHints()}</div>
 <div class="songfilters trackFilters${music.only?' selectedSongSearch':''}"><input type="search" aria-label="搜索曲目" data-song="q" value="${esc(music.q)}" placeholder="曲名或曲目 ID">${music.only?'':songTeamFilter()+sel('attr','曲目属性',attrs)}</div>
 <div id="music-results" class="stack">${songList()}</div></div>`
}
root.addEventListener('input',e=>{
 const field=e.target.dataset.song
 if(!field||step!==2)return
 music.page=0
 if(field==='legacy'&&data.k===0){
  const id=+e.target.value
  if(data.tokenCandidates?.includes(id)&&byTrack.has(id)){
   selectTokenTrack(id);msg='';render();store()
  }
  return
 }
 if(field==='only'||field==='daily'){music[field]=e.target.checked;if(field==='only')music.q='';render();return}
 music[field]=e.target.value
 root.querySelector('#notice').textContent=''
 root.querySelector('#music-results').innerHTML=songList()
})
root.addEventListener('change',e=>{
 const node=e.target
 if(step!==2||!node.matches('input[data-track]'))return
 const id=+node.dataset.track,key=node.dataset.pool
 if(!byTrack.has(id)||node.disabled)return
 if(data.k===5&&!key){node.checked=false;root.querySelector('#notice').textContent='请先填写活动地点';root.querySelector('[data-song=place]')?.focus();return}
 const matches=entry=>songRef(data,entry)?.[0]===id&&songKey(data,entry)===key
 if(data.k===0)selectTokenTrack(id)
 else if(!node.checked)data.songs=data.songs.filter(entry=>!matches(entry))
 else if(!data.songs.some(matches))data.songs.push(wholeSong()?id:[key,'t'+id])
 msg='';render();store()
 if(!byTrack.get(id)?.[7]&&api.loadTrackDetail){
  void ensureTrackDetails([id]).then(()=>{
   if(step===2&&screenMode==='deploy'){render();store()}
  })
 }
 const next=[...root.querySelectorAll('input[data-track]')].find(el=>+el.dataset.track===id&&el.dataset.pool===key)
 next?.focus({preventScroll:true})
})
function songAction(act){
 if(data.k===0&&act==='token-clear')selectTokenTrack(null)
 else if(data.k===1&&act.startsWith('sm-phase-')){
  const key=act.slice('sm-phase-'.length)
  if(!Object.hasOwn(smPhases,key))return
  data.song_pool_mode=key==='merged'?'merged':'phased'
  if(key!=='merged')music.phase=key
  music.page=0
 }else if(act.startsWith('unsong-'))data.songs.splice(+act.slice(7),1)
 else music.page+=act==='songprev'?-1:1
}

function checkRef(ids){
 const dangling=data.rows.find(r=>outsideRef(r[3],ids))
 return dangling?'「'+groups[dangling[0]]+'」仍引用 '+prizeText(dangling[3])+'。请在奖励页更新此引用。':''
}
const rowsFor=g=>data.rows.filter(r=>r[0]===g)
const markEdit=g=>{if(data.files[g])data.files[g].edited=true}
function fileinput(g){return `<input type="file" hidden class="fileinput" data-category="${g}" id="rewardfile-${g}" accept=".csv,.xlsx" aria-label="${groups[g]}奖励表">`}
function prizeOptions(cur){
 const entries=basicChoices([cur])
 data.focus.forEach((id,i)=>entries.push(['u'+id,'焦点卡'+(i+1)+' · '+labelCard(id)]))
 for(const id of rewardCards().filter(id=>!data.focus.includes(id)))entries.push(['u'+id,'附加卡 · '+labelCard(id)])
 if(!entries.some(([k])=>k===cur))entries.push([cur,'请更换 · '+(prizeText(cur)||'失效引用')])
 entries.unshift(['@items','从道具管理选择…'])
 return entries.map(([k,v])=>`<option value="${esc(k)}" ${k===cur?'selected':''}>${esc(v)}</option>`).join('')
}
function rowEditor(g){
 const items=data.rows.map((r,i)=>({r,i})).filter(x=>x.r[0]===g)
 page=Math.min(page,Math.max(0,Math.ceil(items.length/6)-1))
 return `<div class="sheetgroup"><div class="flex between"><b>${groups[g]}　${items.length} 项</b>${btn('closegroup','返回全部类别','link')}</div>
 ${items.slice(page*6,page*6+6).map(({r:[g,a,b,p,n],i},j)=>{
 const input=(k,v,label)=>`<input type="number" min="1" step="1" aria-label="第 ${page*6+j+1} 行${label}" value="${esc(v)}" data-field="r${i}-${k}">`
 return `<div class="award"><div><div class="sub">${isRank(g)?'名次区间':g===4?'目标值':g===5?'地点任务编号':'累计 PT 门槛'}</div><div class="range">${input(1,a,'门槛或起始名次')}${isRank(g)?' 至 '+input(2,b,'截止名次'):''}</div></div><label>奖励内容<select data-field="r${i}-3">${prizeOptions(p)}</select></label><label>数量${input(4,n,'数量')}</label>${btn('del'+i,'移除','link')}</div>`
 }).join('')}<div class="flex between">${items.length<100?btn('items-add-'+g,'＋ 道具','link')+btn('add','＋ 添加奖励','link'):'每类最多 100 行'}${pager(items.length)}${btn('closegroup','完成编辑','main')}</div></div>`
}
function awards(){
 if(itemPick)return itemPickerView()
 if(batch)return preview()
 if(groupOpen!==null)return rowEditor(groupOpen)
 if(policyReview)return applicationScreen()
 return `<div class="cardSection"><div class="flex between"><h3>焦点活动卡</h3>${data.noFocus?'':btn("cards-toggle",cardsOpen?"收起社员管理":"选择社员",cardsOpen?"link":"")}</div>
 ${lineup()}</div>${cardsOpen&&!data.noFocus?'<!--directory-->':''}
 ${templateChoice()}
 <div class="flex between rewardHead"><h3>分项奖励</h3>${catalogInfo()}</div>
 <div id="file-note" role="status">${esc(info)}</div>
 ${available().map(g=>{
 const n=rowsFor(g).length,f=data.files[g],missing=checkRefFor(g)
 return `<section class="sheetrow"><div class="label"><span class="badge ${f&&!missing?'good':''}">${f&&!missing?'✓':isRank(g)?'榜':g===0?'PT':g===4?'共':'点'}</span><div><b>${groups[g]}</b><small class="${missing?'error':''}">${missing?'焦点卡已变更，请编辑奖励':f?esc(f.name)+(f.edited?' · 已修改':''):n?'手动配置':'未上传'}　${n} 项</small></div></div>
 <div class="flex filemenu">${n<100?btn('items-add-'+g,'＋ 道具','link'):''}${btn('sample-'+g,'导入格式','link')}${btn('group-'+g,n?'查看 / 编辑':'手动编辑','link')}${btn('import-'+g,ico('M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',15)+(f?'重新上传':'Excel / CSV'))}${fileinput(g)}</div></section>`
 }).join('')}`
}
function checkRefFor(g){return rowsFor(g).some(r=>outsideRef(r[3],data.focus))}
const times=()=>[0,1,2,3]
const auto=i=>i===3&&data.k===3
function derive(){
 if(data.k!==3)return
 const ms=Date.parse(data.times[1]+'Z')+86400000
 data.times[3]=Number.isFinite(ms)?new Date(ms).toISOString().slice(0,16):''
}
function dates(){
 return `<div class="flex">${data.k<5?btn('edit-rules','玩法规则'):'暂不支持发布'}${btn('preview-time','提前预告 '+(data.preview_minutes||0)+' 分钟')}</div><div class="times">${times().map(i=>`<label>${labels[i]}${auto(i)?' · 自动推算':''}<input data-field="t${i}" type="datetime-local" ${auto(i)?'readonly class="auto" step="1"':''} value="${esc(data.times[i])}"></label>`).join('')}</div><div class="box" id="date-note">${timeNote()}</div>`
}
function timeNote(){
 const issue=timeIssue()
 if(issue)return `<span class="error" role="alert">${issue}</span>`
 const [start,end,settle,close]=data.times.map(t=>Date.parse(t+'Z'))
 const span=ms=>{const m=ms/60000;return [Math.floor(m/1440)+' 天',Math.floor(m%1440/60)+' 小时',m%60+' 分钟'].filter(x=>!x.startsWith('0 ')).join(' ')||'0 分钟'}
 return `<div class="flex between"><span>活动时长　<b>${span(end-start)}</b></span><span>等待结算　<b>${span(settle-end)}</b></span><span>结算后展示　<b>${span(close-settle)}</b></span></div>`+(data.k===3?'Companion Match 在活动结束 24 小时后自动关闭页面。':'')
}
function timeIssue(){
 const order=times()
 for(let j=0;j<order.length;j++){
 const i=order[j],last=order[j-1],v=Date.parse(data.times[i]+'Z')
 if(!Number.isFinite(v)||v<28800000)return '请填写有效的'+labels[i]+'时间'
 if(j&&v<Date.parse(data.times[last]+'Z')+(i===1?1:0))return labels[i]+(i===1?'必须晚于':'不能早于')+labels[last]
 }
 return ''
}
function rewardIssue(rows=data.rows,lines=[],t=null,cards=rewardCards()){
 const at=i=>lines[i]??(i+1)
 const allowed=t?new Set(ruleChoices(t).map(([key])=>key)):null
 const valid=v=>/^[0-9]{1,10}$/.test(v)&&+v>0&&+v<=2147483647
 if(!rows.length)return '请至少添加一项奖励'
 for(const [i,[g,a,b,p,n]] of rows.entries()){
 const lead='第 '+at(i)+' 行'
 if(isItem(p)){
  if(!itemCatalog.has(p))return lead+'道具不存在或已归档 · '+p
  if(!(t?policyGroups(t.k):available()).includes(g))return lead+'奖励类别不适用于当前玩法'
 }else if(t){
  if(!policyGroups(t.k).includes(g)||!allowed.has(p))return lead+'奖励卡位不适用于该场景'
 }else if(!available().includes(g)||!(typeof p==='string'?cards.includes(+p.slice(1))&&index.has(+p.slice(1)):prizes[p]))return lead+'奖励不适用于当前玩法'
 if(!valid(a)||!valid(n))return lead+'门槛、起始名次和数量须为正整数'
 if(isRank(g)&&(!valid(b)||+a>+b))return lead+'名次区间无效'
 for(const [j,[h,c,d,q]] of rows.slice(0,i).entries()){
 if(g!==h)continue
 const exact=+a===+c&&(!isRank(g)||+b===+d)
 if(exact&&p===q)return lead+'与第 '+at(j)+' 行奖励重复，请合并数量'
 if(isRank(g)&&!exact&&+a<=+d&&+c<=+b)return lead+'与第 '+at(j)+' 行的名次区间重叠'
 }
 }
 return ''
}
// Upload and crop use the full PNG canvas. Display and texture sizes are preview metadata.
const artSource={w:1380,h:640}
const specs=[
 {title:'活动 Banner',...artSource,dw:428,dh:170,tw:1024,th:256,path:'M3 5h18v14H3zM6 15h7M6 11h4M16 9h2v6h-2z'},
 {title:'活动首页背景',...artSource,dw:1386,dh:640,tw:2048,th:1024,path:'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M17 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0'}
]
const size=(w,h)=>w+' × '+h+' px'
const target=i=>size(specs[i].w,specs[i].h)
const gameSize=i=>size(specs[i].dw,specs[i].dh)
const actualSize=i=>current(i)?size(current(i).output.width,current(i).output.height):target(i)
const texture=i=>size(specs[i].tw,specs[i].th)
const canv=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h})
const artCache=new Map(),current=i=>artCache.get(data.art[i])
let editor=null,atlas=null,pan=null,mode=['fixed','fixed'],retry=[null,null],artErrors=['',''],reading=null
const center=()=>({zoom:100,x:0.5,y:0.5})
function syncArt(){
 mode=specs.map((_,i)=>current(i)?.mode||'fixed')
 retry=[null,null];artErrors=['',''];editor=null;atlas=null;pan=null;reading=null
}
function sweep(){
 for(const id of artCache.keys())if(!data.art.includes(id)&&!draft?.art.includes(id))artCache.delete(id)
}
function artIssue(){
 const missing=specs.filter((_,i)=>!current(i)).map(t=>t.title)
 return missing.length?'部署前请补充'+missing.join('和'):''
}
function assetTile(s,i){
 const image=current(i),fixed=mode[i]==='fixed'
 const tab=(v,t)=>`<button class="cursor-interaction" type="button" data-act="art-${v}-${i}" aria-pressed="${mode[i]===v}">${t}</button>`
 const legacy=image&&actualSize(i)!==target(i)
 const note=artErrors[i]||(legacy?'已保留旧版素材 '+actualSize(i)+'。更换或重新裁切后使用 '+target(i)+'。':'')
 return `<section class="asset">
 <div class="flex between"><div class="flex"><span class="mark">${ico(s.path,19)}</span><h3>${s.title}</h3></div><small class="${image?'ok':''}">${reading===i?'读取中…':image?'✓ 已就绪':data.art[i]?'请重新选择':'未上传'}</small></div>
 <div class="modes" role="group" aria-label="${s.title}上传模式">${tab('fixed','固定尺寸')}${tab('crop','自由裁切')}</div>
 <input type="file" id="artFile${i}" accept="image/png,.png" aria-label="选择${s.title}" hidden>
 <button type="button" class="drop cursor-interaction ${image?'loaded':''}" data-drop="${i}" data-act="art-pick-${i}" aria-label="${image?'更换':'上传'}${s.title}">
 ${image?`<canvas class="checker" data-display="${i}"></canvas>`:`${ico('M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',25)}<strong>点击上传或拖入图片</strong><small>${fixed?'PNG　'+target(i):'PNG · 裁切为 '+target(i)}</small>`}
 </button>
 ${image?`<small class="name">${esc(image.name)}　·　${image.mode==='fixed'?'固定尺寸':'已裁切'}</small>`:''}
 ${note?`<div class="asset-note" role="alert">${esc(note)}${retry[i]?btn('art-retry-'+i,'用这张图自由裁切','link'):''}</div>`:''}
 <div class="stack"><div class="spec"><span class="muted">${fixed?'固定上传尺寸':'裁切输出尺寸'}</span><b>${target(i)}</b></div><div class="spec"><span class="muted">游戏显示尺寸</span><span>${gameSize(i)}</span></div><div class="spec"><span class="muted">底层纹理尺寸</span><span>${texture(i)}</span></div></div>
 <div class="flex asset-tools between">${image?btn('art-pick-'+i,'更换','link')+btn('art-adjust-'+i,'调整裁切','link')+btn('art-texture-'+i,'查看纹理','link')+btn('art-remove-'+i,'移除','link error'):`<small>${fixed?'原图尺寸须完全一致':'等比缩放，拖动取景'}</small>${btn('art-demo-'+i,'试用示例图','link')}`}</div>
 </section>`
}
function artwork(){
 if(editor){
 const {i,src,frame}=editor
 const control=(key,text)=>`<label><span class="flex between">${text}<output id="percent-${key}"></output></span><input type="range" data-adjust="${key}" min="${key==='zoom'?100:0}" max="${key==='zoom'?500:100}" step="1"></label>`
 return `<div class="cropbox"><div class="stack">
 <div class="cropstage checker"><canvas id="crop-view" aria-label="裁切预览"></canvas></div>
 <small>拖动图片调整位置，或用滑块微调。裁切框比例固定。</small>
 </div><div class="stack"><h3>${specs[i].title}</h3><small>原图　${size(src.width,src.height)}<br>输出　${target(i)}</small>${control('zoom','缩放')}${control('x','水平位置')}${control('y','垂直位置')}${btn('art-reset','重置裁切','link')}</div></div>
 <div class="sub" id="quality" role="status"></div><div class="flex artright">${btn('art-cancel','取消')}${btn('art-confirm','确认裁切','main')}</div>`
 }
 if(atlas!==null){
 const i=atlas
 return `<div class="atlas"><div class="flex between"><h3>${specs[i].title}</h3><span>${texture(i)}</span></div><canvas class="checker" id="texture-view" aria-label="底层纹理预览"></canvas><p class="sub">左上角为 ${gameSize(i)} 的游戏显示区域。${i===0?"预览时去除 Banner 外围的透明留白，原图保留完整画布。":""}棋盘格表示透明像素。</p><div class="flex artright">${btn('art-close','返回素材','main')}</div></div>`
 }
 return `<div class="eventName"><label>活动名称<input type="text" data-field="name" maxlength="48" required placeholder="填写本期活动名称" value="${esc(data.name)}"></label></div>
 <div class="artgrid">${specs.map(assetTile).join('')}</div><div class="hint">${ico('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5M12 7h.01',16)}两张图均按 ${target(0)} 的完整画布上传，Banner 可保留透明边距。草稿会在当前浏览器中保存原图和裁切位置。</div>`
}

function copyImage(node,src){
 node.width=src.width;node.height=src.height
 node.getContext('2d').drawImage(src,0,0)
}
// Only the texture preview trims transparent padding. Keep the saved canvas intact.
function bannerBounds(src){
 const {width:w,height:h}=src
 const pixels=src.getContext('2d').getImageData(0,0,w,h).data
 let l=w,t=h,r=-1,b=-1
 for(let y=0,p=3;y<h;y++){
  for(let x=0;x<w;x++,p+=4){
   if(!pixels[p])continue
   if(x<l)l=x
   if(x>r)r=x
   if(y<t)t=y
   b=y
  }
 }
 return r<0?[0,0,w,h]:[l,t,r-l+1,b-t+1]
}
function drawTexture(node,i){
 const src=current(i).output,{tw,th,dw,dh}=specs[i]
 const [x,y,w,h]=i===0?bannerBounds(src):[0,0,src.width,src.height]
 const scale=Math.min(dw/w,dh/h),width=Math.round(w*scale),height=Math.round(h*scale)
 node.width=tw;node.height=th
 const ctx=node.getContext('2d')
 ctx.imageSmoothingQuality='high'
 ctx.drawImage(src,x,y,w,h,Math.floor((dw-width)/2),Math.floor((dh-height)/2),width,height)
}
function rect({src,i,frame:f},{w,h}=specs[i]){
 const scale=Math.max(w/src.width,h/src.height)*f.zoom/100
 const sw=Math.min(src.width,w/scale),sh=Math.min(src.height,h/scale)
 return {sx:(src.width-sw)*f.x,sy:(src.height-sh)*f.y,sw,sh,scale}
}
function paint(dst,edit,dimensions=specs[edit.i]){
 const {w,h}=dimensions,{sx,sy,sw,sh}=rect(edit,dimensions)
 dst.width=w;dst.height=h
 const ctx=dst.getContext('2d')
 ctx.imageSmoothingQuality='high'
 ctx.drawImage(edit.src,sx,sy,sw,sh,0,0,w,h)
}
function updateCrop(){
 paint(root.querySelector('#crop-view'),editor)
 const {frame,src}=editor,r=rect(editor)
 root.querySelectorAll('[data-adjust]').forEach(el=>{
 const k=el.dataset.adjust,value=k==='zoom'?frame.zoom:Math.round(frame[k]*100)
 el.value=value;el.disabled=k==='x'&&src.width-r.sw<0.001||k==='y'&&src.height-r.sh<0.001
 root.querySelector('#percent-'+k).textContent=value+'%'
 })
 root.querySelector('#quality').textContent=r.scale>1.00001?'当前选区小于输出尺寸，放大后可能变模糊。':''
}
function showArt(){
 if(editor)updateCrop()
 if(atlas!==null)drawTexture(root.querySelector('#texture-view'),atlas)
 for(const node of root.querySelectorAll('[data-display]'))copyImage(node,current(+node.dataset.display).output)
}
function commitArt(item){
 const {i,src,frame,name}=item,{w,h}=specs[i]
 const output=canv(w,h)
 if(frame)paint(output,item)
 else copyImage(output,src)
 const id=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
 artCache.set(id,{i,src,frame,name,file:item.file,output,mode:frame?'crop':'fixed'})
 data.art[i]=id;mode[i]=frame?'crop':'fixed';artErrors[i]='';retry[i]=null
 editor=null;pan=null;msg='';sweep();render();store()
}
function beginCrop(item){
 editor={...item,frame:item.frame?{...item.frame}:center()}
 pan=null;msg='';render()
}
function receive(item){
 const {i,src}=item,{w,h}=specs[i]
 if(mode[i]==='crop')return beginCrop(item)
 if(src.width!==w||src.height!==h){
 retry[i]=item
 artErrors[i]='原图 '+size(src.width,src.height)+'，固定尺寸需要 '+target(i)+'。'
 render();return
 }
 commitArt(item)
}
async function uploadArt(i,file){
 if(!file||reading!==null||step!==4||editor||atlas!==null)return
 reading=i;msg='';retry[i]=null;artErrors[i]='';render()
 try{
 if(file.size>20*1024*1024)fail('单张 PNG 不能超过 20 MiB。')
 const head=new Uint8Array(await file.slice(0,24).arrayBuffer())
 if(head.length<24||![137,80,78,71,13,10,26,10].every((b,j)=>head[j]===b))fail('请选择 PNG 图片。')
 const view=new DataView(head.buffer)
 if(view.getUint32(16)*view.getUint32(20)>48000000)fail('原图过大，请先缩小至 4800 万像素以内。')
 const src=await createImageBitmap(file)
 if(reading!==i){src.close();return}
 reading=null
 receive({i,src,file,name:file.name.slice(0,160)})
 }catch(err){
 reading=null;artErrors[i]=/[一-鿿]/.test(err.message)?err.message:'无法读取图片，请检查 PNG 文件。';render()
 }
}
function demoArt(i){
 const {w,h}=specs[i],src=canv(w,h),ctx=src.getContext('2d')
 const g=ctx.createLinearGradient(0,0,w*.45,h)
 g.addColorStop(0,'#282562');g.addColorStop(.5,'#836ccf');g.addColorStop(.83,'#ff9d98');g.addColorStop(1,'#ffdb9e')
 ctx.fillStyle=g;ctx.fillRect(0,0,w,h)
 ctx.fillStyle='#fff3d4'
 for(let n=0;n<55;n++){
 const x=(n*83.21%100)/100*w,y=(n*29.37%61)/100*h,r=h*(n%6===0?.007:.0025)
 ctx.fillRect(x-r*2,y-r/2,r*4,r);ctx.fillRect(x-r/2,y-r*2,r,r*4)
 }
 ctx.beginPath();ctx.arc(w*.76,h*.49,h*.22,0,Math.PI*2);ctx.fill()
 for(let n=0;n<4;n++){
 ctx.fillStyle=['#a17cca','#7e66b7','#524996','#262761'][n]
 ctx.beginPath();ctx.moveTo(0,h)
 for(let x=0;x<=w;x++)ctx.lineTo(x,h*(.67+n*.078+.06*Math.sin(x/w*9+n*1.5)+.052*Math.sin(x/w*18+n)))
 ctx.lineTo(w,h);ctx.fill()
 }
 if(!i){
 ctx.scale(w/428,w/428)
 ctx.fillStyle='#fff';ctx.font='600 11px sans-serif';ctx.fillText('N P P S 4     /     E V E N T',23,48)
 ctx.font='bold 29px Microsoft YaHei, sans-serif';ctx.fillText(data.name||'星光音乐会',21,90,w*.56)
 }
 receive({src,i,name:'示例素材 · '+specs[i].title})
}
root.addEventListener('change',e=>{
 if(e.target.id?.startsWith('artFile'))uploadArt(+e.target.id.slice(-1),e.target.files[0])
})
for(const event of ['dragover','dragleave','drop'])root.addEventListener(event,e=>{
 const drop=e.target.closest('[data-drop]')
 if(!drop)return
 e.preventDefault();drop.classList.toggle('over',event==='dragover')
 if(event==='drop')uploadArt(+drop.dataset.drop,e.dataTransfer?.files[0])
})
root.addEventListener('input',e=>{
 const k=e.target.dataset.adjust
 if(!k||!editor)return
 editor.frame[k]=+e.target.value/(k==='zoom'?1:100);updateCrop()
})
root.addEventListener('pointerdown',e=>{
 const node=e.target.closest('.cropstage')
 if(!node||!editor||!e.isPrimary||e.button!==0)return
 node.setPointerCapture(e.pointerId)
 pan={id:e.pointerId,x:e.clientX,y:e.clientY,f:{...editor.frame},bounds:node.getBoundingClientRect()}
})
root.addEventListener('pointermove',e=>{
 if(!editor||!pan||pan.id!==e.pointerId)return
 const {sw,sh}=rect(editor),{src,frame}=editor
 const move=(v,delta,excess)=>excess>1e-8?Math.min(1,Math.max(0,v-delta/excess)):v
 frame.x=move(pan.f.x,(e.clientX-pan.x)/pan.bounds.width,src.width/sw-1)
 frame.y=move(pan.f.y,(e.clientY-pan.y)/pan.bounds.height,src.height/sh-1)
 updateCrop()
})
for(const ev of ['pointerup','pointercancel','lostpointercapture'])root.addEventListener(ev,e=>{if(pan?.id===e.pointerId)pan=null})
function artAction(act){
 const [,cmd,index]=act.split('-'),i=Number(index)
 if(cmd==='pick'){root.querySelector('#artFile'+i).click();return}
 if(cmd==='demo')return demoArt(i)
 if(cmd==='retry')return beginCrop(retry[i])
 if(cmd==='adjust')return beginCrop(current(i))
 if(cmd==='cancel'){editor=null;pan=null}
 if(cmd==='reset'){editor.frame=center();updateCrop();return}
 if(cmd==='confirm')return commitArt(editor)
 if(cmd==='texture')atlas=i
 if(cmd==='close')atlas=null
 if(cmd==='remove'){data.art[i]=null;mode[i]='fixed';retry[i]=null;artErrors[i]='';sweep()}
 if(cmd==='crop'||cmd==='fixed'){
 if(cmd==='crop'&&(retry[i]||current(i)))return beginCrop(retry[i]||current(i))
 if(cmd==='fixed'&&current(i)?.frame){
 const {src,name}=current(i)
 if(src.width===specs[i].w&&src.height===specs[i].h)return commitArt({i,src,name,file:current(i)?.file})
 artErrors[i]='请选择 '+target(i)+' 的 PNG 替换。当前裁切图会保留到替换成功。'
 }else artErrors[i]=''
 mode[i]=cmd
 }
 render()
 if(cmd==='remove')store()
}
const nameIssue=()=>data.name.trim()?'':'请填写活动名称'
const issues=()=>[kinds[data.k]?'':'请选择活动类型','',songIssue(),[rosterIssue(data.focus,data.multi),policyIssue()||checkRef(data.focus)||rewardIssue()].filter(Boolean).join('，'),[nameIssue(),artIssue()].filter(Boolean).join('，'),timeIssue()]
const sectionIcons=[
 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 'M3 5h18v14H3zM8 11a2 2 0 1 0 0-4 2 2 0 1 0 0 4M5 16a3 3 0 0 1 6 0M14 10h4M14 14h3',
 kinds[0][3],
 'M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9C12 1 4 1 5 6q0 3 7 3C12 1 20 1 19 6q0 3-7 3',
 specs[0].path,
 'M12 22a10 10 0 1 0 0-20 10 10 0 1 0 0 20M12 6v6l4 2',
 'M9 5H5v16h14V5h-4M9 3h6v4H9zM8 14l3 3 5-6'
]
let pendingSection=null,cardsOpen=false
function sectionTabs(){
 if(finished)return ''
 const tabs=pages.map(i=>`<button type="button" class="cursor-interaction" data-act="tab${i}" aria-pressed="${step===i||step===7&&i===6}">${ico(sectionIcons[i],18)}${steps[i]}</button>`).join('')
 const prompt=pendingSection===null?'':`<div class="switchPrompt flex between" role="alert"><span>${editor?'当前裁切':policyReview?'奖励模板预览':'导入预览'}尚未应用。</span><div class="flex">${btn('stayHere','继续编辑','link')}${btn('leaveHere','放弃并切换')}</div></div>`
 return `<nav class="configTabs" aria-label="活动配置">${tabs}</nav>${prompt}`
}
function navigateTo(i,discard=false){
 if(i===1){i=3;cardsOpen=true}
 if(i===step||!pages.includes(i))return
 if(!discard&&(editor||policyReview||batch&&!batch.error&&!batch.sample)){
  pendingSection=i
  return
 }
 // Only confirmed imports and crops are part of the event. Row edits already live in data.
 pendingSection=null;pending=null;batch=null;policyReview=null;groupOpen=null;page=0
 editor=null;pan=null;atlas=null;itemPick=null;slotPickTarget=null
 step=i
 if(i===2||i===6)void hydrateSongState(data).then(()=>{if(step===i&&screenMode==='deploy')render()})
 if(i===3||i===6){
  void ensureItems().then(()=>{if(step===i&&screenMode==='deploy')render()}).catch(()=>{})
  hydrateEventCards(data,()=>step===i&&screenMode==='deploy')
 }
}
function missingSections(problems){
 const items=problems.map((why,i)=>why?`<button class="cursor-interaction" type="button" data-act="fix${i}"><b>${steps[i]}</b><span>${esc(why)}</span><strong>去完善 ›</strong></button>`:'').filter(Boolean)
 return items.length?`<section class="checklist" aria-label="待完善的配置"><h3>还有 ${items.length} 项配置待完善，可先保存草稿</h3>${items.join('')}</section>`:''
}
const pages=[0,2,3,4,5,6]
const arrow=dir=>ico(dir<0?'M15 6l-6 6 6 6':'M9 6l6 6-6 6',17)
const compactEdit=()=>!!(itemPick||batch||groupOpen!==null||policyReview||editor||atlas!==null)
const canSave=()=>screenMode==='deploy'&&!finished&&step!==7
function deploymentActions(){
 if(step===7)return btn('back',arrow(-1)+' 上一页 · 核对配置','jump')+btn('next','确认提交配置','main')
 const pos=pages.indexOf(step),prev=pages[pos-1],next=pages[pos+1]
 const back=btn(pos?'tab'+prev:'hub-home',arrow(-1)+'<span>上一页</span><b>'+(pos?steps[prev]:'活动配置')+'</b>','jump')
 if(step!==6)return back+btn('tab'+next,'<span>下一页</span><b>'+steps[next]+'</b>'+arrow(1),'jump main')
 const deploy='<span>下一页</span><b>确认提交</b>'+arrow(1)
 return back+(issues().some(Boolean)?'<button class="main jump" type="button" disabled>'+deploy+'</button>':btn('next',deploy,'main jump'))
}
function resetDescription(){
 if(step===0){
  const impact=data.k!==0&&(data.songs.length||data.rows.some(r=>!available(0).includes(r[0])))
  return '活动类型将恢复为 Token Collection，团体恢复为 μ\'s。'+(impact?'切换玩法还会清空曲目及不适用的奖励类别。':'')
 }
 return ({2:'清空本期全部已选曲目和选曲筛选。'+(data.k===1?'恢复分阶段选曲。':''),3:'清空焦点卡、本期奖励、导入记录与模板关联，恢复多人活动。已保存的奖励模板将保留。',4:'清空活动名称、Banner 和首页背景。',5:'四个时间点将恢复为新建活动时的默认值。'})[step]
}
function openDialog(content,cls=''){
 const dialog=document.createElement('dialog')
 dialog.className='eventDialog '+cls
 dialog.innerHTML=content
 dialog.setAttribute('aria-label',dialog.querySelector('h3').textContent)
 root.append(dialog)
 dialog.addEventListener('close',()=>dialog.remove(),{once:true})
 dialog.showModal()
 return dialog
}
function requestReset(){
 const d=openDialog(`<h3>重置「${steps[step]}」？</h3><p>${resetDescription()}已保存的草稿会保留。</p><div class="flex">${btn('close-dialog','取消')}${btn('confirm-reset','确认重置','dangerBtn')}</div>`)
 d.querySelector('button').focus()
}
function clearPage(){
 const fresh=defaults(0)
 if(step===0){
  if(data.k!==fresh.k)choose(fresh.k)
  setEventTeam(fresh.team)
 }else if(step===2){
  data.songs=[];delete data.tokenCandidates
  if(data.k===1)data.song_pool_mode='phased'
  music=initMusic()
 }else if(step===3){
  Object.assign(data,{multi:true,focus:[],files:{},rows:[]})
  delete data.policy;delete data.additional;delete data.noFocus
  policyChoice='';cardsOpen=false;clearDirectory()
 }else if(step===4){
  data.name='';data.art=[null,null];syncArt();sweep()
 }else if(step===5){
  data.times=fresh.times;derive()
 }
 groupOpen=null;pending=null;pendingSection=null;batch=null;itemPick=null;policyReview=null;page=0;msg='';info=''
}
function titleBlock(title,caption){
 const reset=step<6&&!compactEdit()?btn('page-reset',ico('M3 4v6h6M3.5 10A9 9 0 1 1 4 16',15)+'重置本页','resetPage'):''
 return `<div class="title flex between"><h2>${title}</h2><div class="titleAside flex">${caption?'<span class="sub">'+caption+'</span>':''}${reset}</div></div>`
}

function reviewPortrait(id){
 const c=index.get(id)
 const src=c?.[12]?.avatar||(id<1000001?memberService.previewUrl('units/official/'+id+'/avatar_normal.png','thumb'):'')
 if(!src)return ''
 return '<img class="reviewAvatar" alt="" onerror="this.hidden=true" src="'+esc(src)+'">'
}
function reviewSongs(){
 const all=[...chosenTracks().values()]
 const notice=songLoadNotice()
 if(!all.length)return notice+(data.k===0&&data.tokenCandidates?.length?'<small>旧草稿有 '+data.tokenCandidates.length+' 首候选曲目，待选择一首</small>':'<small>未选择曲目</small>')
 const isSM=data.k===1
 const pool=scorePools(data)
 const rows=all.map(({t,key})=>{
  const difficulties=isSM?[...new Set(pool.filter(r=>r.phase===Number(key)&&r.live_track_id===t[0]).map(r=>r.difficulty))]:[]
  const gaps=data.k===0?tokenGaps(t):[]
  const rule=dailyOnly(t)?smRoute(t):difficulties.map(d=>smDifficulties[d-1]).join(' · ')
  return `<div class="songSample" data-song-id="${t[0]}" data-levels="${difficulties.join(' ')}">
   ${trackCover(t)}<div><b>${esc(t[1])}</b><small>${key?esc(poolTitle(key))+' · ':''}#${t[0]} · ${esc(teamNames[t[6]])} · ${attrs[t[5][0]?.[3]??0]}</small>
   ${isSM&&smUnavailable(t)?'<small class="error">'+smUnavailable(t)+'</small>':rule?'<small class="'+(dailyOnly(t)?'dailyTag':'')+'">'+esc(rule)+'</small>':''}
   ${gaps.length?'<small class="error">曲库缺少 '+gaps.join('、')+'</small>':''}</div></div>`
 }).join('')
 const info=isSM?`<div class="flex between"><small>${mergedSM()?'统一阶段 · 全程共用一份曲池':'分阶段 · 按难度预览匹配曲池'}</small><select data-review-level aria-label="预览 SM 难度"><option value="0">全部难度</option>${smDifficulties.map((v,i)=>'<option value="'+(i+1)+'">'+v+'</option>').join('')}</select></div>`:
 data.k===0?'<small>'+tokenRule+'</small>':wholeSong()?'<small>'+sharedRule()+'</small>':''
 return notice+info+'<div class="sampleGrid songsPreview">'+rows+'</div><small id="noPreviewTracks" hidden>当前难度没有曲目</small>'
}
root.addEventListener('change',ev=>{
 if(!ev.target.matches('[data-review-level]'))return
 const level=ev.target.value
 const nodes=[...root.querySelectorAll('.songSample')]
 for(const node of nodes)node.hidden=level!=='0'&&!node.dataset.levels.split(' ').includes(level)
 root.querySelector('#noPreviewTracks').hidden=nodes.some(node=>!node.hidden)
})
function reviewCards(){
 const cards=rewardCards().map(id=>{
  const c=index.get(id),pos=data.focus.indexOf(id)
  if(!c)return '<small class="error">'+esc(labelCard(id))+'</small>'
  return `<div class="focusSample">${reviewPortrait(id)}<div><small>${pos>=0?'焦点卡 '+(pos+1):'附加奖励卡'} · ${esc(c[5])} · ${esc(c[6])}</small><b>${esc(c[3])}${c[4]?' · '+esc(c[4]):''}</b><small>No.${c[1]} · ID ${c[0]} · ${esc(c[7])}</small></div></div>`
 }).join('')
 return '<div class="flex between"><b>'+(data.noFocus?'无活动卡':data.multi?'多人活动':'单人活动')+' · 焦点卡 '+data.focus.length+' 张</b><small>'+esc(policyState(data))+'</small></div><div class="sampleGrid">'+(cards||(data.noFocus?'':'<small>尚未选择社员</small>'))+'</div>'
}
function reviewRewards(){
 const all=[...new Set([...available(),...data.rows.map(r=>r[0])])]
 return reviewCards()+all.map(g=>{
  const rows=rowsFor(g),file=data.files[g]
  const origin=file?esc(file.name)+(file.edited?' · 已修改':''):rows.length?'手动配置':'未配置'
  const head=`<div class="flex between"><b>${esc(groups[g])} · ${rows.length} 项</b><small>${origin}</small></div>`
  if(!rows.length)return '<div class="rewardSample">'+head+'</div>'
  const label=isRank(g)?'名次区间':g===4?'共同目标':g===5?'任务编号':'累计 PT'
  const lines=rows.map(([,a,b,p,n])=>`<tr><td>${esc(a||'—')}${isRank(g)?' – '+esc(b||'—'):''}</td><td>${esc(prizeText(p)||'待选择')}</td><td>× ${esc(n||'—')}</td></tr>`).join('')
  return `<div class="rewardSample">${head}<div class="jpTierList"><table><thead><tr><th>${label}</th><th>奖励内容</th><th>数量</th></tr></thead><tbody>${lines}</tbody></table></div></div>`
 }).join('')
}
function reviewArt(){
 const list=specs.map((spec,i)=>{
  const image=current(i)
  const display=image?`<button type="button" class="zoomArt" data-act="zoom-${i}" aria-label="放大${spec.title}"><canvas class="checker" data-display="${i}"></canvas><span>${ico('M10 17a7 7 0 1 1 0-14 7 7 0 1 1 0 14M15 15l6 6M7 10h6m-3-3v6',16)} 放大</span></button>`:'<div class="emptyArt">待上传</div>'
  return `<div class="reviewImage"><div class="flex between"><b>${spec.title}</b><small>${actualSize(i)}</small></div>${display}<small>${image?esc(image.name)+' · '+(image.mode==='crop'?'已裁切':'固定尺寸')+' · ':''}游戏显示 ${gameSize(i)} · 底层纹理 ${texture(i)}</small></div>`
 }).join('')
 return '<div class="sampleGrid">'+list+'</div>'
}
function zoomArt(i){
 const image=current(i)
 if(!image)return
 const dlg=openDialog(`<div class="flex between"><h3>${specs[i].title} · ${actualSize(i)}</h3>${btn('close-dialog','关闭','link')}</div><canvas class="checker"></canvas>`,'zoomDialog')
 copyImage(dlg.querySelector('canvas'),image.output)
}
function summary(){
 const problems=issues()
 const group=(i,name,content)=>`<section class="summary reviewSection"><div class="flex between"><h3>${ico(sectionIcons[i],17)}${name}</h3>${step===6?btn('edit'+i,'修改','link'):''}</div>${content}</section>`
 const dates=times().map(i=>`<div><small>${labels[i]}${auto(i)?' · 自动':''}</small><b>${esc(format(data.times[i]))}</b></div>`).join('')
 const basic=`<div class="reviewMeta"><div><small>活动类型</small><b>${kinds[data.k][1]}</b></div><div><small>活动团体</small><b>${teamNames[eventTeam()]}</b></div><div><small>保存位置</small><b>本地覆盖</b></div></div>`
 return `<div class="reviewPanel">${step===6?missingSections(problems):''}
 ${group(0,'活动类型',basic)}
 ${group(2,'配置曲目 · '+songCount(),reviewSongs())}
 ${group(3,'配置奖励 · '+data.rows.length+' 项',reviewRewards())}
 ${group(4,'活动素材','<div class="reviewName"><small>活动名称</small><b>'+esc(data.name.trim()||'待填写')+'</b></div>'+reviewArt())}
 ${group(5,'活动时间 · UTC+8','<div class="reviewMeta moments">'+dates+'</div><div class="box">'+timeNote()+'</div>')}
 ${step===7?'<div class="box"><b>确认提交配置</b><br>提交活动配置，只上传有变更的成品图。不会启动排期或发奖。</div>':!problems.some(Boolean)&&!same()?'<small>进入部署确认页时会保存当前配置。</small>':''}</div>`
}
// Reward policies are independent of an event. Only an explicit application copies their rows.
const policyTypes=[
 ['1 张 SR','累计 PT 与 PT 排名使用同一张焦点 SR。','',1,'SR'],
 ['2 张 SR','累计 PT 使用焦点卡 1，PT 排名使用焦点卡 2。','',2,'SR'],
 ['四人 SR','累计 PT 使用焦点卡 1、2，PT 排名使用焦点卡 3、4。','',4,'SR'],
 ['1 张 UR','累计 PT 和 PT 排名使用同一张 UR。神秘 SSR 和复刻 SR 单独绑定。','',1,'UR'],
 ['2 张 SR ＋ 转校生 SSR','累计 PT 和 PT 排名分别使用焦点卡 1、2，各附一张转校生 SSR。','',2,'SR'],
 ['单人 · 自定义','一位焦点社员，稀有度不限。','',1,''],
 ['多人 · 自定义','至少两位焦点社员，稀有度不限。','',0,''],
 ['7 张 SR','按首次发放顺序绑定。累计 PT 使用焦点卡 1–5，PT 排名使用焦点卡 6、7。','',7,'SR'],
 ['3 张 UR','累计 PT 依次发放焦点卡 1、2、3，PT 排名包含三张 UR。复刻 SR 单独绑定。','',3,'UR'],
 ['0 张 · 无活动卡','大感谢祭特别场景，累计 PT 和排名奖励均不需要活动卡。','',0,'']
]
const jpOrder=[0,3,1,4,8,7,9]
const jpEntry=(k,v)=>jpRewards[k+'-'+v]
const jpPresets=k=>jpOrder.filter(v=>jpEntry(k,v))
const jpTitle=(k,t)=>'第 '+t.num+' 期'+(k===0&&!/^第\d+次收集活动$/.test(t.name)?' · '+t.name:'')
const jpUrl=t=>'https://moegirl.icu/LoveLive%21%E5%AD%A6%E5%9B%AD%E5%81%B6%E5%83%8F%E7%A5%AD/'+encodeURIComponent(t.name.replaceAll(' ','_')).replaceAll("'",'%27')
const bonusSlots={a1:['神秘 SSR','SSR'],a2:['复刻 SR · 累计','SR'],a3:['复刻 SR · 排名','SR'],a4:['转校生 SSR · 累计','SSR'],a5:['转校生 SSR · 排名','SSR']}
const policyGroups=k=>available(k).filter(g=>g<=3)
const builtId=(k,v)=>'jp-'+k+'-'+v
const isBuiltin=id=>id.startsWith('jp-')
const number=n=>(+n).toLocaleString('en-US')
const periodTitle=g=>g===0?'累计 PT 奖励':groups[g]+'奖励'
const tierLabel=([g,a,b])=>isRank(g)?number(a)+'–'+number(b)+' 名':number(a)+' PT'
const slotTitle=p=>isItem(p)?itemText(p):typeof p==='number'?prizes[p]:bonusSlots[p]?.[0]||'焦点卡'+p.slice(1)
const possiblePeople=memberService.peopleCount||286
const requiredPeople=t=>t.variant===6?Number(t.people)||0:policyTypes[t.variant][3]
const slotCount=t=>t.variant===9?0:Math.min(possiblePeople,Math.max(1,Math.trunc(requiredPeople(t)||Math.max(4,data.focus.length,...(t.rows||[]).map(r=>/^s\d+$/.test(r[3])?+r[3].slice(1):0)))))
function policyExample(k,v){
 const ref=jpEntry(k,v)
 if(!ref)return null
 const [name,note]=policyTypes[v]
 const rows=ref.pt.map(([pt,id,n])=>row(0,pt,0,id,n)).concat(ref.rank.map(([lo,hi,id,n])=>row(1,lo,hi,id,n)))
 return {id:builtId(k,v),k,variant:v,name,note,v:1,rows}
}
const jpReference=t=>isBuiltin(t.id)?jpEntry(t.k,t.variant):null
const resolvedRows=t=>Array.isArray(t.rows)?t.rows:(isBuiltin(t.id)&&t.v===1?policyExample(t.k,t.variant)?.rows??[]:[])
const tierCount=(t,g)=>new Set(resolvedRows(t).filter(r=>r[0]===g&&+r[1]>0).map(r=>+r[1])).size
function referenceLine(t){
 const ref=jpReference(t)
 if(!ref)return ''
 return `<div class="jpRef"><div class="flex between"><a href="${esc(jpUrl(ref))}" target="_blank" rel="noopener noreferrer">萌娘百科 · 日服 ${esc(jpTitle(t.k,ref))} ↗</a><small>${ref.start}</small></div><div class="flex"><span>累计 PT　<b data-tiers="0">${tierCount(t,0)} 档</b></span><span>PT 排名　<b data-tiers="1">${tierCount(t,1)} 档</b></span>${t.v>1?'<small>共享模板已更新</small>':''}</div>${t.rows.some(r=>typeof r[3]==='number'&&r[3]>=8)?'<small>部分支援社员、剧情等奖励仅按名称预览，发放前需绑定对应资源。</small>':''}</div>`
}
let screenMode='home',returnMode='home',policyBank={},rule=null,ruleTab=0,policyChoice='',policyReview=null,waitingAction=null,branchNote=''
const estimate=['36000','1000','1000','1000']
const policyList=k=>jpPresets(k).map(v=>policyBank[builtId(k,v)]||policyExample(k,v)).concat(Object.values(policyBank).filter(t=>t.k===k&&!isBuiltin(t.id)))
const byPolicy=(k,id)=>policyList(k).find(t=>t.id===id)
const baselinePolicy=t=>t&&!Array.isArray(t.rows)?(isBuiltin(t.id)&&t.v===1?(ex=>ex?{...t,rows:ex.rows}:{...t,rows:[]})(policyExample(t.k,t.variant)):{...t,rows:[]}):t
const ruleDirty=()=>!!rule&&JSON.stringify(rule)!==JSON.stringify(baselinePolicy(byPolicy(rule.k,rule.id)))
const policyHeading=()=>screenMode==='home'?'活动配置':screenMode==='policies'?'更改活动模板':'活动部署'

const policySource=r=>jpReference(r)&&r.v===1?'第 '+jpReference(r).num+' 期':'v'+r.v
const policyDescription=r=>r.name+' · '+(isBuiltin(r.id)?'日服 ':'自定义 ')+policySource(r)
const ruleChoices=t=>[...basicChoices(t.rows.map(r=>r[3])),...Array.from({length:slotCount(t)},(_,i)=>['s'+(i+1),'焦点卡'+(i+1)+(policyTypes[t.variant][4]?' · '+policyTypes[t.variant][4]:'')]),...Object.entries(bonusSlots).filter(()=>t.variant!==9).map(([p,[label]])=>[p,label])]
async function policySave(){
 if(ruleNeedsReview){msg='模板详情未完成复核，请先复核覆盖版本。';return false}
 const error=policyError(rule)
 if(error){msg=error;return false}
 if(!ruleDirty()){branchNote='模板已保存';return true}
 const template=structuredClone(rule)
 template.name=template.name.trim();template.note=template.note.trim()
 template.v=(byPolicy(template.k,template.id)?.v||0)+1
 template.rows.sort((a,b)=>a[0]-b[0]||+a[1]-b[1])
 if(!await commit(()=>api.saveTemplate(ruleRevision,template),'奖励模板「'+template.name+'」','templates',template.id,ruleRevision))return false
 rule=structuredClone(policyBank[template.id])
 branchNote='已保存「'+rule.name+'」v'+rule.v+'。已有活动的奖励保持不变。'
 return true
}

function policyError(t){
 if(t.variant===6&&t.people&&(!Number.isInteger(+t.people)||+t.people<2||+t.people>possiblePeople))return '自定义活动人数应在 2 至 '+possiblePeople+' 人之间，也可留空'
 if(!t.name.trim())return '请填写模板名称'
 if(t.variant===9&&!jpEntry(t.k,9))return '当前玩法不支持无活动卡模板'
 if(policyList(t.k).some(x=>x.id!==t.id&&x.name===t.name.trim()))return '当前玩法下已有同名模板，请换一个名称'
 for(const g of policyGroups(t.k)){
  const rows=t.rows.filter(r=>r[0]===g)
  if(!rows.length)continue
  const error=rewardIssue(rows,[],t)
  if(error)return groups[g]+' · '+error
 }
 if(!t.rows.length)return '请至少添加一项奖励'
 if(t.rows.some(r=>!policyGroups(t.k).includes(r[0])))return '存在不属于本玩法的奖励类别'
 return ''
}
function matchReason(t){
 const count=requiredPeople(t),rarity=policyTypes[t.variant][4]
 if(t.k!==data.k)return '玩法已变更'
 if(t.variant===9)return data.noFocus&&!data.focus.length?'':'适用于无活动卡场景'
 if(data.noFocus)return '本期不设焦点卡'
 if((count===1&&data.multi)||(count!==1&&!data.multi))return count===1?'适用于单人活动':'适用于多人活动'
 if(!count&&data.focus.length<2)return '至少选择两位焦点社员'
 if(count&&data.focus.length!==count)return '需选 '+count+' 张焦点卡'
 const rows=resolvedRows(t)
 const need=Math.max(0,...rows.map(r=>/^s\d+$/.test(r[3])?+r[3].slice(1):0))
 if(data.focus.length<need)return '需先选择焦点卡'+need
 if(rarity&&data.focus.some(id=>index.get(id)?.[5]!==rarity))return '焦点卡需为 '+rarity
 return ''
}
function focusHint(){
 if(!data.noFocus&&!data.focus.length)return ''
 const issue=rosterIssue(data.focus,data.multi)
 if(issue)return '<small>'+esc(issue)+'</small>'
 const eligible=policyList(data.k).filter(t=>!matchReason(t))
 return eligible.length?'<small class="ok">可用模板 · '+esc(eligible.slice(0,2).map(t=>t.name).join(' / '))+(eligible.length>2?' 等':'')+'</small>':'<small>可自定义场景或单独配置奖励</small>'
}
function pickedPolicy(){
 const options=policyList(data.k),valid=options.filter(t=>!matchReason(t))
 const preferred=valid.find(t=>t.id===policyChoice)||valid.find(t=>t.id===data.policy?.id)
 if(preferred)return preferred
 const exact=valid.find(t=>requiredPeople(t)===data.focus.length)
 if(exact||valid.length)return exact||valid[0]
 const fallback=data.noFocus?9:data.multi?1:0
 return options.find(t=>t.id===policyChoice)||options.find(t=>t.variant===fallback)||options[0]
}
async function ensureTemplate(t){
 if(!t)return t
 if(Array.isArray(t.rows))return t
 if(isBuiltin(t.id)&&t.v===1){
  const ex=policyExample(t.k,t.variant)
  if(ex){policyBank[t.id]={...t,rows:ex.rows};return policyBank[t.id]}
 }
 const res=await api.templateDetail(t.id)
 templateRevisions[t.id]=res.revision
 policyBank[t.id]=res.document
 return res.document
}
async function openRule(t,revisionOverride){
 const ticket=++ruleLoadSeq
 const initial=Array.isArray(t.rows)?t:isBuiltin(t.id)&&t.v===1?(ex=>ex?{...t,rows:ex.rows}:{...t,rows:[]})(policyExample(t.k,t.variant)):{...t,rows:[]}
 const initialText=JSON.stringify(initial)
 rule=structuredClone(initial);ruleRevision=revisionOverride??templateRevisions[t.id]??templateCatalogRevision
 ruleBaseSnapshot=shared.templates[t.id]&&Array.isArray(t.rows)?structuredClone(initial):null
 ruleNeedsReview=!!shared.templates[t.id]&&!Array.isArray(t.rows)
 ruleTab=0;batch=null;page=0;waitingAction=null
 void ensureItems().then(()=>{if(screenMode==='policies')render()})
 if(ruleNeedsReview&&api.templateDetail){
  try{
   const response=await api.templateDetail(t.id)
   if(ticket!==ruleLoadSeq)return
   if(!validRevision(response.revision))throw Error('模板版本无效，请重新复核。')
   const full=response.document
   templateRevisions[t.id]=response.revision;policyBank[t.id]=full
   if(screenMode==='policies'&&rule?.id===t.id&&JSON.stringify(rule)===initialText){
    rule=structuredClone(full);ruleBaseSnapshot=structuredClone(full);ruleRevision=response.revision;ruleNeedsReview=false;render()
   }
  }catch(err){msg=failure(err);render()}
 }
}
function selectRuleSource(from){
 returnMode=from;screenMode='policies';branchNote='';void openRule(pickedPolicy())
}
function newRule(four=false){
 if(ruleNeedsReview){msg='模板详情未完成复核，请先复核覆盖版本。';return}
 const sourceRevision=ruleRevision
 const variant=four?2:rule.variant
 const base=four?'四人 SR':'自定义场景'
 let name=base,n=1
 while(policyList(rule.k).some(x=>x.name===name))name=base+' '+(++n)
 const created={...structuredClone(rule),id:'custom-'+Date.now().toString(36),name,note:'',variant,v:0}
 if(four){
  created.note=policyTypes[2][1]
  created.rows=[row(0,25000,0,'s1',1),row(0,50000,0,'s2',1),row(1,1,10000,'s3',2),row(1,1,10000,'s4',1),row(1,10001,50000,'s3',1),row(1,10001,50000,'s4',1)]
  openRule(created,sourceRevision);branchNote='四人 SR 为自定义结构，请按本期需要调整示例档位。';return
 }
 openRule(created,sourceRevision)
 branchNote='已复制当前奖励。填写适用条件并保存后，即可在部署中选用。'
}
function leaveRule(target,select=false){
 ruleLoadSeq++
 if(select&&target==='deploy'&&rule&&data.k===rule.k&&byPolicy(rule.k,rule.id))policyChoice=rule.id
 rule=null;waitingAction=null;screenMode=target;batch=null;page=0;branchNote=''
}
function rewardCards(){
 return [...new Set([...data.focus,...Object.values(data.additional||{}).map(Number)])]
}
const outsideRef=(p,ids)=>typeof p==='string'&&p.startsWith('u')&&!ids.includes(+p.slice(1))&&!Object.values(data.additional||{}).includes(+p.slice(1))
async function openReview(){
 let t=pickedPolicy()
 try{
  if(!Array.isArray(t.rows))t=await ensureTemplate(t)
  await ensureItems()
 }catch(err){msg=failure(err);render();return}
 const why=matchReason(t)||policyError(t)
 if(why){msg=why+'，请先调整焦点卡或选择其他模板。';render();return}
 const assign={}
 for(const [,,,p] of t.rows){
  if(!bonusSlots[p])continue
  const old=data.additional?.[p]
  assign[p]=old&&!data.focus.includes(old)&&index.get(old)?.[5]===bonusSlots[p][1]?old:0
 }
 const missingIds=Object.values(assign).filter(Boolean)
 if(missingIds.length)await ensureCards(missingIds)
 policyReview={t:structuredClone(t),assign}
 render()
}
function applyReview(){
 const {t,assign}=policyReview
 if(matchReason(t)){msg='活动卡已变更，请重新预览';return}
 const issue=policyError(t);if(issue){msg=issue;return}
 const used=new Set(data.focus)
 for(const [p,id] of Object.entries(assign)){
  if(!id||index.get(id)?.[5]!==bonusSlots[p][1]){msg='请选择「'+slotTitle(p)+'」';return}
  if(used.has(id)){msg='请为不同奖励卡位分别选择卡片';return}
  used.add(id)
 }
 const replace=[...new Set(t.rows.map(r=>r[0]))]
 const retained=data.rows.filter(r=>!replace.includes(r[0]))
 const resolved=resolveRewards(t.rows,data.focus,assign)
 const rest=Object.fromEntries(Object.entries(data.additional||{}).filter(([,id])=>retained.some(r=>r[3]==='u'+id)))
 const additional={...rest,...assign}
 for(const id of Object.values(rest))if(!Object.values(additional).includes(id))additional['old'+id]=id
 const err=rewardIssue(resolved,[],null,[...data.focus,...Object.values(additional)])
 if(err){msg=err;return}
 data.additional=additional
 data.rows=retained.concat(resolved).sort((a,b)=>a[0]-b[0])
 data.policy={id:t.id,k:t.k,name:t.name,v:t.v,variant:t.variant,groups:replace,focus:[...data.focus],multi:data.multi,noFocus:!!data.noFocus}
 for(const g of replace)data.files[g]={fromPolicy:true,name:'活动模板 · '+t.name+' v'+t.v,edited:false}
 policyReview=null;info='模板已应用到本期。未列出的类别和已保存草稿保持不变。'
}
const policyMismatch=()=>data.policy&&(data.k!==data.policy.k||!!data.noFocus!==!!data.policy.noFocus||data.multi!==data.policy.multi||JSON.stringify(data.focus)!==JSON.stringify(data.policy.focus))
const policyIssue=()=>policyMismatch()?'玩法或焦点卡已变更，请重新应用模板，或确认保留本期奖励。':''
const hubIcons=['M5 7h14v13H5zM8 4v5m8-5v5M5 11h14M9 15l2 2 4-4','M4 5h16M4 12h16M4 19h16M9 3v4m6 3v4m-6 3v4']
function chrome6(){
 const home=screenMode==='home'
 return `<div class="head flex"><span class="logo">${ico(kinds[2][3])}</span><span class="brand">NPPS4</span><span class="sub">/</span>${home?'<b>活动配置</b>':btn('hub-home','活动配置','link crumb')+'<span class="sub">/</span><b>'+policyHeading()+'</b>'}
 <span class="env">●　本地覆盖 · 版本 ${esc(String(head??'未知'))}</span> ${btn('review-revision','复核覆盖版本','link')}
 ${screenMode==='deploy'&&!finished&&!editor&&atlas===null&&!batch&&!itemPick&&groupOpen===null&&!policyReview?btn('hub-open',ico(hubIcons[1],15)+' 更改活动模板','editorLink'):''}
 ${canSave()?'<div class="saveResult"><span id="draftResult" role="status">'+esc(draftMessage)+'</span>'+btn('save',ico('M5 3h11l5 5v13H3V3h2M8 3v6h8V3M8 21v-8h8v8',16)+' 保存草稿','saveDraft')+'</div>':''}</div>`
}
function configHome(){
 const entry=(i,title,note,action)=>`<button type="button" class="entry e${i} cursor-interaction" data-act="${i?'hub-library':'hub-deploy'}">
 <span class="entryicon">${ico(hubIcons[i],28)}</span>
 <strong>${title}</strong><span class="intro">${note}</span>
 <span class="entrygo">${action} ${ico('M4 12h15m-6-6 6 6-6 6',17)}</span></button>`
 const active=step||rev||JSON.stringify(data)!==JSON.stringify(defaults(0))
 return `<div class="hub">
 <div class="hubtitle"><h2>活动配置</h2><span class="sub">选择要处理的内容</span></div>
 <div class="entries">
 ${entry(0,'活动部署','选择玩法、活动卡和曲目，套用奖励模板，核对素材与时间。',finished?'查看提交结果':rev&&same()?'继续草稿 v'+rev+' · '+steps[step]:active?'继续配置 · '+steps[step]:'新建活动')}
 ${entry(1,'更改活动模板','按活动类型和焦点卡张数配置累计 PT 与 PT 排名奖励。','管理奖励模板')}
 </div>
 ${songLoadNotice()}
 ${savedEvents()}
 <div class="hubbar"><h3>日服模板 · 按焦点卡张数查看</h3>
 <select data-rule="home-kind" aria-label="查看玩法">${kindOptions(hubKind)}</select></div>
 <div class="scenarioQuick">${policyList(hubKind).filter(t=>isBuiltin(t.id)).map(t=>btn('hub-profile-'+t.id,esc(t.name),'shortcut')).join('')}</div>
 </div>`
}
function kindOptions(k){return kinds.map((t,i)=>`<option value="${i}" ${i===k?'selected':''}>${t[1]}</option>`).join('')}
let policyCount='all'
function templateNav(){
 const all=policyList(rule.k)
 const custom=all.filter(t=>!isBuiltin(t.id)).concat(rule.v?[]:[rule])
 const counts=[...new Set(jpPresets(rule.k).map(v=>policyTypes[v][3]))].sort((a,b)=>a-b)
 const show=t=>`<button type="button" class="cursor-interaction scenario" aria-pressed="${t.id===rule.id}" data-act="hub-profile-${t.id}"><span>${esc(t.name)}</span><small>${!t.v?'新建':policySource(t)}</small></button>`
 return `<aside class="policyNav">
 <label>活动类型<select data-rule="kind" aria-label="模板活动类型">${kindOptions(rule.k)}</select></label>
 <label>日服模板 · 焦点卡张数<select data-rule="count" aria-label="焦点卡张数"><option value="all">全部张数</option>${counts.map(n=>'<option value="'+n+'" '+(policyCount===String(n)?'selected':'')+'>'+n+' 张</option>').join('')}</select></label>
 <div class="policyItems">${all.filter(t=>isBuiltin(t.id)&&(policyCount==='all'||String(requiredPeople(t))===policyCount)).map(show).join('')}</div>
 <div class="customRules"><div class="flex between"><b>自定义模板</b>${btn('hub-copy','＋ 复制当前','link')}</div>
 <div class="policyItems">${custom.map(show).join('')}</div>
 <details class="customStart"><summary>＋ 自定义</summary>${btn('hub-four','新建四人 SR','link')}${btn('hub-blank','新建空白模板','link')}</details></div>
 </aside>`
}
function scenarioEditor(){
 const custom=!isBuiltin(rule.id)
 return `<div class="policyFields">
 ${custom?`<label>场景名称<input maxlength="36" data-rule="name" value="${esc(rule.name)}"></label><label>适用活动卡<select data-rule="variant">${policyTypes.map(([label],i)=>i===9&&!jpEntry(rule.k,9)?'':`<option value="${i}" ${i===rule.variant?'selected':''}>${label}</option>`).join('')}</select></label>`:
 `<div class="flex between"><h3>${esc(rule.name)}</h3><small>${kinds[rule.k][1]}</small></div>${referenceLine(rule)}`}
 ${custom&&rule.variant===2?'<small class="ruleNote">自定义四人 SR · 下面的奖励可自由调整，不属于日服预设。</small>':''}
 ${rule.variant===6?`<label class="ruleNote">焦点人数 · 留空适用于两人及以上<input data-rule="people" type="number" min="2" max="${possiblePeople}" value="${esc(rule.people||'')}" placeholder="例如 3"></label>`:''}
 <label class="ruleNote">适用说明<input data-rule="note" maxlength="100" value="${esc(rule.note)}" placeholder="如周年特别活动，部署时手动选用"></label></div>`
}
function policyRows(){
 const g=ruleTab,items=rule.rows.map((r,i)=>({r,i})).filter(x=>x.r[0]===g)
 const start=Math.min(page,Math.max(0,Math.ceil(items.length/6)-1))*6
 page=start/6
 const title=isRank(g)?'名次区间':'累计 PT 门槛'
 const choices=[['@items','从道具管理选择…'],...ruleChoices(rule)]
 return `${catalogInfo()}<div class="ruleTabs" role="group" aria-label="奖励分类">${policyGroups(rule.k).map(n=>`<button type="button" class="cursor-interaction" data-act="hub-tab-${n}" aria-pressed="${n===g}">${groups[n]} <small>${rule.rows.filter(r=>r[0]===n).length} 条</small></button>`).join('')}</div>
 <div class="rulesheet">
 <div class="ruleRow ruleLabels"><span>${title}</span><span>奖励内容</span><span>数量</span><span></span></div>
 ${items.slice(start,start+6).map(({r:[,a,b,p,n],i},j)=>{
 const field=(k,v,t)=>`<input data-rule-row="${i}-${k}" type="number" aria-label="第 ${start+j+1} 行${t}" min="1" step="1" value="${esc(v)}">`
 return `<div class="ruleRow">
 <div><small>${title}</small><div class="range">${field(1,a,isRank(g)?'起始名次':'累计 PT')}${isRank(g)?' 至 '+field(2,b,'截止名次'):''}</div></div>
 <label><small>奖励内容</small><select aria-label="第 ${start+j+1} 行奖励内容" data-rule-row="${i}-3">${choices.concat(choices.some(([key])=>key===p)?[]:[[p,'请更换 · '+slotTitle(p)]]).map(([key,label])=>`<option value="${esc(key)}" ${key===p?'selected':''}>${esc(label)}</option>`).join('')}</select></label>
 <label><small>数量</small>${field(4,n,'数量')}</label>${btn('hub-del-'+i,'移除','link')}</div>`
 }).join('')||'<small>本类未设置，应用时会保留本期原有奖励。</small>'}
 <div class="flex between ruleTools">${items.length<100?btn('items-add-'+g,'＋ 道具','link')+btn('hub-add','＋ 添加奖励','link'):''}${pager(items.length)}
 <div class="flex">${btn('sample-'+g,'导入格式','link')}${btn('import-'+g,'Excel / CSV')+fileinput(g)}</div></div>
 </div>`
}
function tierWins(t,g){
 const score=Number(estimate[g])
 if(estimate[g]===''||!Number.isInteger(score)||score<(isRank(g)?1:0))return '<span class="error">请输入有效'+(isRank(g)?'名次':'PT')+'</span>'
 const rows=t.rows.filter(r=>r[0]===g&&+r[1]<=score&&(!isRank(g)||+r[2]>=score))
 if(!rows.length)return '<small>未达到奖励档位</small>'
 const totals=new Map()
 for(const [,,,p,n] of rows)totals.set(p,(totals.get(p)||0)+Number(n))
 return [...totals].map(([p,n])=>`<span>${esc(slotTitle(p))} × ${number(n)}</span>`).join('')
}
function rulePreview(){
 const invalid=policyError(rule)
 if(invalid)return `<div class="error" role="alert">${esc(invalid)}</div>`
 return policyGroups(rule.k).filter(g=>g<2||rule.rows.some(r=>r[0]===g)).map(g=>`<div class="trialResults"><small>${periodTitle(g)}</small>${tierWins(rule,g)}</div>`).join('')
}
function trialPanel(){
 const input=g=>`<label>${groups[g]}<input type="number" min="${g?1:0}" step="1" data-trial="${g}" value="${esc(estimate[g])}" aria-label="试算${groups[g]}"></label>`
 return `<section class="trial"><div class="flex between"><h3>奖励试算</h3><small>累计档合计，排名按区间匹配</small></div>
 <div class="trialFields">${policyGroups(rule.k).filter(g=>g<2||rule.rows.some(r=>r[0]===g)).map(input).join('')}</div>
 <div id="trialResults" aria-live="polite">${rulePreview()}</div></section>`
}
function branchNotice(){
 return `<div id="notice" aria-live="polite">${msg?'<div class="box error" role="alert">'+esc(msg)+'</div>':''}</div>`
}
function ruleScreen(){
 const status=ruleDirty()?'有未保存的修改':branchNote||('当前模板 · '+policySource(rule))
 const ret=returnMode==='deploy'?'返回活动部署':'返回活动配置'
 const prompt=waitingAction?`<div class="policyPrompt" role="alert"><b>当前模板尚未保存</b><div class="flex">${btn('hub-stay','继续编辑','link')}${btn('hub-discard','放弃修改')}${btn('hub-commit','保存后继续','main')}</div></div>`:''
 const work=itemPick?itemPickerView():batch?preview():`<div class="policyLayout">${templateNav()}<div class="ruleMain">${scenarioEditor()}${policyRows()}${trialPanel()}</div></div>`
 return `<div class="body"><div class="title flex between"><h2>更改活动模板</h2><small>日服参考 · 附加奖励卡不计入焦点卡张数</small></div>
 ${prompt}${work}${branchNotice()}</div>
 ${batch||itemPick?'':`<div class="foot flex between"><span id="ruleStatus" class="status" role="status">${esc(status)}</span><div class="actions flex">${btn('hub-return',ret,'link')}${btn('hub-save','保存模板',returnMode==='deploy'?'':'main')}${returnMode==='deploy'?btn('hub-saveback','保存并返回部署','main'):''}</div></div>`}`
}
function templateChoice(){
 const t=pickedPolicy(), applied=data.policy
 const why=matchReason(t)||policyError(t)
 const valid=policyList(data.k).filter(x=>!matchReason(x))
 const chosen=applied&&byPolicy(data.k,applied.id)
 const updated=chosen&&chosen.v>applied.v
 const changes=applied?.groups.some(g=>data.files[g]?.edited||!data.files[g]?.fromPolicy)
 const appliedText=applied?'已应用 '+esc(applied.name)+' v'+applied.v+(changes?' · 本期有调整':'')+(updated?' · 可更新至 v'+chosen.v:''):'未套用模板，可分项上传或手动编辑'
 return `<section class="selection6">
 <div class="flex between"><h3>本期奖励模板</h3>${btn('hub-open','更改活动模板 ↗','link')}</div>
 <div class="applyLine"><select aria-label="本期奖励模板" data-rule="choice">${valid.length?valid.map(x=>`<option value="${x.id}" ${x.id===t.id?'selected':''}>${esc(policyDescription(x))}</option>`).join(''):'<option value="">'+(data.focus.length?'暂无符合条件的模板':'请选择焦点卡或配置自定义模板')+'</option>'}</select>
 ${why?'<button type="button" class="main" disabled>预览并应用</button>':btn('hub-preview','预览并应用','main')}</div>
 <div class="flex between"><small>${valid.length?esc(t.note||policyTypes[t.variant][1]):'可前往「更改活动模板」创建自定义场景，也可手动配置分项奖励。'}</small><small class="${why?'error':'ok'}">${!valid.length?esc(rosterIssue(data.focus,data.multi)||''):why?esc(why):'✓ 符合本期活动卡'}</small></div>
 <div class="flex between appliedText"><span>${appliedText}</span>${applied?btn('hub-manual','保留奖励，解除模板关联','link'):''}</div>
 ${policyMismatch()?'<div class="error">'+esc(policyIssue())+'</div>':''}</section>`
}
function slotPicker([p,current]){
 const [label,rarity]=bonusSlots[p]
 const picking=slotPickTarget===p
 const selected=current?esc(labelCard(current)):'未选择 '+rarity
 return `<div class="slotPickerBox"><label>${label}</label><div class="flex">${btn('slot-pick-'+p,picking?'收起社员目录':(current?'更换 ':'从社员目录选择 ')+rarity)}${current?btn('slot-clear-'+p,'清除','link'):''}<small>${selected}</small></div>${picking?'<!--directory-->':''}</div>`
}
function applicationScreen(){
 const {t,assign}=policyReview
 const category=policyGroups(t.k).filter(g=>t.rows.some(r=>r[0]===g))
 const preserved=available().filter(g=>!category.includes(g)&&rowsFor(g).length)
 const list=category.map(g=>{
  const items=t.rows.filter(r=>r[0]===g)
  return `<section class="checkGroup"><div class="flex between"><h3>${periodTitle(g)}</h3><small>本期 ${rowsFor(g).length} 项 → ${items.length} 项</small></div>
  <div class="jpTierList">${items.map(r=>{
   const p=r[3]
   const id=typeof p==='string'&&!isItem(p)?(bonusSlots[p]?assign[p]:data.focus[+p.slice(1)-1]):0
   return `<div class="tierline"><span>${tierLabel(r)}</span><b>${esc(slotTitle(p))} × ${r[4]}</b>${id?'<small>'+esc(labelCard(id))+'</small>':''}</div>`
  }).join('')}</div></section>`
 }).join('')
 return `<div class="stack">
 <div class="flex between"><h3>应用模板 · ${esc(policyDescription(t))}</h3><small>${kinds[t.k][1]}</small></div>
 ${referenceLine(t)}
 <span class="sub">确认后将替换下列类别。${preserved.length?'保留'+preserved.map(g=>groups[g]).join('、')+'。':''}已保存草稿与其他活动不受影响。</span>
 ${Object.keys(assign).length?`<div class="assignments"><div><b>附加奖励卡</b> <small>独立绑定，不计入焦点人数</small></div>${Object.entries(assign).map(slotPicker).join('')}</div>`:''}
 <div class="checkGroups">${list}</div><div class="flex between">${btn('hub-abort','返回奖励配置')+btn('hub-use','确认应用到本期','main')}</div></div>`
}
function policyState(d){
 if(!d.policy)return '本期独立配置'
 const p=d.policy
 return p.name+' v'+p.v+(jpReference(p)?' · 日服第 '+jpReference(p).num+' 期':'')+(p.groups.some(g=>!d.files[g]?.fromPolicy||d.files[g]?.edited)?' · 本期有调整':'')
}
async function policyChange(act){
 if(act==='hub-deploy'){
  screenMode='deploy'
  if(step===2||step===6)void hydrateSongState(data).then(()=>{if(screenMode==='deploy')render()})
  if(step===3||step===6){
   void ensureItems().then(()=>{if(screenMode==='deploy')render()}).catch(()=>{})
   hydrateEventCards(data,()=>screenMode==='deploy')
  }
  return
 }
 if(act==='hub-home'){if(screenMode==='policies')leaveRule('home');else screenMode='home';hubKind=data.k;return}
 if(act==='hub-library'||act==='hub-open'){
  policyCount='all'
  const from=screenMode
  selectRuleSource(from)
  if(from==='home'&&hubKind!==data.k)void openRule(policyList(hubKind)[0])
  return
 }
 if(act.startsWith('hub-profile-')){
  const k=screenMode==='home'?hubKind:rule.k
  const t=byPolicy(k,act.slice(12))
  if(!t)return
  if(screenMode==='home'){policyCount='all';selectRuleSource('home')}
  void openRule(t);return
 }
 if(act.startsWith('hub-count-')){
  policyCount=act.slice(10)
  const t=policyList(rule.k).filter(x=>isBuiltin(x.id)&&(policyCount==='all'||String(requiredPeople(x))===policyCount))
  void openRule(t.find(x=>x.id===rule.id)||t[0]);return
 }
 if(act.startsWith('hub-kind-')){
  policyCount='all'
  const k=+act.slice(9)
  void openRule(policyList(k).find(t=>t.variant===rule.variant)||policyList(k)[0]);return
 }
 if(act==='hub-copy'||act==='hub-four'||act==='hub-blank'){
  newRule(act==='hub-four')
  if(act==='hub-blank'){rule.variant=6;rule.rows=[];delete rule.people;branchNote='请选择适用卡片组合，添加本期所需的奖励。'}
  return
 }
 if(act==='hub-return'){leaveRule(returnMode);return}
 if(act==='hub-save'||act==='hub-saveback'){
  if(await policySave()&&act==='hub-saveback'){
   const matched=rule.k===data.k
   leaveRule('deploy',true)
   info=matched?'模板已保存。预览确认后才会替换本期奖励。':'已保存其他玩法的模板，本期奖励保持不变。'
  }
  return
 }
 if(act.startsWith('hub-tab-')){ruleTab=+act.slice(8);page=0}
 else if(act==='hub-add'){
  const g=ruleTab
  page=Math.floor(rule.rows.filter(r=>r[0]===g).length/6)
  rule.rows.push(row(g,'',isRank(g)?'':0,0,1))
 }else if(act.startsWith('hub-del-'))rule.rows.splice(+act.slice(8),1)
 else if(act==='hub-preview'){await openReview();return}
 else if(act==='hub-abort'){slotPickTarget=null;policyReview=null}
 else if(act==='hub-use'&&policyReview){slotPickTarget=null;applyReview()}
 else if(act==='hub-manual'){
  for(const g of data.policy.groups)if(data.files[g]?.fromPolicy)delete data.files[g]
  delete data.policy;info='保留了本期奖励。请核对焦点卡引用。'
 }
}
async function policyAction(act){
 msg='';info='';branchNote=''
 if(act==='hub-stay'){waitingAction=null;return}
 if(act==='hub-discard'||act==='hub-commit'){
  if(act==='hub-commit'&&!await policySave())return
  if(act==='hub-discard'&&['hub-copy','hub-four','hub-blank'].includes(waitingAction))rule=structuredClone(byPolicy(rule.k,rule.id)||policyList(rule.k)[0])
  act=waitingAction;waitingAction=null
  if(!act)return
 }else if(screenMode==='policies'&&ruleDirty()&&/^(hub-(profile-|kind-|count-|home|return|copy|four|blank))/.test(act)){
  if(act==='hub-profile-'+rule.id)return
  waitingAction=act;return
 }
 await policyChange(act)
}
function ruleFeedback(){
 waitingAction=null;msg='';branchNote=''
 const status=root.querySelector('#ruleStatus')
 if(status)status.textContent=ruleDirty()?'有未保存的修改':'当前模板 · '+policySource(rule)
 for(const el of root.querySelectorAll('[data-tiers]'))el.textContent=tierCount(rule,+el.dataset.tiers)+' 档'
 const result=root.querySelector('#trialResults')
 if(result)result.innerHTML=rulePreview()
 root.querySelector('#notice').textContent=''
 root.querySelector('.policyPrompt')?.remove()
}
root.addEventListener('input',e=>{
 const el=e.target,{rule:field,trial,ruleRow:line,assignment}=el.dataset
 if(field==='home-kind'){hubKind=+el.value;render();store();return}
 if(field==='choice'){policyChoice=el.value;msg='';info='';render();store();return}
 if(assignment&&policyReview){policyReview.assign[assignment]=+el.value;msg='';render();return}
 if(!rule||screenMode!=='policies')return
 if(trial!=null){estimate[+trial]=el.value;root.querySelector('#trialResults').innerHTML=rulePreview();return}
 if(field==='count'){policyAction('hub-count-'+el.value);render();store();return}
 if(field==='kind'){policyAction('hub-kind-'+el.value);render();store();return}
 if(field==='variant'){rule.variant=+el.value;waitingAction=null;msg='';render();store();return}
 if(field==='people'){
  rule.people=el.value
  const choices=[['@items','从道具管理选择…'],...ruleChoices(rule)]
  for(const select of root.querySelectorAll('select[data-rule-row]')){
   const p=rule.rows[+select.dataset.ruleRow.split('-')[0]][3]
   select.innerHTML=choices.concat(choices.some(([k])=>k===p)?[]:[[p,'请更换 · '+slotTitle(p)]]).map(([k,text])=>'<option value="'+esc(k)+'" '+(k===p?'selected':'')+'>'+esc(text)+'</option>').join('')
  }
 }
 else if(field==='name'||field==='note')rule[field]=el.value
 else if(line){
  const [i,k]=line.split('-').map(Number)
  if(k===3&&el.value==='@items'){openItemPicker(rule.rows[i][0],i);render();return}
  rule.rows[i][k]=k===3&&/^\d+$/.test(el.value)?+el.value:el.value
 }else return
 ruleFeedback();store()
})
let hubKind=data.k
policyBank=shared.templates
const newId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('')
let eventId=newId(),eventBase=null,draftEventId=eventId,draftEventBase=null,draftGlobalRevision=head
function failure(error,expected=head){
 const current=error?.body?.current_revision
 if(error?.status===409&&validRevision(current))return `版本冲突：编辑基准 ${expected??'未知'}，当前版本 ${current}。输入已保留，请刷新并重新核对。`
 return error?.message||'本地覆盖操作失败'
}
async function commit(send,label,kind,id,expected){
 if(!validRevision(expected)){msg='缺少编辑基准，请先复核覆盖版本。';return false}
 if(root.inert||!window.confirm('将'+label+'保存到本地覆盖？保存后需应用变更。'))return false
 root.inert=true
 root.setAttribute('aria-busy','true')
 try{
  const result=await send()
  if(!validRevision(result.revision)||!result.document)throw Error('无法确认保存结果，请刷新后核实')
  shared[kind][id]=result.document
  if(kind==='events')head=result.revision
  else {ruleRevision=result.revision;templateRevisions[id]=result.revision;ruleBaseSnapshot=structuredClone(result.document)}
  policyBank=shared.templates
  void refreshDeployment()
  return true
 }catch(error){msg=failure(error,expected);return false}
 finally{root.inert=false;root.removeAttribute('aria-busy')}
}
async function reviewRevision(){
 root.inert=true
 if(screenMode==='policies')ruleLoadSeq++
 try{
  const latest=await api.loadEvents()
  if(!validRevision(latest.revision))throw Error('服务端未返回有效版本')
  if(screenMode==='policies'&&rule){
   let current=null
   if(latest.document.templates[rule.id]){
    const detail=await api.templateDetail(rule.id)
    if(detail.revision!==latest.revision)throw Error('模板读取期间版本已变化，请重新复核。')
    current=detail.document
   }
   const changed=JSON.stringify(ruleBaseSnapshot)!==JSON.stringify(current)
   const comparison=changed?'模板内容已变化。\n原基准：'+JSON.stringify(ruleBaseSnapshot,null,2)+'\n当前保存值：'+JSON.stringify(current,null,2)
    :'模板内容与原基准一致。'
   if(!window.confirm(`当前覆盖版本为 ${latest.revision}。${comparison}\n保留当前输入并以此版本继续，确定吗？`))return
   shared=latest.document;policyBank=shared.templates
   for(const key of Object.keys(templateRevisions))delete templateRevisions[key]
   templateCatalogRevision=latest.revision
   if(current){policyBank[rule.id]=current;templateRevisions[rule.id]=latest.revision}
   ruleBaseSnapshot=structuredClone(current);ruleRevision=latest.revision;ruleNeedsReview=false
   msg='已复核模板版本，当前输入仍保留。请再次核对后保存。'
   return
  }
  if(!matchesRevision(latest.document.events[eventId],eventBase)){
   msg='该活动的已保存内容已变化。请先保存本机草稿，再重新打开活动并核对。';render();return
  }
  if(!window.confirm(`当前覆盖版本为 ${latest.revision}。保留当前活动输入并以此版本继续，确定吗？`))return
  shared=latest.document;policyBank=shared.templates;head=latest.revision;templateCatalogRevision=latest.revision
  for(const key of Object.keys(templateRevisions))delete templateRevisions[key]
  msg='已复核覆盖版本。请再次核对输入后保存。';render()
 }catch(error){msg=failure(error)}
 finally{root.inert=false;render()}
}
async function submitEvent(){
 const event=sharedEvent(data)
 if(!matchesRevision(shared.events[eventId],eventBase)){
  msg='此草稿对应的活动已被更新，请重新打开已保存版本后核对。';return
 }
 const artwork=specs.map((_,i)=>current(i))
 const images=imageChanges(artwork,eventBase)
 const changed=specs.filter((_,i)=>images[i]!==null).map(s=>s.title)
 const label='活动「'+event.name+'」配置'+(changed.length?'及'+changed.join('、'):'（沿用已保存图片）')
 if(await commit(()=>api.saveEvent(head,eventId,event,images),label,'events',eventId,head)){
  eventBase=shared.events[eventId].revision
  for(const item of artwork)item.savedRevision=eventBase
  save();finished=true
 }
}
const releaseLabels={preview:'发布预览',publish:'发布',withdraw:'撤回',terminate:'紧急终止',archive:'归档',delete:'删除'}
let deployment=null,filter='',releaseMessage=''
async function refreshDeployment(redraw=true){
 try{
  if(!api.deployment)return
  deployment=await api.deployment()
  releaseMessage=deployment.revision!==head?'活动编辑基准与当前覆盖版本不同，请复核后保存。':''
 }catch(error){releaseMessage=failure(error)}
 if(redraw)render()
}
function releaseControls(id,event){
 if(!deployment||!validRevision(deployment.revision))return ''
 const entry=deployment.entries[id],active=deployment.installed[id],now=Date.now()/1000
 const status=phase(entry,now)
 const pending=entry&&entry.saved_revision!==event.revision?' · 有未发布修改':''
 const effective=active?.state==='published'?'v'+active.revision:'无'
 const buttons=actions(event,entry,now).map(action=>btn('release-'+action+'-'+id,action==='publish'&&entry?'更新发布':releaseLabels[action],'link')).join('')
 return '<div class="flex"><small>'+status+' · ID '+(entry?.event_id??'待分配')+' · 保存 v'+event.revision+' · 发布 '+(entry?'v'+entry.revision:'无')+' · 生效 '+effective+pending+'</small>'+buttons+'</div>'
}
async function releaseAction(action,id){
 root.inert=true
 try{
  if(!deployment||!validRevision(deployment.revision))throw Error('无法获取覆盖版本，请刷新状态后重试')
  const actionRevision=deployment.revision
  let event=shared.events[id]
  if(action==='preview'||action==='publish'){
   const detail=await api.eventDetail(id)
   if(detail.revision!==actionRevision)throw Error('覆盖版本已变化，请刷新状态后重新预览。')
   event=shared.events[id]=detail.document
  }
  let text=releaseLabels[action]+'「'+event.name+'」'
  if(action==='preview'||action==='publish'){
   const result=await api.eventAction(id,'preview',actionRevision)
   if(result.revision!==actionRevision)throw Error('预览版本与已复核版本不同，请刷新后重试。')
   const changes=differences(result.previous,result.entry)
   text+='\nID '+result.entry.event_id+' · '+kinds[event.k][1]+' · v'+result.entry.revision+
    '\n北京时间 '+event.times.join(' → ')+'\n曲目 '+event.songs.length+' · 奖励 '+event.rows.length+
    '\n变更字段 '+changes.join('、')+'\n配置、素材及排期校验通过'
   if(action==='preview'){
    const dialog=document.createElement('dialog')
    dialog.innerHTML='<form method="dialog"><button>关闭预览</button></form><pre></pre>'
    dialog.querySelector('pre').textContent=text+'\n'+JSON.stringify({原发布:result.previous,配置:event,编译结果:result.runtime,规则:result.rules},null,2)
    dialog.addEventListener('close',()=>dialog.remove())
    root.append(dialog);dialog.showModal();return
   }
  }
  if(action==='terminate')text+='\n停止新对局，保留已有成绩并进入结算。'
  if(!window.confirm(text+'\n确认继续？'))return
  const result=await api.eventAction(id,action,actionRevision)
  if(!validRevision(result.revision))throw Error('无法确认操作结果，请刷新状态核实')
  if(action==='delete')delete shared.events[id]
  await refreshDeployment()
  releaseMessage=action==='terminate'?'紧急终止已立即生效；其他排期变更仍需应用。':releaseLabels[action]+'已保存为待应用变更 · 版本 '+result.revision+'。'
 }catch(error){
  const reason=failure(error,deployment?.revision)
  if(action==='terminate'){await refreshDeployment(false);releaseMessage=reason+' 紧急终止可能已保存，请核对状态后再重试。'}
  else releaseMessage=reason
 }
 finally{root.inert=false;render()}
}
async function editRules(){
 const preset=data.preset||await api.preset(kinds[data.k][0])
 const labels=['消耗倍率、收集数量和积分','匹配等待、初始分及倍率','安可、应援和连曲','房间等待、机器人和任务','各轮曲池、体力和通关奖励']
 const dialog=document.createElement('dialog')
 dialog.innerHTML='<form method="dialog"><h3>'+labels[data.k]+'</h3><div class="fields"></div><details><summary>高级设置 · JSON</summary><textarea rows="15" style="width:100%;min-width:min(64vw,600px)"></textarea></details><p role="alert"></p><button value="cancel">取消</button><button type="button">恢复预设</button><button value="save">保存规则</button></form>'
 const mappings=[]
 for(const prize of new Set(data.rows.map(row=>row[3]).filter(Number.isInteger))){
  const label=document.createElement('label'),input=document.createElement('input')
  label.textContent=prizes[prize]+' · 实际奖励 '
  input.value=data.prize_bindings?.[prize]||''
  input.placeholder='u社员ID / general:ID / recovery:ID'
  label.append(input);dialog.querySelector('textarea').parentElement.before(label)
  mappings.push([prize,input])
 }
 const area=dialog.querySelector('textarea'),fields=dialog.querySelector('.fields')
 function fill(rules){
  area.value=JSON.stringify(rules,null,2)
  fields.replaceChildren()
  for(const [key,value] of Object.entries(rules)){
   if(!['number','boolean'].includes(typeof value))continue
   const label=document.createElement('label'),input=document.createElement('input')
   label.textContent=key+' '
   input.type=typeof value==='boolean'?'checkbox':'number'
   input.value=String(value);input.checked=!!value
   input.onchange=()=>{try{const next=JSON.parse(area.value);next[key]=input.type==='checkbox'?input.checked:input.valueAsNumber;area.value=JSON.stringify(next,null,2)}catch{dialog.querySelector('p').textContent='请先修正 JSON'}}
   label.append(input);fields.append(label)
  }
 }
 fill({...preset.rules,...data.rules})
 dialog.querySelector('[type=button]').onclick=()=>fill(preset.rules)
 dialog.querySelector('form').onsubmit=e=>{
  if(e.submitter.value!=='save')return
  try{
   const rules=JSON.parse(area.value)
   if(!rules||Array.isArray(rules)||typeof rules!=='object')throw Error()
   data.prize_bindings=Object.fromEntries(mappings.filter(([,input])=>input.value.trim()).map(([key,input])=>[key,input.value.trim()]))
   data.rules=Object.fromEntries(Object.entries(rules).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(preset.rules[key])))
  }catch{e.preventDefault();dialog.querySelector('p').textContent='规则必须是有效的 JSON 对象'}
 }
 dialog.onclose=()=>{dialog.remove();store();render()}
 root.append(dialog);dialog.showModal()
}

function eventStartText(event){
 if(Array.isArray(event.times)&&event.times[0])return format(event.times[0])
 const iso=event.schedule?.start_at
 if(iso){
  const ms=Date.parse(iso)
  if(Number.isFinite(ms))return new Date(ms+28800000).toISOString().slice(0,16).replace('T',' ')
 }
 return '待填写'
}
function summaryStateText(event){
 const parts=[]
 if(event.state)parts.push(({configured:'已配置',published:'已发布',withdrawn:'已撤回',archived:'已归档'})[event.state]||event.state)
 if(event.published_event_id)parts.push('ID '+event.published_event_id)
 if(event.revision)parts.push('保存 v'+event.revision)
 if(event.published_revision)parts.push('发布 v'+event.published_revision)
 if(event.published_saved_revision&&event.revision&&event.published_saved_revision!==event.revision)parts.push('有未发布修改')
 return parts.join(' · ')
}
function savedEvents(){
 let html='<div class="hubbar"><h3>已保存活动</h3><small>本地覆盖</small></div>'
 const pendingTag=deployment?.pending_apply&&deployment.dirty_domains?.includes('events')?'<span class="badge">活动变更待应用</span>':''
 html+='<div class="flex">'+btn('refresh-deployment','刷新状态','link')+btn('filter-events','筛选名称或状态','link')+pendingTag+'</div>'
 html+='<p aria-live="polite">'+esc(releaseMessage)+'</p>'
 html+='<div class="scenarioQuick">'
 for(const [id,event] of Object.entries(shared.events)){
  const statusLabel=deployment?.entries[id]?phase(deployment.entries[id],Date.now()/1000):summaryStateText(event)
  if(filter&&!(event.name+(kinds[event.k]?.[1]||'')+statusLabel).includes(filter))continue
  const banner=event.previews?.banner?'<img class="eventBannerThumb" style="max-width:160px;height:auto;border-radius:6px;display:block;margin-bottom:6px" alt="" loading="lazy" onerror="this.hidden=true" src="'+esc(memberService.previewUrl(event.previews.banner,'thumb'))+'">':''
  html+='<div class="box">'+banner
  html+=btn('open-event-'+id,esc(event.name+' · '+eventStartText(event)),'shortcut')+btn('clone-event-'+id,'复制','link')+(releaseControls(id,event)||'<div class="flex"><small>'+esc(statusLabel)+'</small></div>')+'</div>'
 }
 if(!Object.keys(shared.events).length)html+='<small>尚无已保存的活动</small>'
 return html+'</div>'+branchNotice()
}
async function loadFallbackEventBlobs(id){
 const urls=['banner','background'].map(role=>memberService.previewUrl('events/definitions/'+id+'/assets/'+role+'.png','full'))
 return await Promise.all(urls.map(async (url,i)=>{
  try{
   const resp=await fetch(url,{credentials:'include'})
   if(!resp.ok)return null
   const file=await resp.blob()
   const src=await createImageBitmap(file)
   const output=canv(specs[i].w,specs[i].h)
   copyImage(output,src)
   return {i,file,src,output,mode:'fixed',savedRevision:null,name:specs[i].title+'.webp'}
  }catch{return null}
 }))
}
async function reopen(id,clone=false){
 if(!same()&&!finished&&JSON.stringify(data)!==JSON.stringify(defaults(0))&&!window.confirm('打开已保存配置将替换当前未保存的内容，继续吗？'))return
 root.inert=true;msg=''
 try{
  const [detail]=await Promise.all([api.eventDetail(id),ensureItems(),ensureTracks()])
  if(!validRevision(detail.revision))throw Error('服务端未返回有效版本')
  head=detail.revision
  const event=detail.document
  shared.events[id]=event
  await ensureSongRefs(event)
  await ensureCards(referencedCardIds(event))
  let loaded=[]
  if(validRevision(head)){
   const {images}=await api.images(id)
   loaded=await Promise.all(images.map(async(encoded,i)=>{
    const file=new Blob([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],{type:'image/png'})
    const src=await createImageBitmap(file)
    const output=canv(specs[i].w,specs[i].h)
    copyImage(output,src)
    return {i,file,src,output,mode:'fixed',savedRevision:event.revision,name:specs[i].title+'.png'}
   }))
  }else{
   loaded=await loadFallbackEventBlobs(id)
  }
  eventId=id;eventBase=event.revision
  data={...defaults(event.k),...restoreEvent(event),art:loaded.map(item=>{
   if(!item)return null
   const key=newId();artCache.set(key,item);return key
  })}
  normalizeSongs(data)
  if(clone){eventId=newId();eventBase=null;data.name+=' 副本'}
  screenMode='deploy';finished=false;step=6;cardsOpen=false;policyChoice='';pending=null;slotPickTarget=null
  music=initMusic();syncArt();sweep()
 }catch(error){msg=failure(error)}
 finally{root.inert=false;render()}
}

function render(){
 if(screenMode!=='deploy'){
  const html=chrome6()+(screenMode==='policies'?ruleScreen():configHome())
  root.classList.remove('configuring');library.hidden=true;clearDirectory();before.innerHTML=html;after.replaceChildren()
  return
 }
 derive()
 const title=['选择活动类型','活动卡配置','配置活动曲目','配置活动奖励',editor?'调整裁切':atlas!==null?'底层纹理预览':'上传活动素材','设置活动时间','核对配置','提交活动配置'][step]
 const caption=['',kinds[data.k][1]+' · '+teamNames[eventTeam()],kinds[data.k][1]+' · '+teamNames[eventTeam()]+' · '+songCount(),kinds[data.k][1]+' · '+teamNames[eventTeam()]+' · '+data.rows.length+' 项奖励',editor?'等比缩放 · 锁定输出比例':atlas!==null?'透明区域自动补齐':'PNG · 每张最大 20 MiB','活动时区 UTC+8',issues().some(Boolean)?'点击配置项可继续编辑':'全部配置已通过检查','草稿 v'+rev+' · 页面预检通过'][step]
 const body=finished?`<div class="done"><b>✓</b><h2>活动配置已保存为待应用变更</h2><p>${esc(data.name)} · 草稿 v${rev}</p><p>活动开始　${format(data.times[0])}（UTC+8）</p><small>仅保存活动配置，未启动游戏排期或发奖。</small>${btn('new','再建一期')}</div>`:`${titleBlock(title,caption)}${[types,pickView,songsView,awards,artwork,dates,summary,summary][step]()}`
 const markup=`${chrome6()}
 ${sectionTabs()}
 <div class="body">${body}<div id="notice" aria-live="polite">${msg?`<div class="box error" role="alert">${esc(msg)}</div>`:''}</div></div>
 <!--footer-->${finished||itemPick||batch||groupOpen!==null||policyReview||editor||atlas!==null?'':`<div class="foot flex between"><span class="status" aria-live="polite"><span id="savestate">${stateText()}</span>${step<=6&&rev?btn('restore','恢复草稿','link'):''}</span>
 <div class="actions flex">${deploymentActions()}</div></div>`}`
 const embedded=markup.includes('<!--directory-->')
 const [top,footer]=markup.split(embedded?'<!--directory-->':'<!--footer-->')
 before.innerHTML=embedded?top+'</div>':top
 after.innerHTML=embedded?'<div class="body">'+footer:footer
 library.hidden=!embedded
 root.classList.toggle('configuring',embedded)
 if(embedded)syncDirectory();else clearDirectory()
 showArt()
 if(step===4&&msg&&msg===nameIssue()){
  const input=root.querySelector('.eventName input')
  input.closest('.eventName').append(root.querySelector('#notice'))
  input.setAttribute('aria-describedby','notice')
  input.setAttribute('aria-invalid','true')
  input.focus()
 }
}
// Keep the browser-local draft independent of the staged server data.
const draftDB='npps4-event-draft-v1'
let draftMessage='',savedOnPage=0,writeDraft=Promise.resolve(),draftTicket=0
function draftTransaction(record){
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open(draftDB,1)
  open.onupgradeneeded=()=>open.result.createObjectStore('events')
  open.onerror=()=>reject(open.error)
  open.onsuccess=()=>{
   const db=open.result,tx=db.transaction('events',record?'readwrite':'readonly')
   const docs=tx.objectStore('events'),key=location.pathname+'|local'
   let result
   if(record)docs.put(record,key)
   else {
    const read=docs.get(key)
    read.onsuccess=()=>{
     result=read.result
     if(result)return
     // Earlier versions used a different suffix; recover those drafts without changing them.
     const cursor=docs.openCursor()
     cursor.onsuccess=()=>{
      const row=cursor.result
      if(!row)return
      if(typeof row.key==='string'&&row.key.startsWith(location.pathname+'|'))result=row.value
      else row.continue()
     }
    }
   }
   tx.oncomplete=()=>{db.close();resolve(result)}
   tx.onabort=()=>{db.close();reject(tx.error)}
  }
 })
}
function updateSaveLabel(){
 const mark=root.querySelector('#savestate')
 if(mark)mark.textContent=stateText()
 const result=root.querySelector('#draftResult')
 if(result)result.textContent=draftMessage
}
function save(){
 if(!same()){draft=structuredClone(data);rev++;sweep()}
 draftEventId=eventId;draftEventBase=eventBase;draftGlobalRevision=head;savedOnPage=step
 const version=++draftTicket,record={rev,step,eventId,eventBase,globalRevision:head,data:draft,scoreMatchPools:scorePools(draft),art:[]}
 if(draft.k===0)record.tokenCollectionCharts=draft.songs.length===1?tokenCharts(byTrack.get(draft.songs[0])):[]
 for(const [i,id] of draft.art.entries()){
  const item=artCache.get(id)
  if(!item)continue
  // Store original uploads for later re-cropping. Demo art is already target-sized.
  const src=item.file||item.src
  record.art.push({id,i,savedRevision:item.savedRevision,name:item.name,mode:item.mode,frame:item.frame,fullCanvas:item.output.width===specs[i].w&&item.output.height===specs[i].h,file:src instanceof Blob?src:src.toDataURL('image/png')})
 }
 draftMessage='正在保存…'
 writeDraft=writeDraft.then(()=>draftTransaction(record)).then(()=>{
  if(version===draftTicket){draftMessage=same()?'已保存到本机':'';updateSaveLabel()}
 }).catch(()=>{
  if(version===draftTicket){draftMessage='本机存储不可用，草稿暂存于当前页面';updateSaveLabel()}
 })
}
const referencedCardIds=event=>[...(event?.focus||[]),...Object.values(event?.additional||{}).map(Number),
 ...(event?.rows||[]).filter(r=>typeof r[3]==='string'&&r[3].startsWith('u')).map(r=>+r[3].slice(1))]
function hydrateEventCards(event,canRender=()=>true){
 const missing=referencedCardIds(event).filter(id=>Number.isInteger(id)&&id>0&&!getCachedCard(id))
 if(!missing.length)return
 const previousTeam=eventTeam(event)
 void ensureCards(missing).then(()=>{reconcileSongState(event,previousTeam);if(canRender())render()}).catch(()=>{})
}
function hydrateRecoveredEvent(event){
 void ensureItems().then(()=>render()).catch(()=>{})
 hydrateEventCards(event)
 void hydrateSongState(event).then(()=>render())
}
async function recoverLocalDraft(){
 try{
  const saved=await draftTransaction()
  if(!saved?.data||!kinds[saved.data.k]||!Array.isArray(saved.art)||!Array.isArray(saved.data.rows)||rev||draftTicket||draft)return
  const cache=[]
  for(const item of saved.art){
   if(saved.data.art[item.i]!==item.id||!specs[item.i])continue
   const file=item.file instanceof Blob?item.file:new Blob([Uint8Array.from(atob(item.file.split(',')[1]),c=>c.charCodeAt(0))],{type:'image/png'})
   const src=await createImageBitmap(file)
   // Older drafts cropped to game dimensions. Preserve those frames until explicitly edited.
   const spec=specs[item.i],dims=item.fullCanvas?spec:{w:spec.dw,h:spec.dh}
   const output=canv(dims.w,dims.h)
   if(item.frame)paint(output,{...item,src},dims)
   else copyImage(output,src)
   cache.push({...item,file,src,output})
  }
  if(rev||draft||draftTicket||finished)return
  const fresh=screenMode==='home'&&step===0&&JSON.stringify(data)===JSON.stringify(defaults(0))
  for(const item of cache)artCache.set(item.id,item)
  draft=saved.data;draftEventId=saved.eventId||newId();draftEventBase=saved.eventBase??null;draftGlobalRevision=validRevision(saved.globalRevision)?saved.globalRevision:null;normalizeSongs(draft)
  rev=saved.rev||1;savedOnPage=pages.includes(saved.step)?saved.step:0
  if(fresh){
   eventId=draftEventId;eventBase=draftEventBase;head=draftGlobalRevision;data=structuredClone(draft);step=savedOnPage;music=initMusic();syncArt();hubKind=data.k
   if(step>0)hydrateRecoveredEvent(data)
   render()
  }else updateSaveLabel()
 }catch{/* Keep the page usable with in-memory drafts when storage is blocked. */}
}

function choose(k){
 policyChoice='';data.songs=[];delete data.tokenCandidates;delete data.noFocus
 delete data.rules;delete data.preset
 if(k===1)data.song_pool_mode='phased'
 else delete data.song_pool_mode
 data.k=k;music=initMusic();data.rows=data.rows.filter(r=>available().includes(r[0]));for(const g of Object.keys(data.files))if(!available().includes(+g))delete data.files[g]
 pending=null
}
const columns=['奖励类别','门槛或起始名次','截止名次','奖励内容','数量']
const template=[[["累计 PT",100,null,"金币",5000],["累计 PT",500,null,"爱心",1],["累计 PT",1000,null,"友情点",100]],[["PT 排名",1,100,"金币",5000],["PT 排名",101,500,"爱心",1],["PT 排名",501,1000,"友情点",100]],[["分数排名",1,100,"金币",5000],["分数排名",101,500,"爱心",1],["分数排名",501,1000,"友情点",100]],[["SM 评分排名",1,100,"金币",5000],["SM 评分排名",101,500,"爱心",1],["SM 评分排名",501,1000,"友情点",100]],[["共同目标",5000,null,"金币",5000],["共同目标",10000,null,"爱心",1],["共同目标",20000,null,"友情点",100]],[["地点任务",1,null,"金币",5000],["地点任务",2,null,"爱心",1],["地点任务",3,null,"友情点",100]]]
let batch=null,page=0,info=''
function pager(n){
 return n<=6?'':`<div class="flex">${page?btn('prevpage','上一页','link'):''}<small>第 ${page+1} / ${Math.ceil(n/6)} 页</small>${(page+1)*6<n?btn('nextpage','下一页','link'):''}</div>`
}
function preview(){
 const {rows,sample,error,name,g}=batch
 return `<div class="flex between"><h3>${groups[g]}　${sample?'导入模板':esc(name)}</h3><span class="sub">${sample?'Excel 首个工作表或 UTF-8 CSV':'导入预览'}</span></div>
 ${rows.length?`<table class="preview"><thead><tr>${columns.map(t=>'<th>'+t+'</th>').join('')}</tr></thead><tbody>${rows.slice(page*6,page*6+6).map(r=>'<tr>'+columns.map((_,i)=>'<td>'+esc(r[i]||'—')+'</td>').join('')+'</tr>').join('')}</tbody></table>${pager(rows.length)}`:''}
 ${error?`<div role="alert" class="box error">${esc(error)}。原奖励已保留。</div>`:sample?`<p class="sub">保留首行表头，每行填写一件奖励。非排名类的截止名次留空。支持 ${prizes.slice(0,8).join('、')} 或焦点卡1、焦点卡2 等${screenMode==='policies'?'模板卡位，也可按下拉选项填写附加奖励卡名称':'已选卡位'}。道具可填 general:编号 或 recovery:编号，例如 general:3、recovery:1。每类最多 100 行、2 MB。</p>`:`<div class="box" role="status">已通过校验。确认后将用这 ${rows.length} 项替换「${groups[g]}」原有的 ${(screenMode==='policies'?rule.rows.filter(r=>r[0]===g):rowsFor(g)).length} 项。其他类别和已保存的草稿保持不变。</div>`}
 <div class="flex between" style="margin-top:16px">${sample?downloads(g):''}${btn('dismiss',sample?(screenMode==='policies'?'返回模板':'返回奖励'):'取消导入')}${sample||error?btn('import-'+g,sample?'选择文件':'重新选择','main'):btn('apply','确认替换奖励','main')}${fileinput(g)}</div>`
}
function fail(m){throw new Error(m)}
function readCSV(buf){
 let text
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch{fail('请将文件另存为 UTF-8 CSV')}
 const result=[]
 for(const [index,line] of text.split(/\x0d\x0a?|\x0a/).entries()){
 if(!line.trim())continue
 let quoted=false,cell='',items=[]
 for(let j=0;j<line.length;j++){
 const ch=line[j]
 if(ch==='"'){
 if(quoted&&line[j+1]==='"'){cell+='"';j++}
 else if(!quoted&&cell.trim()||quoted&&line[j+1]&&line[j+1]!==',')fail('第 '+(index+1)+' 行引号格式错误')
 else quoted=!quoted
 }else if(ch===','&&!quoted){items.push(cell.trim());cell=''}
 else cell+=ch
 }
 if(quoted)fail('第 '+(index+1)+' 行引号未闭合')
 result.push([index+1,[...items,cell.trim()]])
 if(result.length>101)fail('每次最多导入 100 行奖励')
 }
 return result
}
async function readExcel(buf){
 const dv=new DataView(buf),u=i=>dv.getUint16(i,true),v=i=>dv.getUint32(i,true)
 const decoder=new TextDecoder('utf-8',{fatal:true})
 let tail=buf.byteLength-22
 while(tail>=0&&tail>=buf.byteLength-65557&&v(tail)!==0x06054b50)tail--
 if(tail<0||v(tail)!==0x06054b50||u(tail+10)>512)fail('请选择有效的未加密 .xlsx 文件')
 const entries=new Map()
 let pos=v(tail+16)
 for(let i=0;i<u(tail+10);i++){
 if(v(pos)!==0x02014b50)fail('工作簿目录损坏')
 const name=decoder.decode(buf.slice(pos+46,pos+46+u(pos+28)))
 entries.set(name,{offset:v(pos+42),size:v(pos+20),raw:v(pos+24),method:u(pos+10)})
 pos+=46+u(pos+28)+u(pos+30)+u(pos+32)
 }
 async function xml(name){
 if(!entries.has(name))fail('工作簿缺少必要的工作表信息')
 const {offset:o,size,raw,method}=entries.get(name)
 if(v(o)!==0x04034b50||![0,8].includes(method)||raw>4194304)fail('工作表过大或压缩格式不支持')
 const start=o+30+u(o+26)+u(o+28)
 const bytes=new Uint8Array(buf,start,size)
 let text=''
 if(method===0)text=decoder.decode(bytes)
 else{
 const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
 let total=0
 for(;;){
 const {done,value}=await reader.read()
 if(done)break
 total+=value.length
 if(total>raw){await reader.cancel();fail('文件解压大小异常')}
 text+=decoder.decode(value,{stream:true})
 }
 text+=decoder.decode()
 if(total!==raw)fail('工作表内容不完整')
 }
 if(/<!DOCTYPE|<!ENTITY/i.test(text))fail('工作簿格式不支持')
 const doc=new DOMParser().parseFromString(text,'application/xml')
 if(doc.querySelector('parsererror'))fail('工作簿结构错误')
 return doc
 }
 const tags=(node,name)=>Array.from(node.getElementsByTagNameNS('*',name))
 const str=node=>tags(node,'t').map(x=>x.textContent).join('')
 const sheet=tags(await xml('xl/workbook.xml'),'sheet')[0]
 const relId=Array.from(sheet.attributes).find(a=>a.localName==='id')?.value
 const rel=tags(await xml('xl/_rels/workbook.xml.rels'),'Relationship').find(a=>a.getAttribute('Id')===relId)
 const path=rel?.getAttribute('Target')||''
 if(!path||rel.getAttribute('TargetMode')==='External')fail('请选择包含奖励的工作表')
 const doc=await xml(path.startsWith('/')?path.slice(1):'xl/'+path)
 const strings=entries.has('xl/sharedStrings.xml')?tags(await xml('xl/sharedStrings.xml'),'si').map(str):[]
 const result=[]
 for(const r of tags(doc,'row')){
 const line=+r.getAttribute('r'),items=Array(5).fill('')
 for(const c of tags(r,'c')){
 const ref=c.getAttribute('r')||'',type=c.getAttribute('t'),value=tags(c,'v')[0]?.textContent||''
 if(tags(c,'f').length)fail('第 '+line+' 行包含公式，请先粘贴为值')
 const cell=String(type==='s'?strings[+value]??'':type==='inlineStr'?str(c):value).trim()
 if(!cell)continue
 if(!/^[A-E]\d+$/.test(ref))fail('第 '+line+' 行有多余的列')
 if(![null,'n','s','inlineStr','str'].includes(type))fail(ref+' 单元格类型不支持')
 items[ref.charCodeAt(0)-65]=cell
 }
 if(items.some(Boolean))result.push([line,items])
 if(result.length>101)fail('每次最多导入 100 行奖励')
 }
 return result
}
function validateImport(records,targetGroup){
 if(!records.length||records[0][1].join(',')!==columns.join(','))fail('首行表头与模板不符，请检查五列的名称和顺序')
 const lines=[],parsed=[],rows=[]
 for(const [line,fields] of records.slice(1)){
 const [group,a,b,prize,n]=fields,g=groups.indexOf(group)
 let p=prizes.indexOf(prize)
 const prefix='第 '+line+' 行'
 if(fields.length!==5)fail(prefix+'需要 5 列')
 if(!(screenMode==='policies'?policyGroups(rule.k):available()).includes(g)||targetGroup!==g)fail(prefix+'不属于「'+groups[targetGroup]+'」，每个文件只允许一种奖励类别')
 const slot=prize.match(/^焦点卡\s*(\d+)$/)
 if(screenMode==='policies'&&slot){
  p='s'+Number(slot[1])
 }else if(screenMode==='policies'&&Object.values(bonusSlots).some(x=>x[0]===prize)){
  p=Object.keys(bonusSlots).find(key=>bonusSlots[key][0]===prize)
 }else if(slot){
 const id=data.focus[+slot[1]-1]
 if(!id||!index.has(id))fail(prefix+'引用了未选择的焦点卡，请先在奖励页选择对应社员')
 p='u'+id;fields[3]=prize+' · '+labelCard(id)
 }
 if(p===-1)p=parseItem(prize,prefix)
 p=canonicalPrize(p)
 if(isItem(p)){
  if(!itemCatalog.has(p))fail(prefix+'道具不存在或已归档 · '+p)
  fields[3]=itemText(p)
 }
 if(!isRank(g)&&b)fail(prefix+'为非排名奖励，截止名次请留空')
 parsed.push(row(g,a,b||0,p,n))
 lines.push(line);rows.push(fields)
 }
 const error=rewardIssue(parsed,lines,screenMode==='policies'?rule:null)
 if(error)fail(error)
 return {rows,parsed}
}
root.addEventListener('change',async e=>{
 const source=e.target
 if(!source.id.startsWith('rewardfile-')||!source.files?.length)return
 const g=+source.dataset.category
 const file=source.files[0]
 let next
 try{
 if(!/\.(csv|xlsx)$/i.test(file.name))fail('仅支持 .xlsx 和 .csv')
 if(file.size>2097152)fail('文件大小不能超过 2 MB')
 const buf=await file.arrayBuffer()
 const records=/\.csv$/i.test(file.name)?readCSV(buf):await readExcel(buf)
 next=validateImport(records,g)
 }catch(err){next={rows:[],error:/[\u4e00-\u9fff]/.test(err.message)?err.message:'文件读取失败，请按模板重新保存为 .xlsx 或 UTF-8 CSV'}}
 if(!root.contains(source)||file!==source.files[0])return
 batch={g,name:file.name.slice(0,100),...next};page=0;msg='';render()
})
root.addEventListener('click',async e=>{
 const act=e.target.closest('button')?.dataset.act
 if(!act||reading!==null||root.inert)return
 if(act==='retry-songs')return retrySongs()
 if(act==='refresh-deployment')return refreshDeployment()
 if(act==='review-revision')return reviewRevision()
 if(act.startsWith('slot-pick-')&&policyReview){
  const target=act.slice(10)
  slotPickTarget=slotPickTarget===target?null:target
  render();return
 }
 if(act.startsWith('slot-clear-')&&policyReview){
  policyReview.assign[act.slice(11)]=0
  if(slotPickTarget===act.slice(11))slotPickTarget=null
  render();return
 }
 if(act==='filter-events'){filter=window.prompt('活动名称、玩法或状态，留空显示全部',filter)??filter;render();return}
 if(act.startsWith('release-')){const [,action,id]=act.split('-');return releaseAction(action,id)}
 if(act==='edit-rules'){try{await editRules()}catch(error){msg=failure(error);render()}return}
 if(act==='preview-time'){const n=window.prompt('提前预告分钟数',String(data.preview_minutes||0));if(n!==null&&/^\d+$/.test(n)&&+n<=525600){data.preview_minutes=+n;store();render()}return}
 if(act.startsWith('clone-event-'))return reopen(act.slice(12),true)
 if(act.startsWith('open-event-'))return reopen(act.slice(11))
 if(act==='close-dialog'){e.target.closest('dialog')?.close();return}
 if(act==='page-reset'){requestReset();return}
 if(act==='confirm-reset'){e.target.closest('dialog')?.close();clearPage();render();store();return}
 if(act.startsWith('zoom-')){zoomArt(+act.slice(5));return}
 if(act==='save'&&canSave()){
  if(pending!==null){msg='请先确认或取消切换玩法';render();return}
  if(editor||policyReview||batch&&!batch.sample&&!batch.error){msg='请先确认当前预览，或取消预览后保存草稿。';render();return}
  save();updateSaveLabel();store();render();return
 }
 if(act!=='leaveHere')pendingSection=null
 if(screenMode==='deploy'&&!finished&&(/^(tab|edit|fix)[0-6]$/.test(act)||['review','stayHere','leaveHere','back'].includes(act))){
  msg='';info=''
  if(act==='leaveHere'&&pendingSection!==null)navigateTo(pendingSection,true)
  else if(act==='review'||act==='back')navigateTo(6)
  else if(act!=='stayHere'&&act!=='leaveHere'){
   const i=+act.slice(-1)
   navigateTo(i)
   if(act==='fix4'&&nameIssue())msg=nameIssue()
   if(act==='fix3'&&rosterIssue(data.focus,data.multi))cardsOpen=true
  }
  render();store()
  if(root.getBoundingClientRect().top<0)root.scrollIntoView({block:'start'})
  return
 }
 if(act.startsWith('items-')){itemAction(act);return}
 if(act.startsWith('hub-')){itemPick=null;await policyAction(act);render();store();return}
 if(act==='cards-toggle'){cardsOpen=!cardsOpen;msg='';render();store();return}
 if(screenMode==='deploy'&&finished&&act!=='new')return
 msg='';info=''
 if(act.startsWith('preview-')){
  const id=+act.slice(8);cardsOpen=true;render()
  syncDirectory(id)
  store();return
 }
 if(act.startsWith('art-'))return artAction(act)
 if(act.startsWith('import-')){root.querySelector('#rewardfile-'+act.slice(7)).click();return}
 if(step===0&&act.startsWith('team-'))setEventTeam(+act.slice(5))
 else if(act==='nofocus'&&jpEntry(data.k,9)){
  if(data.focus.length)msg='请先移除已选的焦点卡，再切换到「无活动卡」。'
  else{data.noFocus=true;cardsOpen=false;policyChoice=''}
 }else if(act==='solo'||act==='multi'){
 delete data.noFocus
 if(policyChoice&&data.multi!==(act==='multi')&&((requiredPeople(byPolicy(data.k,policyChoice)||pickedPolicy())===1)!==(act==='solo')))policyChoice=''
 data.multi=act==='multi'
 if(!data.multi&&data.focus.length>1)msg='请移除多余的卡，保留一张单人活动卡。'
 }else if(act.startsWith('select-')){
 toggleCard(+act.slice(7))
 }else if(step===2&&/^(token-clear|sm-phase-|unsong-|songnext|songprev)/.test(act))songAction(act)
 else if(act.startsWith('group-')){groupOpen=+act.slice(6);page=0}
 else if(act==='closegroup'){groupOpen=null;page=0}
 else if(act.startsWith('sample-')){const g=+act.slice(7);batch={sample:true,g,rows:template[g]};page=0}
 else if(act==='apply'&&batch&&!batch.sample&&!batch.error){
 const {g,name,parsed}=batch
 if(screenMode==='policies'){
  rule.rows=rule.rows.filter(r=>r[0]!==g).concat(parsed)
  batch=null;page=0;branchNote='';waitingAction=null;render();store();return
 }
 data.rows=data.rows.filter(r=>r[0]!==g).concat(parsed).sort((a,b)=>a[0]-b[0])
 data.files[g]={name,edited:false}
 info=groups[g]+'已导入 '+parsed.length+' 项。';batch=null;page=0}
 else if(act==='dismiss'){batch=null;page=0}
 else if(act==='prevpage')page--
 else if(act==='nextpage')page++
 else if(act.startsWith('kind')){
 const k=+act.slice(4)
 if(k===data.k)pending=null
 else if(data.songs.length||data.tokenCandidates?.length||data.rows.some(r=>!available(k).includes(r[0])))pending=k
 else choose(k)
 }else if(act==='switch'&&pending!==null)choose(pending)
 else if(act==='cancel')pending=null
 else if(act==='restore'){
  policyChoice='';eventId=draftEventId;eventBase=draftEventBase;head=draftGlobalRevision;data=structuredClone(draft);music=initMusic();pending=null;syncArt();sweep()
  hydrateRecoveredEvent(data)
 }
 else if(pending!==null)msg='请先确认或取消切换玩法'
 else if(act==='save')return
 else if(act==='add'){page=Math.floor(rowsFor(groupOpen).length/6);data.rows.push(row(groupOpen,'',0,0,1));markEdit(groupOpen)}
 else if(act.startsWith('del')){data.rows.splice(+act.slice(3),1);markEdit(groupOpen)}
 else if(act==='new'){
  try{
   const latest=await api.loadEvents()
   if(!validRevision(latest.revision))throw Error('服务端未返回有效版本')
   shared=latest.document;policyBank=shared.templates;head=latest.revision;templateCatalogRevision=latest.revision
   for(const key of Object.keys(templateRevisions))delete templateRevisions[key]
   eventId=newId();eventBase=null;draftTicket++;draftMessage='';cardsOpen=false;itemPick=null;policyChoice='';data=defaults(data.k);step=0;music=initMusic();clearDirectory();finished=false;rev=0;draft=null;syncArt();sweep()
  }catch(error){msg=failure(error)}
 }
 else if(act==='next'&&step>=6){
  await hydrateSongState(data)
  if(issues().some(Boolean)){step=6;msg='请先完善待处理的配置'}
  else if(step===6){if(!same())save();step=7}
  else if(same())await submitEvent()
  else{step=6;msg='配置有修改，请重新核对配置'}
 }
 render();store()
 if(act.startsWith('sm-phase-'))root.querySelector('.smPhases [aria-pressed=true]')?.focus({preventScroll:true})
 if((act==='next'||act==='new')&&root.getBoundingClientRect().top<0)root.scrollIntoView({block:'start'})
})
root.addEventListener('input',e=>{
 const f=e.target.dataset.field,v=e.target.value
 if(!f||finished||step>5)return
 info=''
 let redraw=false
 if(f==='name'){
  data.name=v
  e.target.removeAttribute('aria-invalid')
  e.target.removeAttribute('aria-describedby')
 }
 else if(f[0]==='r'){
 const [i,j]=f.slice(1).split('-').map(Number),r=data.rows[i]
 if(j===0){if(isRank(r[0])!==isRank(+v)){r[1]='';r[2]=''}redraw=true}
 if(j===3&&v==='@items'){openItemPicker(r[0],i);render();return}
 r[j]=j===3&&/^\d+$/.test(v)?+v:v;markEdit(r[0])
 }else{
 data.times[+f[1]]=v;derive()
 for(const i of times())if(auto(i))root.querySelector('[data-field="t'+i+'"]').value=data.times[i]
 root.querySelector('#date-note').innerHTML=timeNote()
 }
 msg=''
 if(redraw)render()
 else{root.querySelector('#notice').textContent='';const status=root.querySelector('#savestate');if(status)status.textContent=stateText()}
 store()
})
render()
recoverLocalDraft()
void refreshDeployment()
return pick
}
