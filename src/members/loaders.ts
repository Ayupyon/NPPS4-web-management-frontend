import { listUnits, unitDetail, type UnitDetail, type UnitPage, type UnitQuery } from '../api/catalog'
import { kindOrder } from './catalog'
import { fillTables, remember, type MemberIndex } from './search'
import taxonomy from './taxonomy.json'

const everyKind = { kind: kindOrder }
const inflight = new WeakMap<MemberIndex, Map<number, Promise<UnitDetail>>>()
const bases = taxonomy.bases as Record<string, number>

/** Fetch every page of a query, 96 cards at a time. Use it only for narrow queries such as one skill ID. */
export async function listAll(query: UnitQuery, signal?: AbortSignal, limit = 20) {
  const items: UnitPage['items'] = []
  let page: UnitPage
  let number = 1
  do {
    page = await listUnits({ ...query, page: number++, page_size: 96 }, signal)
    items.push(...page.items)
  } while (items.length < page.total && page.items.length && number <= limit)
  return { ...page, items }
}

/** Resolve cards by internal ID without relying on the active filters. */
export async function ensureCards(index: MemberIndex, ids: number[], signal?: AbortSignal) {
  const missing = [...new Set(ids)].filter(id => id > 0 && !index.byId.has(id))
  await Promise.all(missing.map(async id => {
    const page = await listUnits({ q: 'ID:' + id, filters: everyKind, page_size: 24 }, signal)
    remember(index, page.items)
  }))
}

/** Load actual baseline growth/skill tables from unedited peers when a deployed edit replaced them. */
export async function ensureBaselineTables(index: MemberIndex, detail: UnitDetail, signal?: AbortSignal) {
  const baseline = detail.original?.card
  if (!baseline) return

  const tasks: Promise<unknown>[] = []
  if (baseline.sid && baseline.sid !== detail.card.sid && !index.data.skillLevels[baseline.sid]?.length) {
    tasks.push(
      loadTemplate(index, baseline.sid, signal).catch(error => {
        if (signal?.aborted) throw error
      }),
    )
  }
  if (baseline.pattern && baseline.pattern !== detail.card.pattern && !index.data.growth[baseline.pattern]) {
    tasks.push((async () => {
      const known = index.data.cards.find(c => c.pattern === baseline.pattern && c.id !== detail.card.id)
      if (known) {
        await loadDetail(index, known.id, signal)
      }
      if (!index.data.growth[baseline.pattern]) {
        const baseId = bases[`${baseline.kind}|${baseline.rarity}|${baseline.color}`]
          ?? bases[`1|${baseline.rarity}|${baseline.color}`]
        if (baseId && baseId !== detail.card.id && !index.details.has(baseId)) {
          await loadDetail(index, baseId, signal)
        }
      }
      if (!index.data.growth[baseline.pattern]) {
        const page = await listUnits({ filters: { rarity: [baseline.rarity], kind: [String(baseline.kind)] }, page_size: 24 }, signal)
        remember(index, page.items)
        const match = page.items.find(c => c.pattern === baseline.pattern && c.id !== detail.card.id && !index.details.has(c.id))
        if (match) await loadDetail(index, match.id, signal)
      }
    })().catch(error => {
      if (signal?.aborted) throw error
    }))
  }
  if (tasks.length) await Promise.all(tasks)
}

/** Lazy per-unit detail: tables, pair links and partner cards. Repeated calls share one request per index. */
export function loadDetail(index: MemberIndex, id: number, signal?: AbortSignal): Promise<UnitDetail> {
  let pendingById = inflight.get(index)
  if (!pendingById) {
    pendingById = new Map()
    inflight.set(index, pendingById)
  }
  const active = pendingById.get(id)
  if (active) return active
  const known = index.details.get(id)
  if (known) return ensureBaselineTables(index, known, signal).then(() => known)
  const request = unitDetail(id, signal).then(async detail => {
    const cached = index.byId.get(detail.card.id)
    const previews = cached?.previews || detail.card.previews || detail.previews
      ? { ...cached?.previews, ...detail.card.previews, ...detail.previews }
      : undefined
    const paired = (detail.pairs?.length ?? 0) > 0 || Boolean(cached?.paired ?? detail.card.paired)
    index.details.set(id, detail)
    remember(index, [{
      ...detail.card,
      ...(previews ? { previews } : {}),
      paired,
    }])
    fillTables(index, detail)
    if (detail.original) index.data.baselines?.set(id, detail.original.card)
    await Promise.all([
      ensureCards(index, (detail.pairs ?? []).flatMap(view => view.ids), signal),
      ensureBaselineTables(index, detail, signal),
    ])
    return detail
  }).finally(() => {
    if (pendingById.get(id) === request) pendingById.delete(id)
  })
  pendingById.set(id, request)
  return request
}

/** Drop a cached detail after the installed catalog changes. */
export function forgetDetail(index: MemberIndex, id: number) {
  inflight.get(index)?.delete(id)
  return index.details.delete(id)
}

/** Load baseline unit details and any draft skill templates for exact server-provided peer IDs. */
export async function loadPeerDetails(
  index: MemberIndex,
  peerIds: readonly number[],
  options: {
    storage?: Pick<Storage, 'getItem'>
    draftKey?: (id: number) => string
    extraSids?: readonly number[]
    signal?: AbortSignal
  } = {},
) {
  const uniqueIds = [...new Set(peerIds)].filter(id => Number.isInteger(id) && id > 0)
  const details = uniqueIds.length
    ? await Promise.all(uniqueIds.map(id => loadDetail(index, id, options.signal)))
    : []
  const templateSids = new Set((options.extraSids ?? []).filter(sid => Number.isInteger(sid) && sid > 0))
  if (options.storage && options.draftKey) {
    for (const id of uniqueIds) {
      try {
        const raw = options.storage.getItem(options.draftKey(id))
        const sid = raw ? JSON.parse(raw)?.skillTemplate?.sid : undefined
        if (Number.isInteger(sid) && sid > 0) templateSids.add(sid)
      } catch { /* Ignore corrupt drafts here; MemberEditor reports read errors cleanly. */ }
    }
  }
  const missingSids = [...templateSids].filter(sid => !index.data.skillLevels[sid]?.length)
  if (missingSids.length) {
    await Promise.all(missingSids.map(sid => loadTemplate(index, sid, options.signal)))
  }
  return details.map(detail => detail.original?.card ?? detail.card)
}

/** Make one skill template available: a reference card and its full level table. */
export async function loadTemplate(index: MemberIndex, sid: number, signal?: AbortSignal) {
  if (!sid) return undefined
  let ref = index.data.cards.find(c => c.sid === sid)
  if (!ref) {
    const page = await listUnits({ filters: { sid: [String(sid)], kind: kindOrder }, page_size: 24 }, signal)
    remember(index, page.items)
    ref = page.items[0]
  }
  if (!ref) return undefined
  if (!index.data.skillLevels[sid]?.length) await loadDetail(index, ref.id, signal)
  return ref
}

/** Ensure the 59.4 growth-base card and its growth/skill tables are loaded for custom member presets. */
export async function ensureGrowthBase(
  index: MemberIndex,
  kind: number,
  rarity: string,
  color: string,
  signal?: AbortSignal,
) {
  const id = bases[`${kind}|${rarity}|${color}`]
  if (!id) throw new Error('Unknown growth base')
  const detail = await loadDetail(index, id, signal)
  return detail.original?.card ?? detail.card
}

/** Ensure practice skill templates (kind 4, effect 0) are available in `index`. */
export async function ensurePracticeSkills(index: MemberIndex, signal?: AbortSignal) {
  const page = await listAll({ filters: { kind: ['4'], effect: ['0'] } }, signal)
  remember(index, page.items)
  const missingSids = new Map<number, number>()
  for (const card of page.items) {
    if (card.sid && !index.data.skillLevels[card.sid]?.length && !missingSids.has(card.sid)) {
      missingSids.set(card.sid, card.id)
    }
  }
  await Promise.all([...missingSids.values()].map(id => loadDetail(index, id, signal)))
}
