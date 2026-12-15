<script setup lang="ts">
import type { Changes, Field } from './editor'
import type { MemberText } from './text'

const props = defineProps<{
  visible: Field[]; baseline: string; l: MemberText; result: { changes: Changes; invalid: Set<string> }
}>()
const edits = defineModel<Record<string,string>>({ required: true })
const t = (key: string) => props.l.t(key)
function difference(f: Field) {
  const value = props.result.changes[f.key]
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
</script>

<template>
  <div class="edit-row row-labels">
    <span>{{ t('参数') }}</span><span>{{ baseline }}</span><span>{{ t('编辑值') }}</span><span>{{ t('变化') }}</span>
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

<style scoped>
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
@media (max-width: 1023px) {
  .edit-row { padding-inline: .4rem; gap: .35rem; }
}
@media (max-width: 600px) {
  .edit-row { padding: .6rem .1rem; grid-template-columns: 1.15fr .8fr 1.2fr .65fr 1.25rem; font-size: .77rem; gap: .25rem; }
  .edit-row .input { padding-inline: .38rem; font-size: .84rem; }
  .edit-row .help { grid-column: 1 / -1; }
  .dot { width: .45rem; height: .45rem; margin-right: .25rem; }
}
</style>
