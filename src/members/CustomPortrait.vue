<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { cardLayers } from './custom'
import { pan, type Crop, type Frame } from './customCrop'

const props = defineProps<{
  src?: string; color: string; rarity: string; awake: boolean; label: string; frame?: Frame; editable?: boolean
}>()
const emit = defineEmits<{ adjust: [crop: Crop] }>()
const failed = ref(false)
const image = ref<HTMLImageElement>()
const crop = computed(() => props.frame?.mode === 'crop' ? props.frame : undefined)
const movable = computed(() => props.editable && props.src && !failed.value && !!crop.value)
const framing = computed(() => {
  if (!crop.value) return
  const { x, y, zoom } = crop.value
  const anchor = x * 100 + '% ' + y * 100 + '%'
  return { objectPosition: anchor, transformOrigin: anchor, transform: 'scale(' + zoom / 100 + ')' }
})

// The native 512 × 720 layers share one origin. Only the artwork is movable.
const layers = import.meta.glob<string>('./card-frames/*.png', { eager: true, query: '?url', import: 'default' })
const overlay = computed(() => cardLayers(props.rarity, props.color, props.awake)
  .map(n => 'url("' + layers['./card-frames/' + n + '.png'] + '")').join(','))

const drag = ref<{ id: number; x: number; y: number }>()
watch(() => props.src, () => { failed.value = false; drag.value = undefined })
function start(event: PointerEvent) {
  if (!movable.value || event.button !== 0 || !event.isPrimary) return
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
  drag.value = { id: event.pointerId, x: event.clientX, y: event.clientY }
}
function move(dx: number, dy: number) {
  const img = image.value, current = crop.value
  if (!current || !img?.naturalWidth || !img.clientWidth) return
  const next = pan(current, img.naturalWidth, img.naturalHeight, dx / img.clientWidth, dy / img.clientHeight)
  if (next.x !== current.x || next.y !== current.y) emit('adjust', next)
}
function slide(event: PointerEvent) {
  const point = drag.value
  if (!point || event.pointerId !== point.id || !movable.value) return
  move(event.clientX - point.x, event.clientY - point.y)
  point.x = event.clientX
  point.y = event.clientY
}
function nudge(event: KeyboardEvent) {
  if (!movable.value) return
  const steps: Record<string, [number, number]> = {
    ArrowUp: [0,-1], ArrowDown: [0,1], ArrowLeft: [-1,0], ArrowRight: [1,0],
  }
  const step = steps[event.key]
  if (!step) return
  event.preventDefault()
  const distance = event.shiftKey ? 10 : 1
  move(step[0] * distance, step[1] * distance)
}
</script>

<template>
  <div class="portrait-art" :class="[color,{ movable, dragging: drag }]" role="img"
    :aria-label="[label, rarity, color].join(' ')" :tabindex="movable ? 0 : undefined"
    @pointerdown="start" @pointermove="slide" @lostpointercapture="drag=undefined" @keydown="nudge">
    <img v-if="src && !failed" ref="image" :src="src" :style="framing" alt="" draggable="false" @error="failed=true" />
    <span class="overlay" :style="{ backgroundImage: overlay }" aria-hidden="true"></span>
    <svg v-if="drag" aria-hidden="true" viewBox="0 0 3 3" preserveAspectRatio="none">
      <path d="M0 1H3M0 2H3M1 0V3M2 0V3" fill="none" stroke="white" stroke-width="1" vector-effect="non-scaling-stroke" />
    </svg>
    <span v-if="failed" class="failed" aria-hidden="true">×</span>
  </div>
</template>

<style scoped>
.portrait-art {
  position: relative; aspect-ratio: 512 / 720; isolation: isolate; overflow: hidden; border-radius: 3px;
  background: white; box-shadow: 0 5px 16px #27213321, 0 0 0 1px #3121320a;
}
.portrait-art > * { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
.overlay { background-repeat: no-repeat; background-size: 100% 100%; }
.failed { display: grid; place-items: center; color: var(--ink-soft); }
.movable { cursor: grab; touch-action: none; user-select: none; }
.dragging { cursor: grabbing; }
.dragging svg { opacity: .75; filter: drop-shadow(0 0 1px #0008); }
.movable:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
</style>
