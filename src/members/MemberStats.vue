<script setup lang="ts">
import { computed, ref } from 'vue'
import { cardLevelCap, colors, effects, skillAt, statsAt, type Card, type Catalog } from './catalog'
import type { MemberText } from './text'
import LevelControl from './LevelControl.vue'

const props = defineProps<{ card: Card; data: Catalog; l: MemberText; rows?: number[][] }>()
const previewLevel = defineModel<number>('previewLevel')
const preset = ref(2)
const custom = ref<number>()
const skill = defineModel<number>('skillLevel', { default: 1 })
const curve = defineModel<number>('curve', { default: 1 })
const cap = computed(() => cardLevelCap(props.card, props.data))
const level = computed(() => {
  if (previewLevel.value != null) return previewLevel.value
  const rows = props.card.stats
  return custom.value == null ? rows[Math.min(preset.value, rows.length - 1)][0] : Math.min(custom.value, cap.value)
})
const stats = computed(() =>
  props.rows?.[level.value - 1]
  ?? statsAt(props.card, props.data, level.value, curve.value)
  ?? props.card.stats.find(row => row[0] === level.value)?.slice(1)
)
const stage = computed(() => {
  const i = props.card.stats.findIndex(row => row[0] === level.value)
  return props.l.t(['初始', props.card.rank === 2 ? '觉醒' : '未觉醒满级', '觉醒满级'][i] || '')
})
const skillCap = computed(() => props.card.sid ? props.data.skillLevels[props.card.sid]?.length ?? 0 : 0)
const skillLv = computed(() => Math.min(skill.value, skillCap.value))
const skillInfo = computed(() => {
  const { card: c, data, l: { t, tr } } = props
  const row = skillAt(c, data, skillLv.value)
  if (!row) return []
  const [n, chance, amount, duration, limit, exp] = row
  const when: Record<number, string> = {
    1: tr('每 '+n+' 秒',n+'秒ごと','Every '+n+' s'),
    3: tr('每 '+n+' 个节奏图标','リズムアイコン'+n+'個ごと','Every '+n+' icons'),
    4: tr('每 '+n+' COMBO',n+'コンボごと','Every '+n+' combo'),
    5: tr('每 '+n+' 分',n+'点ごと','Every '+n+' pts.'),
    6: tr('每 '+n+' 个 PERFECT','PERFECT '+n+'回ごと','Every '+n+' PERFECTs'),
    12: tr('每 '+n+' 个星星 PERFECT','スターPERFECT '+n+'回ごと','Every '+n+' star PERFECTs'),
    100: t('连锁发动'),
  }
  let value = amount ? ' ' + amount : ''
  if (c.effect === 0) value = exp ? ' +' + exp : ''
  if ([2000, 2600].includes(c.effect)) value = ' ×' + amount
  if ([2100, 2400].includes(c.effect)) value = ''
  return [when[c.trigger], c.trigger ? chance + tr('% 概率','%の確率','% chance') : '',
    t(effects[c.effect]) + value, duration ? duration + tr(' 秒','秒',' s') : '',
    limit ? tr('最多 '+limit+' 次','最大'+limit+'回','Up to '+limit+' times') : ''].filter(Boolean)
})

function setLevel(n: number, index?: number) {
  if (previewLevel.value != null) {
    previewLevel.value = n
    return
  }
  if (index !== undefined) preset.value = index
  custom.value = index === undefined ? n : undefined
}
</script>

<template>
  <section id="statBlock">
    <LevelControl :key="card.id" :l="l" :presets="card.stats.map(row => row[0])" :max="cap" :value="level" @change="setLevel" />
    <div id="statResult" aria-live="polite">
      <div class="meters">
        <template v-for="(color, i) in colors.slice(0, 3)" :key="color">
          <span>{{ color }}</span>
          <progress :class="color" class="progress" :value="stats?.[i+1] ?? 0" :max="Math.max(1, ...(stats?.slice(1) ?? [1]))"></progress>
          <b>{{ stats ? stats[i+1] : '—' }}</b>
        </template>
      </div>
      <p class="line muted">
        HP <b>{{ stats ? stats[0] : '—' }}</b>
        <span class="ml-auto">{{ stage }}</span>
        <select v-if="level > 100" id="limitCurve" v-model.number="curve" :aria-label="l.t('突破曲线')">
          <option v-for="(_, id) in data.limitGrowth" :key="id" :value="id">{{ l.t('突破曲线') }} {{ id }}</option>
        </select>
        Lv.{{ level }}
      </p>
    </div>
  </section>
  <section id="skillBlock">
    <template v-if="card.sid && skillCap">
      <LevelControl :key="card.id" :l="l" skill :presets="[1,8,16]" :max="skillCap" :value="skillLv" @change="skill = $event" />
      <div id="skillResult" aria-live="polite">
        <div class="line mt-2">
          <b :title="l.hint(data.zh.added.skills.includes(card.sid), card.skill)">{{ l.skill(card) }}</b>
          <span class="ml-auto muted">Lv.{{ skillLv }} · ID {{ card.sid }}</span>
        </div>
        <p class="description mt-1">
          <span v-if="skillLv > card.skillCap" class="tag boosted mr-1">{{ l.t('临时提升') }}</span>
          <template v-for="(part, i) in skillInfo" :key="i">
            <span v-if="i"> · </span><span class="part">{{ part }}</span>
          </template>
        </p>
      </div>
    </template>
    <template v-else-if="card.sid">
      <div class="line">
        <b :title="l.hint(data.zh.added.skills.includes(card.sid), card.skill)">{{ l.skill(card) }}</b>
        <span class="ml-auto muted">ID {{ card.sid }}</span>
      </div>
      <p class="muted mt-1">{{ l.tr('无法加载原版技能等级表', '元の特技テーブルを読み込めません', 'Original skill table unavailable') }}</p>
    </template>
    <template v-else><b>{{ l.t('技能') }}</b><p class="muted mt-1">{{ l.t('无技能') }}</p></template>
  </section>
</template>

<style scoped>
section { margin-top: .95rem; padding-top: .95rem; border-top: 1px solid var(--border); font-size: .84rem; }
.meters { display: grid; grid-template-columns: 3rem 1fr auto; align-items: center; gap: .38rem .6rem; margin-block: .7rem .45rem; }
.meters b { text-align: right; }
.meters .progress { margin: 0; height: .42rem; --bulma-progress-value-background-color: var(--accent); }
.meters progress::-webkit-progress-value { background: var(--accent); }
.meters progress::-moz-progress-bar { background: var(--accent); }
.muted { font-size: .75rem; white-space: nowrap; }
select { font-size: .75rem; background: transparent; border: none; color: #b82565; }
.description { text-wrap: balance; line-height: 1.65; }
.part { display: inline-block; }
.boosted { background: #f1ebff; color: #8056b0; height: 1.55em; font-size: .7rem; }
</style>
