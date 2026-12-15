<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import type { MemberText } from './text'
import { imagePrefix } from './custom'
import { cardHeight, cardWidth, centered, type Frame } from './customCrop'

const props = defineProps<{ l: MemberText; label: string; src?: string; hint: string; frame?: Frame }>()
const emit = defineEmits<{ change: [data?: string, frame?: Frame]; busy: [value: boolean]; select: [frame?: Frame] }>()
const dragging = ref(false)
const error = ref('')
const input = ref<HTMLInputElement>()
const size = ref('')
const fixedSize = cardWidth + ' × ' + cardHeight
const pending = shallowRef<File>()
const choice = ref<Frame['mode']>('fixed')
const mode = computed(() => props.frame?.mode ?? (props.src ? 'crop' : choice.value))
const replacing = ref(false)
watch(() => props.src, () => {
  size.value = error.value = ''
  pending.value = undefined
  replacing.value = false
})

function choose(next: Frame['mode']) {
  error.value = ''
  if (next === 'crop' && pending.value) {
    void upload(pending.value, next)
    return
  }
  if (props.src && next === 'fixed' && size.value !== fixedSize) {
    replacing.value = true
    error.value = props.l.tr('请选择 512 × 720 的原图替换。','512 × 720 の画像で置き換えてください。','Replace with a 512 × 720 image.')
    input.value?.click()
    return
  }
  choice.value = next
  if (!props.src) return
  if (mode.value === next) emit('select')
  else emit('select', next === 'crop' ? centered() : { mode: 'fixed' })
}

async function upload(file?: File, next = mode.value) {
  dragging.value = false
  replacing.value = false
  if (!file) return
  pending.value = undefined
  error.value = ''
  if (input.value) input.value.value = ''
  if (file.size > 20 * 1024 ** 2) {
    error.value = props.l.tr('单张图片不能超过 20 MiB','画像は20 MiBまで','20 MiB per image')
    return
  }
  emit('busy', true)
  try {
    const bytes = new Uint8Array(await file.slice(0, 29).arrayBuffer())
    if (bytes.length < 29 || ![137,80,78,71,13,10,26,10].every((n,i) => bytes[i] === n)) throw Error()
    const header = new DataView(bytes.buffer)
    const w = header.getUint32(16), h = header.getUint32(20)
    if (!w || !h || Math.max(w, h) > 8192) throw Error()
    const channels = [1,0,3,1,2,0,4][bytes[25]]
    if ((1 + Math.ceil(w * channels * bytes[24] / 8)) * h > 64 * 1024 ** 2) {
      error.value = props.l.tr('PNG 解压后超过 64 MiB，请缩小原图。','展開後64 MiBを超えます。','Decoded PNG exceeds 64 MiB.')
      return
    }
    if (next === 'fixed' && (w !== cardWidth || h !== cardHeight)) {
      pending.value = file
      error.value = w + ' × ' + h + ' · ' + props.l.tr('固定尺寸需要 512 × 720。','固定サイズは 512 × 720 です。','Fixed size requires 512 × 720.')
      return
    }
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onerror = reject
      reader.onload = () => resolve(imagePrefix + String(reader.result).split(',')[1])
      reader.readAsDataURL(file)
    })
    const image = new Image()
    image.src = data
    await image.decode()
    choice.value = next
    emit('change', data, next === 'crop' ? centered() : { mode: 'fixed' })
  } catch {
    error.value = props.l.tr('请选用有效的 PNG，每边不超过 8192 像素。','有効なPNG画像を選択してください。','Choose a valid PNG up to 8192 px per side.')
  } finally { emit('busy', false) }
}
function measure(event: Event) {
  const img = event.target as HTMLImageElement
  size.value = img.naturalWidth + ' × ' + img.naturalHeight
}
</script>

<template>
  <div class="art-upload">
    <div class="modes" role="group" :aria-label="label">
      <button :aria-pressed="mode==='fixed'" @click="choose('fixed')">{{l.tr('固定尺寸','固定サイズ','Fixed size')}}</button>
      <button :aria-pressed="mode==='crop'" @click="choose('crop')">{{l.tr('自由裁切','自由切り抜き','Free crop')}}</button>
    </div>
    <input ref="input" hidden type="file" accept="image/png,.png" :aria-label="label"
      @cancel="replacing=false;error=''" @change="upload(($event.target as HTMLInputElement).files?.[0],replacing?'fixed':mode)" />
    <button class="drop" :class="{dragging}" @dragover.prevent="dragging=true" @dragleave="dragging=false"
      @drop.prevent="upload($event.dataTransfer?.files[0])" @click="input?.click()">
      <img v-if="src" :src="src" alt="" @load="measure" />
      <svg v-else width="38" height="45" viewBox="0 0 38 45" aria-hidden="true">
        <g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="2" y="3" width="34" height="39" rx="6"/>
          <circle cx="12" cy="14" r="3.2"/>
          <path d="M3 34l9-10 5 5 8-11 10 11"/>
        </g>
      </svg>
      <span><b>{{ label }}</b><small>{{ src ? size : mode==='fixed' ? fixedSize : l.tr('任意尺寸','任意のサイズ','Any size') }}</small>
        <strong>{{ src ? l.tr('更换图片','変更','Replace') : l.tr('选择图片','画像を選ぶ','Choose image') }}</strong>
      </span>
    </button>
    <p v-if="!src" class="help">{{hint}}</p>
    <div v-else class="art-actions">
      <button v-if="mode==='crop'" @click="emit('select')">{{l.tr('调整裁切','切り抜きを調整','Adjust crop')}}</button>
      <button class="remove-art" @click="emit('change')">{{ l.tr('移除图片','画像を外す','Remove image') }}</button>
    </div>
    <p v-if="error" class="help is-danger" role="alert">{{ error }}</p>
    <button v-if="pending" class="retry" @click="choose('crop')">{{l.tr('用这张图自由裁切','この画像を切り抜く','Crop this image')}}</button>
  </div>
</template>

<style scoped>
.modes { display: flex; gap: .25rem; padding: .2rem; margin-bottom: .6rem; border-radius: 9px; background: #f4f1f4; }
.modes button { flex: 1; font-size: .82rem; font-weight: 600; color: var(--ink-soft); border-radius: 7px; padding: .4rem .1rem; }
.modes [aria-pressed=true] { background: white; color: #b32260; box-shadow: 0 1px 4px #45203818; }
.art-actions { display: flex; justify-content: space-between; margin-top: .35rem; }
.art-actions button, .retry { color: #b32260; font-size: .8rem; font-weight: 600; }
.art-actions .remove-art { margin-left: auto; color: var(--ink-soft); font-weight: 400; }
.help { color: var(--ink-soft); }
.drop { width: 100%; min-height: 122px; border-radius: 12px; border: 1.5px dashed #d6bdca; color: var(--ink);
  background: #fffbfd; display: flex; gap: 1rem; align-items: center; justify-content: center; padding: .85rem; text-align: left; }
.drop:hover, .dragging { border-color: var(--brand); background: #fff4f8; }
.drop > * { pointer-events: none; }
.drop svg { color: #df82aa; flex: none; }
.drop img { height: 90px; width: 64px; object-fit: contain; border-radius: 5px; }
.drop b, .drop small, .drop strong { display: block; }
.drop small { color: var(--ink-soft); margin-block: .2rem .4rem; }
.drop strong { color: #bf2665; font-size: .82rem; }
.art-actions button:hover, .retry:hover { text-decoration: underline; }
</style>
