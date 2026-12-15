<script setup lang="ts">
import { centered, maxZoom, minZoom, type Crop } from './customCrop'
import type { MemberText } from './text'

const props = defineProps<{ crop: Crop; l: MemberText }>()
const emit = defineEmits<{ adjust: [value: Crop] }>()
function scale(value: number) {
  const { x, y } = props.crop
  emit('adjust', { mode: 'crop', x, y, zoom: Math.max(minZoom, Math.min(maxZoom, value)) })
}
</script>

<template>
  <div class="crop-tools">
    <div class="line">
      <button :disabled="crop.zoom<=minZoom" :aria-label="l.tr('缩小','縮小','Zoom out')" @click="scale(crop.zoom-10)">−</button>
      <input type="range" :min="minZoom" :max="maxZoom" :value="crop.zoom" :aria-label="l.tr('原图缩放','倍率','Zoom')"
        :aria-valuetext="crop.zoom+'%'" @input="scale(+($event.target as HTMLInputElement).value)" />
      <button :disabled="crop.zoom>=maxZoom" :aria-label="l.tr('放大','拡大','Zoom in')" @click="scale(crop.zoom+10)">＋</button>
      <output>{{crop.zoom}}%</output>
    </div>
    <div class="line">
      <span>{{l.tr('拖动原图调整位置','画像をドラッグして移動','Drag to reposition')}}</span>
      <button class="reset" @click="emit('adjust',centered())">{{l.tr('重置裁切','リセット','Reset crop')}}</button>
    </div>
  </div>
</template>

<style scoped>
.crop-tools { font-size: .8rem; margin-top: .75rem; color: var(--ink-soft); }
.line + .line { margin-top: .35rem; justify-content: space-between; }
input { flex: 1; min-width: 0; accent-color: var(--brand); cursor: pointer; }
output { min-width: 3.1em; text-align: right; font-weight: 700; color: var(--ink); }
button { font-weight: 650; color: #b32260; min-height: 30px; }
button:not(.reset) { border-radius: 50%; width: 30px; font-size: 1rem; background: #fff0f6; }
button:disabled { opacity: .4; }
button:hover:not(:disabled) { color: #831644; }
</style>
