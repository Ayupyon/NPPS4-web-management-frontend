<script setup lang="ts">
import { ref } from 'vue'
import type { MemberText } from './text'
import { imagePrefix } from './custom'

const props = defineProps<{ l: MemberText; label: string; src?: string; hint: string }>()
const emit = defineEmits<{ change: [data?: string]; busy: [value: boolean] }>()
const dragging = ref(false)
const error = ref('')
const input = ref<HTMLInputElement>()
const size = ref('')

async function upload(file?: File) {
  dragging.value = false
  if (!file) return
  error.value = ''
  if (input.value) input.value.value = ''
  if (file.size > 20 * 1024 ** 2) {
    error.value = props.l.tr('单张图片不能超过 20 MiB','画像は20 MiBまで','20 MiB per image')
    return
  }
  emit('busy', true)
  try {
    const bytes = new Uint8Array(await file.slice(0, 24).arrayBuffer())
    if (bytes.length < 24 || ![137,80,78,71,13,10,26,10].every((n,i) => bytes[i] === n)) throw Error()
    const header = new DataView(bytes.buffer)
    if (Math.max(header.getUint32(16), header.getUint32(20)) > 8192) throw Error()
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onerror = reject
      reader.onload = () => resolve(imagePrefix + String(reader.result).split(',')[1])
      reader.readAsDataURL(file)
    })
    const image = new Image()
    image.src = data
    await image.decode()
    emit('change', data)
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
  <div>
    <input ref="input" hidden type="file" accept="image/png,.png" :aria-label="label"
      @change="upload(($event.target as HTMLInputElement).files?.[0])" />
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
      <span><b>{{ label }}</b><small>{{ src ? size : hint }}</small>
        <strong>{{ src ? l.tr('更换图片','変更','Replace') : l.tr('选择图片','画像を選ぶ','Choose image') }}</strong>
      </span>
    </button>
    <button v-if="src" class="remove-art" @click="emit('change')">{{ l.tr('移除图片','画像を外す','Remove image') }}</button>
    <p v-if="error" class="help is-danger" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.drop { width: 100%; min-height: 122px; border-radius: 12px; border: 1.5px dashed #d6bdca; color: var(--ink);
  background: #fffbfd; display: flex; gap: 1rem; align-items: center; justify-content: center; padding: .85rem; text-align: left; }
.drop:hover, .dragging { border-color: var(--brand); background: #fff4f8; }
.drop > * { pointer-events: none; }
.drop svg { color: #df82aa; flex: none; }
.drop img { height: 90px; width: 64px; object-fit: contain; border-radius: 5px; }
.drop b, .drop small, .drop strong { display: block; }
.drop small { color: var(--ink-soft); margin-block: .2rem .4rem; }
.drop strong { color: #bf2665; font-size: .82rem; }
.remove-art { color: var(--ink-soft); font-size: .78rem; margin-top: .25rem; }
.remove-art:hover { color: #bf2665; }
</style>
