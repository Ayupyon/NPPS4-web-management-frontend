import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import { ApiError } from '../api/client'
import { artwork, deleteCustom, loadCustom, loadCustomMember, saveCustom, type CustomSnapshot } from '../api/customMembers'
import { staleRevision } from '../api/overlays'
import type { Catalog } from './catalog'
import { defaults, growthBase, imagePrefix, keepAwakenedArt, newMember, payload, type CustomMember, type Slot } from './custom'
import { renderCrop } from './customCrop'
import { customDraft, type CustomDraft } from './customDrafts'
import { restoreGrowth } from './growth'
import { ensureGrowthBase, loadDetail, loadTemplate } from './loaders'
import type { MemberIndex } from './search'
import { createLibrary } from './skillTemplates'
import type { Changes } from './editor'
import type { MemberText } from './text'

export function useCustomSession(props: { identity?: number; index: MemberIndex; l: MemberText }, data: Catalog) {
  const { identity } = props
  const router = useRouter()
  const tr: MemberText['tr'] = (...args) => props.l.tr(...args)
  const form = ref(newMember(data))
  const edits = ref<Record<string, string>>({})
  const repository = shallowRef<CustomSnapshot>()
  const allRepository = shallowRef<CustomSnapshot>()
  const saved = computed(() => identity ? repository.value?.document.members[identity] : undefined)
  const version = ref<number | null>(null)
  const original = ref<string>()
  const library = createLibrary(data)
  const ready = ref(false)
  const busy = ref(false)
  const dirty = ref(false)
  const draft = ref(false)
  const message = ref('')
  const error = ref('')
  const offline = location.protocol === 'file:'
  const remoteError = ref('')
  const conflict = ref(false)
  const changed = ref(false)

  watch([form, edits], () => {
    dirty.value = changed.value = true
    message.value = error.value = ''
  }, { deep: true, flush: 'sync' })

  function source(slot: Slot) {
    const value = form.value.art[slot]
    if (value?.startsWith(imagePrefix)) return value
    if (value && identity) return artwork(identity, slot)
  }

  async function ensureMemberDeps(member: CustomMember) {
    const kind = member.kind ?? 1
    await ensureGrowthBase(props.index, kind, member.rarity, member.color)
    if (member.baseId && !props.index.byId.has(member.baseId)) {
      await loadDetail(props.index, member.baseId).catch(() => {})
    }
    if (member.sid && !data.skillLevels[member.sid]?.length) {
      await loadTemplate(props.index, member.sid)
    }
    library.refresh()
  }

  function assign(member: CustomMember, revision: number | null, local?: CustomDraft) {
    // Schema 1 records written before the type selector were regular cards.
    const kind = member.kind ?? 1
    const base = growthBase(data, member.rarity, member.color, kind)
    const template = library.skills.get(member.sid)
    if (member.baseId !== base.id || (member.sid && (!template || !library.allowed(base,template)))
      || (member.lead && !data.centers.ja.description[member.lead]) || !member.art) throw Error('Invalid draft')
    restoreGrowth(member.growth, defaults(data, base))
    const restored = structuredClone({ ...member, kind })
    restored.frames ??= {}
    // Older drafts could contain only the secondary upload and could never be submitted.
    if (local && !restored.art.main && restored.art.awakened?.startsWith(imagePrefix)) {
      keepAwakenedArt(restored, restored.art.awakened)
      restored.awakenedOnly = true
    }
    form.value = restored
    edits.value = Object.fromEntries(Object.entries(member.changes).map(([k, v]) => [k, String(v)]))
    draft.value = changed.value = !!local
    original.value = local ? local.original : JSON.stringify(saved.value)
    dirty.value = false
    version.value = revision
    ready.value = true
  }

  async function loadAllCustom() {
    if (offline) return
    allRepository.value = await loadCustom()
  }

  async function refresh(initial = false) {
    busy.value = true
    error.value = ''
    remoteError.value = ''
    try {
      if (!offline) {
        try {
          if (identity) {
            repository.value = await loadCustomMember(identity)
            if (!saved.value) throw Error(props.l.t('此编号没有对应卡片'))
          } else {
            const loaded = await loadCustom()
            repository.value = allRepository.value = loaded
          }
        } catch (e) {
          repository.value = undefined
          remoteError.value = (e as Error).message
        }
      }
      const head = repository.value?.revision ?? null
      if (initial || !ready.value) {
        try {
          const local = await customDraft(identity)
          if (local) {
            await ensureMemberDeps(local.member)
            assign(local.member, typeof local.revision === 'number' ? local.revision : null, local)
          }
        } catch {
          error.value = tr('无法读取本机草稿','下書きを読めません','Cannot read local draft')
        }
        if (!ready.value && (saved.value || !identity)) {
          const warning = error.value
          const target = saved.value ?? newMember(data)
          await ensureMemberDeps(target)
          assign(target, head)
          error.value = warning
        }
      }
      // Keep the revision captured with the draft until the user explicitly reviews a newer one.
      conflict.value = head !== null && head !== version.value
      if (conflict.value && !changed.value && saved.value) {
        await ensureMemberDeps(saved.value)
        assign(saved.value, head)
        conflict.value = false
      }
    } finally { busy.value = false }
  }

  function keepLocal() {
    if (!repository.value || !conflict.value) return
    if (!window.confirm(tr('保留当前表单和新上传的图片，未替换的图片采用已保存版本。再次保存将覆盖这名社员的配置，是否继续？',
      '入力済みの設定とアップロードを維持し、未変更の画像は最新に更新しますか？',
      'Keep your form and uploads and take the newest unchanged images? The next commit replaces this member.'))) return
    for (const slot of ['main','awakened'] as const) {
      const image = form.value.art[slot]
      if (image && !image.startsWith(imagePrefix) && saved.value) {
        const latest = saved.value.art[slot]
        if (latest !== image) {
          const frame = saved.value.frames?.[slot]
          if (frame) form.value.frames[slot] = { ...frame }
          else delete form.value.frames[slot]
        }
        if (latest) form.value.art[slot] = latest
        else delete form.value.art[slot]
      }
    }
    version.value = repository.value.revision
    original.value = JSON.stringify(saved.value)
    dirty.value = true
    conflict.value = false
  }

  async function saveDraft(changes: Changes) {
    busy.value = true
    error.value = ''
    try {
      const member: CustomMember = JSON.parse(JSON.stringify({ ...form.value, changes }))
      await customDraft(identity, { member, revision: version.value, original: original.value })
      draft.value = true
      dirty.value = false
      message.value = props.l.t('已保存至本机')
    } catch {
      error.value = tr('草稿保存失败，请检查浏览器存储空间。','下書きを保存できません。','Could not save. Check browser storage.')
    } finally { busy.value = false }
  }

  async function reset() {
    if (!window.confirm(tr('舍弃当前编辑及本机草稿，恢复到上次提交的版本？新建社员将重置为空白。',
      '編集と下書きを破棄して保存済みの内容に戻しますか？','Discard edits and local draft and restore the last saved version?'))) return
    busy.value = true
    try {
      await customDraft(identity, null)
      assign(saved.value ?? newMember(data), repository.value?.revision ?? null)
      conflict.value = false
    } catch { error.value = tr('重置失败','リセット失敗','Reset failed') }
    finally { busy.value = false }
  }

  async function publish(changes: Changes) {
    if (busy.value || !repository.value || version.value === null || conflict.value) return
    busy.value = true
    error.value = ''
    try {
      const document = payload(form.value, changes)
      for (const slot of ['main', 'awakened'] as const) {
        const frame = document.frames[slot]
        if (frame?.mode !== 'crop') continue
        const previous = saved.value?.frames?.[slot]
        if (previous?.mode === 'crop' && saved.value?.art[slot] === document.art[slot]
          && previous.zoom === frame.zoom && previous.x === frame.x && previous.y === frame.y) {
          frame.rendered = previous.rendered
        } else {
          try { frame.rendered = await renderCrop(source(slot)!, frame) }
          catch { throw Error(tr('无法读取原画，请重新载入或更换图片。','画像を再読み込みしてください。','Reload or replace the original artwork.')) }
        }
      }
      const snapshot = await saveCustom(version.value, identity, document)
      repository.value = allRepository.value = snapshot
      await ensureMemberDeps(snapshot.document.members[snapshot.id])
      assign(snapshot.document.members[snapshot.id], snapshot.revision)
      message.value = '已保存为待应用变更 · 版本 ' + snapshot.revision
      try { await customDraft(identity, null) }
      catch { error.value = tr('已提交，但本机草稿清理失败。','保存済み。下書き削除失敗。','Committed. Could not clear local draft.') }
      if (!identity) {
        busy.value = false
        await router.replace('/members/custom/' + snapshot.id + '/edit')
      }
    } catch (e) {
      const current = staleRevision(e)
      if (current !== null) {
        conflict.value = true
        error.value = `版本冲突：编辑基准 ${version.value}，当前版本 ${current}。请刷新并核对。`
      }
      else error.value = (e as Error).message
    } finally { busy.value = false }
  }

  async function remove() {
    if (!identity || version.value === null || busy.value || conflict.value) return
    if (!window.confirm(`确定删除自定义社员 #${identity}？保存后需应用变更。`)) return
    busy.value = true; error.value = ''
    try {
      await deleteCustom(identity, version.value)
      try { await customDraft(identity, null) }
      catch { window.alert('删除已保存为待应用变更，但无法清理本机草稿。') }
      dirty.value = false
      busy.value = false
      await router.push('/members')
    } catch (e) {
      const current = staleRevision(e)
      if (current !== null) { conflict.value = true; error.value = `版本冲突：编辑基准 ${version.value}，当前版本 ${current}。请刷新并核对。` }
      else if (e instanceof ApiError && e.status === 409 && e.body && typeof e.body === 'object') {
        const body = e.body as { owner_count?: number; unit_count?: number; event_references?: unknown }
        error.value = `无法删除：${body.owner_count ?? 0} 名玩家持有 ${body.unit_count ?? 0} 张；活动引用：${JSON.stringify(body.event_references ?? [])}`
      } else error.value = e instanceof Error ? e.message : '删除失败'
    } finally { busy.value = false }
  }

  const leave = () => !busy.value && (!dirty.value || window.confirm(tr('有未保存的更改，确定离开？',
    '保存せずに移動しますか？','Leave with unsaved changes?')))
  function unload(event: BeforeUnloadEvent) {
    if (dirty.value) { event.preventDefault(); event.returnValue = '' }
  }
  onBeforeRouteLeave(leave)
  onBeforeRouteUpdate(leave)
  onMounted(() => { window.addEventListener('beforeunload', unload); void refresh(true) })
  onBeforeUnmount(() => window.removeEventListener('beforeunload', unload))

  return { form, edits, repository, allRepository, saved, ready, busy, dirty, changed, draft, message, error,
    offline, remoteError, conflict, source, refresh, loadAllCustom, saveDraft, reset, publish, library, keepLocal, remove }
}
