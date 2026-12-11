<script setup lang="ts">
import { MARATHON_LP_COSTS, type RewardTemplate } from '../api/songs'
import GoalRewardsEditor from './GoalRewardsEditor.vue'
import { isStandardLp, type EditEntry } from './songEditorTypes'

defineProps<{ entry: EditEntry; templates: RewardTemplate[]; trackIsOfficial: boolean; listId: string }>()
const emit = defineEmits<{ (e: 'remove'): void }>()

type FlagKey = 'default_unlocked_flag' | 'exclude_clear_count_flag' | 'exclude_effort_point_flag' | 'exclude_live_bonus_flag'
function onFlag(e: EditEntry, key: FlagKey, ev: Event) {
  e[key] = (ev.target as HTMLInputElement).checked ? 1 : 0
}
</script>

<template>
  <div class="entry-card">
    <div class="is-flex is-align-items-center is-flex-wrap-wrap" style="gap: 0.5rem">
      <strong>{{ entry.mode === 'normal' ? 'Hits（normal）' : 'B-Side（special）' }}</strong>
      <span v-if="entry.live_difficulty_id && !entry._new" class="tag is-light">ID {{ entry.live_difficulty_id }}</span>
      <span v-else-if="entry._new" class="tag is-primary is-light">新</span>
      <label class="checkbox is-size-7"><input v-model="entry.enabled" type="checkbox" /> 启用</label>
      <button type="button" class="button is-small is-danger is-light ml-auto" @click="emit('remove')">移除</button>
    </div>

    <div v-if="trackIsOfficial && entry._new" class="mt-2">
      <label class="field-label-sm">live_difficulty_id <span class="has-text-danger">*</span>（官方曲目必须手动指定）</label>
      <input v-model.number="entry.live_difficulty_id" class="input is-small" :class="{ 'is-danger': !entry.live_difficulty_id }" type="number" min="1" style="max-width: 10rem" />
    </div>

    <div class="mt-2">
      <label class="field-label-sm">LP 消耗 capital_value</label>
      <div class="is-flex is-flex-wrap-wrap is-align-items-center" style="gap: 0.3rem">
        <button v-for="v in MARATHON_LP_COSTS" :key="v" type="button" class="button is-small" :class="entry.capital_value === v ? 'is-primary' : 'is-light'" @click="entry.capital_value = v">{{ v }}</button>
        <input v-model.number="entry.capital_value" class="input is-small" style="width: 5rem" type="number" min="0" />
      </div>
      <p v-if="!isStandardLp(entry)" class="help" style="color: #b7791f">⚠ Marathon 仅支持 LP 5 / 10 / 15 / 25（capital_type=1）</p>
    </div>

    <template v-if="entry.mode === 'normal'">
      <label class="checkbox is-size-7 mt-2"><input type="checkbox" :checked="entry.default_unlocked_flag === 1" @change="onFlag(entry, 'default_unlocked_flag', $event)" /> 默认解锁 (default_unlocked_flag)</label>
      <div class="columns is-mobile is-variable is-1 mt-1">
        <div v-for="r in (['c', 'b', 'a', 's'] as const)" :key="r" class="column is-3">
          <label class="field-label-sm">{{ r.toUpperCase() }} 完成数</label>
          <input v-model.number="entry[`${r}_rank_complete`]" class="input is-small" type="number" min="0" />
        </div>
      </div>
    </template>
    <div v-else class="mt-2 is-flex is-flex-direction-column" style="gap: 0.2rem">
      <label class="checkbox is-size-7"><input type="checkbox" :checked="entry.exclude_clear_count_flag === 1" @change="onFlag(entry, 'exclude_clear_count_flag', $event)" /> 不计入通关次数 (exclude_clear_count_flag)</label>
      <label class="checkbox is-size-7"><input type="checkbox" :checked="entry.exclude_effort_point_flag === 1" @change="onFlag(entry, 'exclude_effort_point_flag', $event)" /> 不获得努力值 (exclude_effort_point_flag)</label>
      <label class="checkbox is-size-7"><input type="checkbox" :checked="entry.exclude_live_bonus_flag === 1" @change="onFlag(entry, 'exclude_live_bonus_flag', $event)" /> 不计 Live 加成 (exclude_live_bonus_flag)</label>
    </div>

    <div class="mt-2"><GoalRewardsEditor v-model="entry.goal_rewards" :templates="templates" :list-id="listId" /></div>
  </div>
</template>

<style scoped>
.entry-card { border: 1px solid var(--border); border-radius: 12px; padding: 0.85rem 1rem; background: #fffdfb; margin-bottom: 0.75rem; }
</style>
