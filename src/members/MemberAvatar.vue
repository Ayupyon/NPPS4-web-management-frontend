<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { cardPreview, type Previews } from '../api/catalog'
import type { Card } from './catalog'

const props = defineProps<{ card: Pick<Card, 'id' | 'color' | 'kind'> & { previews?: Previews }; name: string }>()
// Official avatars try the normal image first, then the awakened one, then fall back to the initial.
const roles = computed(() => props.card.id >= 1000001 ? ['main_rendered', 'main'] : ['avatar_normal', 'avatar_rank_max'])
const candidates = computed(() => [
  ...new Set(roles.value.map(role => cardPreview(props.card, role, 'thumb')).filter((url): url is string => !!url)),
])
const attempt = ref(0)
const src = computed(() => candidates.value[attempt.value])
watch(() => [props.card.id, candidates.value.join('\0')], () => { attempt.value = 0 })
function broken() { attempt.value++ }
</script>

<template>
  <span class="portrait" :class="card.color" aria-hidden="true">
    <span class="crop">
      <img v-if="src" :key="src" :class="{ arena: card.kind === 7, custom: card.id >= 1000001 }" loading="lazy"
        :src="src" alt="" @error="broken" />
      <span v-else>{{ name[0] }}</span>
    </span>
    <span class="symbol">{{ ({ Smile: '♥', Pure: '✦', Cool: '☾', All: '★' } as Record<string, string>)[card.color] }}</span>
  </span>
</template>

<style scoped>
.portrait { position: relative; display: inline-flex; flex: none; width: var(--size, 84px); aspect-ratio: 1; border-radius: 50%; background: var(--tint); color: var(--accent); box-shadow: 0 0 0 2px white, 0 0 0 4px color-mix(in srgb, var(--accent) 65%, white); }
.crop { position: absolute; inset: 0; border-radius: 50%; overflow: hidden; display: grid; place-items: center; font-weight: 700; font-size: calc(var(--size, 84px) * .38); }
.crop img { max-width: none; position: absolute; width: 114.286%; height: auto; }
.crop img.arena { width: 142.857%; }
.crop img.custom { width: 100%; height: 100%; object-fit: cover; object-position: 50% 18%; }
.symbol { position: absolute; bottom: -4px; right: -4px; background: var(--accent); color: white; border: 2px solid white; display: grid; place-items: center; width: 1.6rem; height: 1.6rem; border-radius: 50%; font-size: .95rem; }
</style>
