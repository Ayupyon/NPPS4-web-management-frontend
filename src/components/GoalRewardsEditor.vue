<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { GoalReward, GoalRewards, RewardTemplate } from '../api/songs'

const props = defineProps<{ modelValue: GoalRewards | undefined; templates: RewardTemplate[]; listId: string }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: GoalRewards): void }>()

const open = ref(false)
const jsonOpen = ref(false)
const jsonText = ref('')
const jsonError = ref('')
const badRows = ref<Set<number>>(new Set())
const applyName = ref('')

const rows = computed<GoalReward[]>(() => (Array.isArray(props.modelValue) ? props.modelValue : []))
const templateNames = computed(() => props.templates.map((t) => t.name))

const summary = computed(() => {
  const custom = rows.value.filter((r) => r.overrides && Object.keys(r.overrides).length).length
  return `${rows.value.length} 条奖励${custom ? `（${custom} 条含覆盖）` : ''}`
})

function resetJson() {
  jsonText.value = JSON.stringify(rows.value, null, 2)
  jsonError.value = ''
}
watch(jsonOpen, (v) => v && resetJson())
watch(
  () => props.modelValue,
  () => {
    if (jsonOpen.value) resetJson()
  },
  { deep: true },
)

function setRows(next: GoalReward[]) {
  emit('update:modelValue', next)
}
function setTemplate(i: number, name: string) {
  setRows(rows.value.map((r, idx) => (idx === i ? { ...r, template: name } : r)))
}
function setOverrides(i: number, ev: Event) {
  const text = (ev.target as HTMLInputElement).value.trim() || '{}'
  try {
    const v: unknown = JSON.parse(text)
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not object')
    badRows.value.delete(i)
    setRows(rows.value.map((r, idx) => (idx === i ? { ...r, overrides: v as Record<string, unknown> } : r)))
  } catch {
    badRows.value.add(i)
  }
  badRows.value = new Set(badRows.value)
}
function addRow() {
  setRows([...rows.value, { template: templateNames.value[0] ?? '', overrides: {} }])
}
function removeRow(i: number) {
  badRows.value = new Set()
  setRows(rows.value.filter((_, idx) => idx !== i))
}

function applyTemplate() {
  const t = props.templates.find((x) => x.name === applyName.value)
  if (!t) return
  const derived: GoalReward[] = []
  for (const r of t.rewards ?? []) {
    if (r && typeof r === 'object' && typeof (r as GoalReward).template === 'string') {
      const g = r as GoalReward
      derived.push({ template: g.template, overrides: g.overrides && typeof g.overrides === 'object' ? { ...g.overrides } : {} })
    }
  }
  if (derived.length) {
    if (rows.value.length && !window.confirm(`用模板「${t.name}」的 ${derived.length} 条奖励替换当前配置？`)) return
    setRows(derived)
  } else {
    setRows([...rows.value, { template: t.name, overrides: {} }])
  }
  applyName.value = ''
}

/** Mirror of the backend `Reward` model: only these keys, `template` required, `overrides` an object. */
function validateRewards(v: unknown): string | null {
  if (!Array.isArray(v)) return '必须是数组 [{ "template": "...", "overrides": {} }]'
  for (const [i, r] of v.entries()) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return `第 ${i + 1} 项必须是对象`
    const o = r as Record<string, unknown>
    for (const k of Object.keys(o)) {
      if (!['live_goal_reward_id', 'template', 'overrides'].includes(k)) return `第 ${i + 1} 项含有不支持的字段 ${k}`
    }
    if (typeof o.template !== 'string' || !o.template) return `第 ${i + 1} 项缺少 template（字符串）`
    if (o.overrides !== undefined && (!o.overrides || typeof o.overrides !== 'object' || Array.isArray(o.overrides))) return `第 ${i + 1} 项的 overrides 必须是对象`
    if (o.live_goal_reward_id !== undefined && (!Number.isInteger(o.live_goal_reward_id) || (o.live_goal_reward_id as number) <= 0)) {
      return `第 ${i + 1} 项的 live_goal_reward_id 必须是正整数`
    }
  }
  return null
}

function applyJson() {
  try {
    const v: unknown = JSON.parse(jsonText.value)
    const err = validateRewards(v)
    if (err) {
      jsonError.value = err
      return
    }
    emit('update:modelValue', v as GoalRewards)
    jsonError.value = ''
  } catch (e) {
    jsonError.value = e instanceof Error ? e.message : 'JSON 无效'
  }
}
</script>

<template>
  <div class="goal-rewards">
    <div class="is-flex is-align-items-center" style="gap: 0.5rem">
      <button type="button" class="button is-small is-light" @click="open = !open">{{ open ? '▾' : '▸' }} 目标奖励 Goal Rewards</button>
      <span class="is-size-7 has-text-grey">{{ summary }}</span>
    </div>

    <div v-if="open" class="box mt-2" style="box-shadow: none; border: 1px solid var(--border)">
      <datalist :id="listId">
        <option v-for="n in templateNames" :key="n" :value="n" />
      </datalist>

      <div class="is-flex is-flex-wrap-wrap is-align-items-center mb-2" style="gap: 0.4rem">
        <div class="select is-small">
          <select v-model="applyName">
            <option value="">选择奖励模板…</option>
            <option v-for="t in templates" :key="t.name" :value="t.name">{{ t.name }}（{{ t.reward_count }}）</option>
          </select>
        </div>
        <button type="button" class="button is-small is-primary is-light" :disabled="!applyName" @click="applyTemplate">套用 / 追加</button>
        <button type="button" class="button is-small is-light ml-auto" @click="jsonOpen = !jsonOpen">{{ jsonOpen ? '收起 JSON' : '编辑 JSON' }}</button>
      </div>

      <div class="table-container" style="max-height: 280px; overflow: auto">
        <table class="table is-narrow is-fullwidth is-size-7">
          <thead>
            <tr><th style="width: 70px">ID</th><th>模板 template</th><th>覆盖 overrides (JSON)</th><th style="width: 2rem"></th></tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in rows" :key="i">
              <td class="has-text-grey">{{ r.live_goal_reward_id ?? '自动' }}</td>
              <td>
                <input class="input is-small" :list="listId" :value="r.template" @change="setTemplate(i, ($event.target as HTMLInputElement).value)" />
              </td>
              <td>
                <input
                  class="input is-small"
                  :class="{ 'is-danger': badRows.has(i) }"
                  :value="JSON.stringify(r.overrides ?? {})"
                  placeholder='{"amount": 500}'
                  @change="setOverrides(i, $event)"
                />
              </td>
              <td><button type="button" class="delete is-small" title="删除" @click="removeRow(i)"></button></td>
            </tr>
            <tr v-if="!rows.length"><td colspan="4" class="has-text-centered has-text-grey">暂无奖励</td></tr>
          </tbody>
        </table>
      </div>
      <button type="button" class="button is-small is-light" @click="addRow">＋ 添加奖励行</button>
      <p v-if="badRows.size" class="help is-danger">有行的 overrides 不是合法 JSON 对象，修改未生效。</p>

      <div v-if="jsonOpen" class="mt-2">
        <textarea v-model="jsonText" class="textarea is-small is-family-monospace" rows="8" spellcheck="false"></textarea>
        <div class="is-flex is-align-items-center mt-1" style="gap: 0.5rem">
          <button type="button" class="button is-small is-primary" @click="applyJson">应用 JSON</button>
          <button type="button" class="button is-small is-light" @click="resetJson">还原</button>
          <span v-if="jsonError" class="help is-danger m-0">{{ jsonError }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
