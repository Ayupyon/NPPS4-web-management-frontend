<script setup lang="ts">
import { computed } from 'vue'
import { effects, triggers, type Card, type Catalog } from './catalog'
import { editableFields, type Field, type Changes } from './editor'
import type { MemberText } from './text'

const props = defineProps<{
  card: Card; data: Catalog; edited: Card; templateId: number; level: number; l: MemberText
  fields: Field[]; changes: Changes; invalid: Set<string>
}>()
const t = (s: string) => props.l.t(s)
const tr = (cn: string, jp: string, en: string) => props.l.tr(cn, jp, en)
// The preview can reuse the card's original skill ID with a different level table.
// Read the untouched 59.4 catalog for the left column, independent of saved edits.
const original = computed(() => editableFields(props.card, props.data))
const originalMax = computed(() => props.card.sid ? props.data.skillLevels[props.card.sid]?.length ?? 0 : 0)
const missing = computed(() => !!originalMax.value && props.level > originalMax.value)

type Value = { text: string; invalid?: boolean }
function describe(card: Card, sid: number, fields: Field[], live: boolean) {
  const values = new Map<string, Value>()
  values.set('type', { text:card.sid ? t(effects[card.effect]) : t('无技能') })
  if (!card.sid) return values
  if (card.trigger) values.set('trigger', {text:t(triggers[card.trigger])})
  const row = props.data.skillLevels[sid]?.[props.level - 1]
  if (!row) return values
  if (card.effect === 0) values.set('exp', {text:'+' + row[5]})
  for (const f of fields) {
    if (f.group !== 'skill' || f.level !== props.level) continue
    const n = live ? props.changes[f.key] ?? f.base : f.base
    // The same storage column may mean an absolute amount or a multiplier.
    const col = f.key.split('.')[2]
    const key = col === '2' && f.decimal ? 'ratio' : col
    const invalid = live && props.invalid.has(f.key)
    let text = String(n)
    if (f.unit) text += ' ' + t(f.unit)
    if (key === '1') text += '%'
    if (key === 'ratio') text = '×' + text
    if (key === '3') text += ' ' + t('秒')
    if (key === '4') text += tr(' 次',' 回','')
    values.set(key, {text:invalid ? tr('输入无效','入力エラー','Invalid input') : text, invalid})
  }
  return values
}
const rows = computed(() => {
  const before = describe(props.card, props.card.sid ?? 0, original.value, false)
  const after = describe(props.edited, props.templateId, props.fields, true)
  const labels = [
    ['type',tr('技能类型','特技タイプ','Skill type')],
    ['trigger',tr('发动条件','発動条件','Trigger')],
    ['0',t('发动阈值')], ['1',tr('发动概率','発動確率','Chance')],
    ['2',t('效果值')], ['ratio',tr('效果倍率','倍率','Multiplier')],
    ['3',tr('持续时间','効果時間','Duration')], ['4',t('发动次数上限')], ['exp',t('技能经验获取')],
  ]
  return labels.filter(([key]) => before.has(key) || after.has(key)).map(([key,label]) => {
    const from = before.get(key), to = after.get(key)
    return {key,label,from,to,changed:from?.text !== to?.text}
  })
})
</script>

<template>
  <section id="skillComparison" aria-labelledby="compareTitle">
    <table>
      <thead>
        <tr>
          <th scope="col" id="compareTitle">{{tr('技能对照','特技比較','Skill comparison')}} <span class="level-pill">Lv.{{level}}</span></th>
          <th scope="col">{{tr('原版技能','元の特技','Original skill')}}
            <small v-if="missing">{{tr('最高','上限','Max')}} Lv.{{originalMax}}</small>
          </th>
          <th scope="col">{{tr('编辑后技能','変更後の特技','Edited skill')}}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="item in rows" :key="item.key" :data-compare="item.key">
          <th scope="row">{{item.label}}</th>
          <td :class="{empty:!item.from}">{{item.from?.text ?? '—'}}</td>
          <td :class="{different:item.changed,empty:!item.to,invalid:item.to?.invalid}">{{item.to?.text ?? '—'}}</td>
        </tr>
      </tbody>
    </table>
    <p v-if="missing" class="missing-level">
      {{tr('原版技能没有这个等级，无法对照该级数值。','元の特技にはこのレベルがありません。','No original values exist for this level.')}}
    </p>
  </section>
</template>

<style scoped>
#skillComparison { margin-top: 1.25rem; border: 1px solid var(--border); border-radius: .7rem; overflow: hidden; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; color: var(--ink); font-size: .85rem; font-variant-numeric: tabular-nums; }
th, td { padding: .53rem 1rem; text-align: left; vertical-align: middle; line-height: 1.45; overflow-wrap: anywhere; }
th:first-child { width: 30%; }
thead th { background: var(--cream); font-weight: 700; color: var(--ink); }
thead th:last-child { background: #ffeef5; color: #aa245e; }
.level-pill { display: inline-block; padding: .08rem .4rem; margin-left: .22rem; border-radius: .4rem; background: #484c55; color: white; font-size: .72rem; white-space: nowrap; }
tbody tr { border-top: 1px solid var(--border); }
tbody th, small { color: var(--ink-soft); font-weight: 500; }
td:last-child { background: #fffbfd; }
td.different { color: #b72462; font-weight: 700; }
td.empty { color: #918b98; font-weight: 400; }
td.invalid { color: #b83247; background: #fff1ef; }
small { display: inline-block; margin-left: .3rem; }
.missing-level { padding: .65rem 1rem; font-size: .8rem; color: var(--ink-soft); border-top: 1px solid var(--border); }
@media (max-width: 600px) {
  th, td { padding: .5rem .42rem; font-size: .77rem; }
  .level-pill, small { display: block; width: fit-content; margin: .2rem 0 0; }
  .missing-level { padding: .55rem; font-size: .75rem; }
}
</style>
