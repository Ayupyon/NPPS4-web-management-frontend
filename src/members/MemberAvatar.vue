<script setup lang="ts">
import { ref, watch } from 'vue'
import { artHost, type Card } from './catalog'

const props = defineProps<{ card: Card; name: string }>()
const failed = ref(false)
watch(() => props.card.icon, () => { failed.value = false })
</script>

<template>
  <span class="portrait" :class="card.color" aria-hidden="true">
    <span class="crop">
      <img v-if="!failed" :key="card.icon" :class="{ arena: card.kind === 7 }" loading="lazy"
        :src="artHost + 'asset/' + card.icon" referrerpolicy="no-referrer" alt="" @error="failed = true" />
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
.symbol { position: absolute; bottom: -4px; right: -4px; background: var(--accent); color: white; border: 2px solid white; display: grid; place-items: center; width: 1.6rem; height: 1.6rem; border-radius: 50%; font-size: .95rem; }
</style>
