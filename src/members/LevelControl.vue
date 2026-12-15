<script setup lang="ts">
import { ref } from 'vue'
import type { MemberText } from './text'

const props = defineProps<{ l: MemberText; skill?: boolean; presets: number[]; max: number; value: number }>()
const emit = defineEmits<{ change: [value: number, preset?: number] }>()
const invalid = ref(false)
let start: number | undefined
const id = props.skill ? 'skillLevel' : 'cardLevel'

function begin(e: FocusEvent) {
  const input = e.target as HTMLInputElement
  start = props.value
  input.select()
}
function edit(e: Event) {
  const input = e.target as HTMLInputElement
  invalid.value = !/^\d+$/.test(input.value) || !input.validity.valid
  if (!invalid.value) emit('change', input.valueAsNumber)
}
function finish(e: FocusEvent) {
  const input = e.target as HTMLInputElement
  if (invalid.value && start !== undefined) emit('change', start)
  input.value = String(invalid.value ? start : props.value)
  invalid.value = false
}
function keydown(e: KeyboardEvent) {
  const input = e.target as HTMLInputElement
  if (e.key === 'Escape') invalid.value = true
  else if (e.key !== 'Enter') return
  else if (invalid.value) return input.select()
  input.blur()
}
</script>

<template>
  <div class="line level-row">
    <h3>{{ l.t(skill ? '技能' : '基础属性') }}</h3>
    <div class="line controls ml-auto">
      <div class="buttons has-addons mb-0 range-tabs">
        <button v-for="(n, i) in presets" :key="n" class="button is-small mb-0" :class="{ 'is-active': value === n }"
          :disabled="n > max" :aria-pressed="value === n" :data-level="skill ? undefined : i"
          :data-skill-level="skill ? n : undefined" @click="emit('change', n, i)">Lv.{{ n }}</button>
      </div>
      <label class="input is-small field-level" :class="{ 'is-danger': invalid }">
        <input :id="id" :value="value" :aria-label="l.t(skill ? '技能等级' : '卡片等级')" :aria-invalid="invalid"
          :aria-describedby="id + 'Error'" type="number" inputmode="numeric" enterkeyhint="done" min="1" :max="max"
          step="1" :disabled="max === 1" @focus="begin" @input="edit" @blur="finish" @keydown.stop="keydown" />
        <span>/ {{ max }}</span>
      </label>
    </div>
  </div>
  <p v-show="invalid" :id="id + 'Error'" class="help is-danger has-text-right" role="alert">
    {{ l.tr('请输入 1–' + max + ' 的整数', '1～' + max + ' の整数を入力してください', 'Enter a whole number from 1 to ' + max) }}
  </p>
</template>

<style scoped>
.level-row { flex-wrap: wrap; gap: .35rem; }
h3 { font-weight: 700; font-size: .86rem; }
.controls { gap: .35rem; }
.controls .button { padding-inline: .32rem; font-size: .73rem; }
.field-level { width: auto; padding-inline: .3rem; font-size: .72rem; white-space: nowrap; background: var(--level-bg); border-color: var(--level-bg); }
.field-level:focus-within { outline: 2px solid var(--smile); outline-offset: 1px; }
.field-level.is-danger { border-color: #ff6685; }
.field-level input { background: transparent; border: 0; text-align: center; outline: none; width: 3.6ch; padding: 0; color: white; font-size: .81rem; font-weight: 600; appearance: textfield; }
.field-level input::-webkit-inner-spin-button, .field-level input::-webkit-outer-spin-button { appearance: none; }
.field-level span { color: #e4e7ee; }
</style>
