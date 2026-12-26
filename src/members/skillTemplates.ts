import { effects, triggers, type Card, type Catalog } from './catalog'
import { changedSkillFields, draftKey, editableFields, readDraft, skillScope, type Changes } from './editor'
import type { MemberText } from './text'

export const isSkill = (key: string) => key.startsWith('skill.')
export const canChoose = (c: Card) => [1,2,3,4,5].includes(c.kind)
export function typeLabel(c: Card, l: MemberText) {
  if (!c.sid) return l.t('无技能')
  return l.t(effects[c.effect]) + (c.trigger ? ' · ' + l.t(triggers[c.trigger]) : '')
}

export function createLibrary(data: Catalog) {
  // Only skills with a catalog reference have a known effect, trigger and cap.
  const skills = new Map<number, Card>()
  // Templates arrive lazily. Call refresh() after loading a reference card and its level table.
  function refresh() {
    if (data.baselines) {
      for (const c of data.baselines.values()) {
        if (c.sid && data.skillLevels[c.sid]?.length && !skills.has(c.sid)) skills.set(c.sid,c)
      }
    }
    for (const c of data.cards) {
      if (c.sid && data.skillLevels[c.sid]?.length && !skills.has(c.sid)) skills.set(c.sid,c)
    }
  }
  refresh()
  function allowed(card: Card, template: Card) {
    return canChoose(card) && (card.kind === 4 ? template.effect === 0 : template.effect > 0 && !!template.trigger)
  }
  function resolve(card: Card, sid: number) {
    if (sid === (card.sid ?? 0)) return {card, data}
    if (!canChoose(card)) throw Error('Unsupported kind')
    if (!sid) return {card:{...card, sid:null, skill:'', effect:-1, trigger:0, skillCap:0},data}
    if (!skills.has(sid)) refresh()
    const ref = skills.get(sid)
    if (!ref || !allowed(card,ref)) throw Error('Unknown skill template')
    // Keep the original name and scope. Borrow only the mechanical definition
    // and its complete level table. Never change the shared catalog object.
    const id = card.sid ?? sid
    const edited = {...card,sid:id,skill:card.sid ? card.skill : ref.skill,
      effect:ref.effect,trigger:ref.trigger,skillCap:ref.skillCap}
    const table = {...data.skillLevels,[id]:data.skillLevels[sid]}
    return {card:edited,data:{...data,skillLevels:table}}
  }
  function decode(card: Card, raw: string|null) {
    const parsed = raw===null ? {} : JSON.parse(raw)
    const template = parsed.skillTemplate
    const sid = template === undefined ? card.sid??0 : template.sid
    if(!Number.isInteger(sid)||sid<0)throw Error('Invalid skill reference')
    const edited=resolve(card,sid)
    if(template && (template.effect!==edited.card.effect||template.trigger!==edited.card.trigger))throw Error('Stale template')
    const record = readDraft({getItem:()=>raw},card.id,editableFields(edited.card,edited.data))
    return {...record,sid}
  }
  function encode(card: Card, sid: number, changes: Changes, growth?: unknown) {
    const c=resolve(card,sid).card
    const skillTemplate = sid===(card.sid??0) ? undefined : {sid,effect:c.effect,trigger:c.trigger}
    return skillTemplate||growth||Object.keys(changes).length
      ? JSON.stringify({unitId:card.id,changes,growth,skillTemplate}) : null
  }

  function prepare(storage:Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, card:Card, raw:string|null, sid:number, changes:Changes, growth:unknown, sync:boolean, peerIds?: readonly number[]) {
    const sourceCard=data.baselines?.get(card.id)??card
    const saved=decode(sourceCard,raw)
    const edited=resolve(sourceCard,sid)
    const typeChanged=saved.sid!==sid
    const sourceFields=editableFields(edited.card,edited.data)
    const fields=changedSkillFields(sourceFields,typeChanged?{}:saved.changes,changes)
    const cards=sync?skillScope(sourceCard,data,peerIds).cards:[sourceCard]
    const overwrites=new Set<number>()
    const replace=new Set<number>()
    const writes=cards.map(target=>{
      const key=draftKey(target.id)
      const before=storage.getItem(key)
      if(target.id===sourceCard.id) {
        if(raw!==before)throw Error('Stale draft')
        return {key,before,after:encode(sourceCard,sid,changes,growth)}
      }
      const old=decode(target,before)
      const merged={...old.changes}
      if(old.sid!==sid){
        replace.add(target.id)
        if(old.sid!==target.sid || Object.keys(merged).some(isSkill))overwrites.add(target.id)
        for(const key of Object.keys(merged))if(isSkill(key))delete merged[key]
        for(const [key,n] of Object.entries(changes))if(isSkill(key))merged[key]=n
      }else{
        for(const {key} of fields){
          if(merged[key]!==undefined&&merged[key]!==changes[key])overwrites.add(target.id)
          if(changes[key]===undefined)delete merged[key]
          else merged[key]=changes[key]
        }
      }
      const after=encode(target,sid,merged,old.growth)
      decode(target,after)
      return {key,before,after}
    })
    function put(key:string,value:string|null){
      if(value===null)storage.removeItem(key)
      else storage.setItem(key,value)
    }
    return {cards,fields,overwrites,replace,saved,typeChanged,source:writes[0].after,apply(){
      if(writes.some(w=>storage.getItem(w.key)!==w.before))throw Error('Draft changed during review')
      const done:typeof writes=[]
      try{
        for(const w of writes){put(w.key,w.after);done.push(w)}
      }catch(err){
        for(const w of done.reverse())put(w.key,w.before)
        throw err
      }
    }}
  }
  return {skills,allowed,resolve,decode,prepare,encode,refresh}
}
