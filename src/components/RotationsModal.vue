<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { describeError, getRotations, updateRotations, type RotationRow } from '../api/songs'

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'saved', payload: { commitSha: string }): void
}>()

interface Row extends RotationRow {
  _k: number
}

let seq = 0
const rows = ref<Row[]>([])
const original = ref('')
const baseSha = ref<string | null>(null)
const loading = ref(true)
const loadError = ref('')
const saving = ref(false)
const saveError = ref('')
const saveLines = ref<string[]>([])
const warnings = ref<string[]>([])
const stale = ref(false)
const commitMessage = ref('')
const search = ref('')
const groupFilter = ref<number | 'all'>('all')

function strip(list: Row[]): RotationRow[] {
  return list.map((r) => ({
    rotation_group_id: Number(r.rotation_group_id),
    live_difficulty_id: Number(r.live_difficulty_id),
    base_date: r.base_date,
  }))
}
const dirty = computed(() => JSON.stringify(strip(rows.value)) !== original.value)
const groups = computed(() => [...new Set(rows.value.map((r) => Number(r.rotation_group_id)))].filter((n) => !Number.isNaN(n)).sort((a, b) => a - b))
const visible = computed(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((r) => {
    if (groupFilter.value !== 'all' && Number(r.rotation_group_id) !== groupFilter.value) return false
    if (!q) return true
    return String(r.live_difficulty_id).includes(q) || String(r.rotation_group_id) === q || r.base_date.toLowerCase().includes(q)
  })
})
const problems = computed(() => {
  const out: string[] = []
  const seen = new Set<string>()
  for (const r of rows.value) {
    const g = Number(r.rotation_group_id)
    const d = Number(r.live_difficulty_id)
    if (!Number.isInteger(g) || g < 1) out.push(`轮换组 ID 无效：${r.rotation_group_id}`)
    if (!Number.isInteger(d) || d < 1) out.push(`难度 ID 无效：${r.live_difficulty_id}`)
    if (!r.base_date.trim()) out.push(`难度 ${r.live_difficulty_id}：基准日期为空`)
    const key = `${g}|${r.base_date}`
    if (seen.has(key)) out.push(`重复行：组 ${g} / ${r.base_date}（同一轮换组的基准日期必须唯一）`)
    seen.add(key)
  }
  return out
})

async function load() {
  loading.value = true
  loadError.value = ''
  stale.value = false
  try {
    const r = await getRotations()
    rows.value = r.rotations.map((x) => ({ ...x, _k: ++seq }))
    original.value = JSON.stringify(strip(rows.value))
    baseSha.value = r.base_commit_sha
  } catch (e) {
    loadError.value = describeError(e, '加载轮换配置失败').message
  } finally {
    loading.value = false
  }
}

function addRow() {
  const last = rows.value[rows.value.length - 1]
  const g = groupFilter.value === 'all' ? (last ? Number(last.rotation_group_id) : 1) : groupFilter.value
  rows.value.push({ _k: ++seq, rotation_group_id: g, live_difficulty_id: 0, base_date: last?.base_date ?? '2020-01-01 00:00:00' })
}
function removeRow(k: number) {
  rows.value = rows.value.filter((r) => r._k !== k)
}

async function save() {
  if (saving.value || !dirty.value || problems.value.length) return
  saving.value = true
  saveError.value = ''
  saveLines.value = []
  warnings.value = []
  try {
    const r = await updateRotations({
      base_commit_sha: baseSha.value,
      commit_message: commitMessage.value.trim() || 'chore(songs): update B-Side rotations',
      rotations: strip(rows.value),
    })
    warnings.value = r.warnings
    baseSha.value = r.commit_sha
    original.value = JSON.stringify(strip(rows.value))
    emit('saved', { commitSha: r.commit_sha })
    if (!r.warnings.length) emit('close')
  } catch (e) {
    const d = describeError(e, '保存失败')
    saveError.value = d.message
    saveLines.value = d.lines
    if (d.status === 409) stale.value = true
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="modal is-active">
    <div class="modal-background" @click="emit('close')"></div>
    <div class="modal-card" style="width: min(860px, 96vw)">
      <header class="modal-card-head">
        <p class="modal-card-title is-size-5">B-Side 轮换管理</p>
        <button class="delete" aria-label="close" @click="emit('close')"></button>
      </header>
      <section class="modal-card-body">
        <p v-if="loading" class="has-text-grey">加载中…</p>
        <div v-else-if="loadError" class="notification is-danger is-light py-2">
          {{ loadError }} <button class="button is-small ml-2" @click="load">重试</button>
        </div>
        <template v-else>
          <div class="is-flex is-flex-wrap-wrap is-align-items-center mb-3" style="gap: 0.5rem">
            <input v-model="search" class="input is-small" style="max-width: 220px" placeholder="搜索 难度ID / 日期 / 组ID" />
            <div class="select is-small">
              <select v-model="groupFilter">
                <option value="all">全部轮换组</option>
                <option v-for="g in groups" :key="g" :value="g">组 {{ g }}</option>
              </select>
            </div>
            <span class="is-size-7 has-text-grey">共 {{ rows.length }} 行，显示 {{ visible.length }}</span>
            <button class="button is-small is-primary is-light ml-auto" @click="addRow">＋ 添加一行</button>
          </div>

          <div class="rot-table-wrap">
            <table class="table is-narrow is-fullwidth is-hoverable is-size-7">
              <thead>
                <tr><th style="width: 18%">轮换组 ID</th><th style="width: 28%">live_difficulty_id</th><th>基准日期 base_date</th><th style="width: 3rem"></th></tr>
              </thead>
              <tbody>
                <tr v-for="r in visible" :key="r._k">
                  <td><input v-model.number="r.rotation_group_id" type="number" min="1" class="input is-small" /></td>
                  <td><input v-model.number="r.live_difficulty_id" type="number" min="1" class="input is-small" /></td>
                  <td><input v-model="r.base_date" class="input is-small" placeholder="2020-01-01 00:00:00" /></td>
                  <td><button class="button is-small is-danger is-light" title="删除此行" @click="removeRow(r._k)">✕</button></td>
                </tr>
                <tr v-if="!visible.length"><td colspan="4" class="has-text-centered has-text-grey">没有符合条件的行</td></tr>
              </tbody>
            </table>
          </div>

          <ul v-if="problems.length" class="help is-danger mt-2">
            <li v-for="(p, i) in problems.slice(0, 5)" :key="i">• {{ p }}</li>
            <li v-if="problems.length > 5">… 另有 {{ problems.length - 5 }} 个问题</li>
          </ul>

          <div class="field mt-3">
            <input v-model="commitMessage" class="input is-small" placeholder="提交说明（可选）：chore(songs): update B-Side rotations" />
          </div>

          <div v-if="saveError" class="notification is-danger is-light py-2 mt-2">
            {{ saveError }}
            <ul v-if="saveLines.length" class="is-size-7 mt-1"><li v-for="(l, i) in saveLines" :key="i">• {{ l }}</li></ul>
            <button v-if="stale" class="button is-small is-danger ml-2" @click="load">重新载入最新配置（将丢弃未保存修改）</button>
          </div>
          <div v-if="warnings.length" class="notification is-warning is-light py-2 mt-2">
            已保存，但有警告：
            <ul class="is-size-7"><li v-for="(w, i) in warnings" :key="i">• {{ w }}</li></ul>
          </div>
        </template>
      </section>
      <footer class="modal-card-foot" style="justify-content: space-between">
        <span class="is-size-7 has-text-grey">{{ dirty ? '有未保存的修改' : '无修改' }}</span>
        <div>
          <button class="button is-light mr-2" @click="emit('close')">关闭</button>
          <button class="button is-primary" :class="{ 'is-loading': saving }" :disabled="!dirty || saving || problems.length > 0 || loading" @click="save">保存轮换</button>
        </div>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.rot-table-wrap { max-height: 46vh; overflow: auto; border: 1px solid var(--border); border-radius: 10px; }
.rot-table-wrap thead th { position: sticky; top: 0; background: #fff; z-index: 1; }
.rot-table-wrap td { vertical-align: middle; }
</style>
