<script setup lang="ts">
import { ref, watch } from 'vue'
import { starCount } from './custom'

const props = defineProps<{ src?: string; color: string; rarity: string; awake: boolean; label: string }>()
const failed = ref(false)
watch(() => props.src, () => { failed.value = false })
</script>

<template>
  <div class="portrait-art" :class="color" role="img" :aria-label="[label, rarity, color].join(' ')">
    <img v-if="src && !failed" :src="src" alt="" @error="failed=true" />
    <svg v-else class="empty-art" aria-hidden="true" viewBox="0 0 256 360">
      <circle cx="128" cy="172" r="87" fill="none" stroke="white" stroke-width="1" stroke-dasharray="3 6"/>
      <circle cx="128" cy="172" r="72" fill="white" opacity=".6"/>
      <g v-if="!failed" fill="currentColor">
        <circle cx="128" cy="149" r="25" />
        <path d="M80 208q4-31 48-31t48 31q-46 35-96 0"/>
        <path d="M182 51q2 16 15 18q-13 2-15 18q-2-16-15-18q13-2 15-18M58 98l3 9 8 3-8 3-3 9-3-9-8-3 8-3zM186 226l4 11 10 4-10 4-4 11-4-11-10-4 10-4z"/>
      </g>
      <path v-else d="M100 144l56 56m0-56-56 56" stroke="currentColor" stroke-width="8"/>
    </svg>
    <svg class="overlay" viewBox="0 0 256 360" aria-hidden="true">
      <g stroke="white" stroke-linejoin="round" stroke-width="1.8">
        <g v-for="i in starCount(rarity)" :key="i" class="star" :transform="'translate(22 '+(337-23*(i-1))+')'">
          <path d="M0-11 3-4 11-3 5 2 7 10 0 6-7 10-5 2-11-3-3-4Z" :fill="awake?'#ffbd25':'currentColor'"/>
          <path d="M0-8 2-2 7-2 0 1-5 0-7-2-2-2Z" fill="white" stroke="none" opacity=".52"/>
        </g>
        <g transform="translate(220 324)" class="emblem">
          <circle r="26" fill="currentColor" stroke-width="3"/>
          <circle r="22.5" fill="none" stroke-width="1" opacity=".65"/>
          <path v-if="color==='Smile'" fill="white" d="M0 14C-29-6-8-21 0-9 8-21 29-6 0 14Z"/>
          <path v-else-if="color==='Pure'" fill="white" d="M0-16Q3-3 14 0Q3 3 0 16Q-3 3-14 0Q-3-3 0-16Z"/>
          <path v-else-if="color==='Cool'" fill="white" d="M5-14A15 15 0 1 0 14 6A13 13 0 0 1 5-14Z"/>
          <path v-else fill="white" d="M0-15 4-5 15-4 7 3 9 14 0 8-9 14-7 3-15-4-4-5Z"/>
        </g>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.portrait-art {
  position: relative; aspect-ratio: 512 / 720; isolation: isolate; overflow: hidden; border-radius: 5%;
  color: var(--accent); background: linear-gradient(145deg, white, var(--tint) 70%, white);
  box-shadow: 0 5px 16px #27213321, 0 0 0 2px white;
}
.portrait-art > * { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
.empty-art { opacity: .52; background: radial-gradient(white 1px, transparent 1px) 0 0/13px 13px; }
.overlay { filter: drop-shadow(0 1px 1px #29174255); }
</style>
