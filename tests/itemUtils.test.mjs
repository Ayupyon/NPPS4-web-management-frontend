// Run with `npm test` (node >= 22.18 strips the TypeScript types itself).
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CUSTOM_ITEM_MIN_ID,
  DEFAULT_PAGE_SIZE,
  EXPIRE_ADD_TYPE,
  PAGE_SIZE_OPTIONS,
  assertSafeItemId,
  buildPageWindow,
  buildSubmitDocument,
  computeEffectSummary,
  computeLiveSubtype,
  createBlankDocument,
  detectUnsafeJsonItemIds,
  extractItemDocument,
  formatSubtypeLabel,
  generateDraftToken,
  isProtectedCurrency,
  isSafeItemPreviewUrl,
  isValidIconAssetPath,
  itemAssetPreviewUrl,
  normalizeAssetPath,
  normalizeDocumentForComparison,
  normalizePersistedFilters,
  parseDeleteConflict,
  parseSafeRouteItemId,
  parseStrictIntInput,
  reconcileItemAssets,
  reconcileSubtypeFilter,
  sanitizePreviewUrl,
  suggestCustomAssetFilename,
  suggestCustomVirtualPath,
  validateItemDraft,
} from '../src/itemUtils.ts'

test('protected core currency detection only applies to general IDs 2/3/4', () => {
  assert.equal(isProtectedCurrency('general', 2), true)
  assert.equal(isProtectedCurrency('general', 3), true)
  assert.equal(isProtectedCurrency('general', 4), true)
  assert.equal(isProtectedCurrency('general', 1), false)
  assert.equal(isProtectedCurrency('general', 5), false)
  assert.equal(isProtectedCurrency('recovery', 2), false)
  assert.equal(isProtectedCurrency('recovery', 3), false)
  assert.equal(isProtectedCurrency('general', null), false)
})

test('asset path normalization, strict segment validation, and preview URL sanitization (L2)', () => {
  assert.equal(normalizeAssetPath('external/assets/image/item/icon.png'), 'assets/image/item/icon.png')
  assert.equal(normalizeAssetPath('  assets/image/item/icon.png '), 'assets/image/item/icon.png')

  assert.equal(isValidIconAssetPath('assets/image/item/icon.png'), true)
  assert.equal(isValidIconAssetPath('external/assets/image/item/icon.png'), true)
  assert.equal(isValidIconAssetPath('en/assets/image/item/icon.png'), true)
  assert.equal(isValidIconAssetPath('assets/image/item/icon.jpg'), false)
  assert.equal(isValidIconAssetPath('assets/sound/foo.png'), false)
  assert.equal(isValidIconAssetPath('../assets/image/item/icon.png'), false)
  assert.equal(isValidIconAssetPath('assets/image/./icon.png'), false)
  assert.equal(isValidIconAssetPath('assets/image//icon.png'), false)
  assert.equal(isValidIconAssetPath('assets/image/sub/../icon.png'), false)
  assert.equal(isValidIconAssetPath(''), false)

  assert.equal(
    itemAssetPreviewUrl('external/assets/image/item/sugar pot.png'),
    '/api/v1/items/assets/assets/image/item/sugar%20pot.png',
  )

  assert.equal(isSafeItemPreviewUrl('/api/v1/items/assets/assets/image/item/icon.png'), true)
  assert.equal(isSafeItemPreviewUrl('https://evil.example/icon.png'), false)
  assert.equal(isSafeItemPreviewUrl('javascript:alert(1)'), false)
  assert.equal(isSafeItemPreviewUrl('data:image/png;base64,AAA'), false)
  assert.equal(isSafeItemPreviewUrl('/api/v1/items/assets/..%2fsecret'), false)
  assert.equal(isSafeItemPreviewUrl('/api/v1/items/assets/assets//icon.png'), false)
  assert.equal(isSafeItemPreviewUrl('blob:http://localhost:5173/abc', { allowBlob: false }), false)
  assert.equal(isSafeItemPreviewUrl('blob:http://localhost:5173/abc', { allowBlob: true }), true)
  assert.equal(sanitizePreviewUrl('https://evil.example/x.png', { allowBlob: true }), null)
})

test('auto-allocated custom items get distinct virtual PNG paths per draft while explicit IDs stay deterministic (H2)', () => {
  assert.equal(suggestCustomAssetFilename('icon_image_asset'), 'icon_image_asset.png')
  assert.equal(
    suggestCustomVirtualPath('recovery', 1000001, 'small_asset'),
    'assets/image/item/custom/recovery_1000001_small_asset.png',
  )
  assert.equal(
    suggestCustomVirtualPath('general', 1000002, 'icon_image_asset_en'),
    'en/assets/image/item/custom/general_1000002_icon_image_asset.png',
  )

  const tokenA = generateDraftToken()
  const tokenB = generateDraftToken()
  assert.notEqual(tokenA, tokenB)
  const pathA = suggestCustomVirtualPath('recovery', null, 'small_asset', tokenA)
  const pathB = suggestCustomVirtualPath('recovery', null, 'small_asset', tokenB)
  assert.notEqual(pathA, pathB)
  assert.equal(isValidIconAssetPath(pathA), true)
  assert.equal(isValidIconAssetPath(pathB), true)
  // Same token remains stable within a single draft
  assert.equal(suggestCustomVirtualPath('recovery', null, 'small_asset', tokenA), pathA)
})

test('reconcileItemAssets handles path edits after upload, replacement of differently named files, and clearing (H3)', () => {
  // 1. Editing slot virtual path after uploading a PNG transfers the upload to the new path
  const doc1 = createBlankDocument('general')
  doc1.item.icon_image_asset = 'assets/image/item/custom/renamed.png'
  const r1 = reconcileItemAssets(
    'general',
    doc1.item,
    {},
    { 'assets/image/item/custom/old_auto.png': 'icon_image_asset.png' },
    { icon_image_asset: { filename: 'icon_image_asset.png', base64: 'BASE64_NEW' } },
  )
  assert.deepEqual(r1.assetOverrides, { 'assets/image/item/custom/renamed.png': 'icon_image_asset.png' })
  assert.deepEqual(r1.assetUploads, { 'icon_image_asset.png': 'BASE64_NEW' })
  assert.deepEqual(r1.assetDeletes, [])

  // 2. Replacing an existing server override (legacy.png) with a new upload (icon_image_asset.png) deletes legacy.png
  const doc2 = createBlankDocument('general')
  doc2.item.icon_image_asset = 'assets/image/item/item_01.png'
  const r2 = reconcileItemAssets(
    'general',
    doc2.item,
    { 'assets/image/item/item_01.png': 'legacy.png' },
    { 'assets/image/item/item_01.png': 'legacy.png' },
    { icon_image_asset: { filename: 'icon_image_asset.png', base64: 'BASE64_REPL' } },
  )
  assert.deepEqual(r2.assetOverrides, { 'assets/image/item/item_01.png': 'icon_image_asset.png' })
  assert.deepEqual(r2.assetUploads, { 'icon_image_asset.png': 'BASE64_REPL' })
  assert.deepEqual(r2.assetDeletes, ['legacy.png'])

  // 3. Re-uploading the same filename does NOT include it in assetDeletes
  const r3 = reconcileItemAssets(
    'general',
    doc2.item,
    { 'assets/image/item/item_01.png': 'icon_image_asset.png' },
    { 'assets/image/item/item_01.png': 'icon_image_asset.png' },
    { icon_image_asset: { filename: 'icon_image_asset.png', base64: 'BASE64_SAME_NAME' } },
  )
  assert.deepEqual(r3.assetDeletes, [])
  assert.deepEqual(r3.assetUploads, { 'icon_image_asset.png': 'BASE64_SAME_NAME' })

  // 4. Clearing the slot path drops pending upload and deletes orphaned server file
  const doc4 = createBlankDocument('general')
  doc4.item.icon_image_asset = null
  const r4 = reconcileItemAssets(
    'general',
    doc4.item,
    { 'assets/image/item/item_01.png': 'legacy.png' },
    { 'assets/image/item/item_01.png': 'legacy.png' },
    { icon_image_asset: { filename: 'icon_image_asset.png', base64: 'BASE64_DROP' } },
  )
  assert.deepEqual(r4.assetOverrides, {})
  assert.deepEqual(r4.assetUploads, {})
  assert.deepEqual(r4.assetDeletes, ['legacy.png'])
  assert.deepEqual(r4.conflicts, [])

  // 5. Shared virtual path with conflicting PNG uploads reports conflict and emits no unreferenced upload (M1)
  const doc5 = createBlankDocument('general')
  doc5.item.icon_image_asset = 'assets/image/item/shared.png'
  doc5.item.image_asset = 'assets/image/item/shared.png'
  const r5 = reconcileItemAssets(
    'general',
    doc5.item,
    {},
    {},
    {
      icon_image_asset: { filename: 'icon_image_asset.png', base64: 'PNG_A' },
      image_asset: { filename: 'image_asset.png', base64: 'PNG_B' },
    },
  )
  assert.equal(r5.conflicts.length, 1)
  assert.ok(r5.conflicts[0].includes('assets/image/item/shared.png'))
  assert.deepEqual(r5.assetOverrides, { 'assets/image/item/shared.png': 'icon_image_asset.png' })
  assert.deepEqual(r5.assetUploads, { 'icon_image_asset.png': 'PNG_A' })

  // 6. Shared virtual path with identical PNG uploads has no conflict and deduplicates assetUploads
  const r6 = reconcileItemAssets(
    'general',
    doc5.item,
    {},
    {},
    {
      icon_image_asset: { filename: 'icon_image_asset.png', base64: 'PNG_SAME' },
      image_asset: { filename: 'image_asset.png', base64: 'PNG_SAME' },
    },
  )
  assert.deepEqual(r6.conflicts, [])
  assert.deepEqual(r6.assetUploads, { 'icon_image_asset.png': 'PNG_SAME' })
})

test('parseSafeRouteItemId rejects precision-corrupted or invalid route IDs (M2)', () => {
  assert.deepEqual(parseSafeRouteItemId('1000001'), { ok: true, value: 1000001 })
  assert.deepEqual(parseSafeRouteItemId('9007199254740991'), { ok: true, value: 9007199254740991 })
  assert.equal(parseSafeRouteItemId('9007199254740992').ok, false)
  assert.equal(parseSafeRouteItemId('9007199254740993').ok, false)
  assert.equal(parseSafeRouteItemId('99999999999999999999').ok, false)
  assert.equal(parseSafeRouteItemId('0').ok, false)
  assert.equal(parseSafeRouteItemId('01').ok, false)
  assert.equal(parseSafeRouteItemId('-1').ok, false)
  assert.equal(parseSafeRouteItemId('abc').ok, false)
  assert.equal(parseSafeRouteItemId('').ok, false)
})

test('assertSafeItemId and detectUnsafeJsonItemIds reject unsafe >53-bit API IDs without false positives (M2)', () => {
  assert.doesNotThrow(() => assertSafeItemId(1))
  assert.doesNotThrow(() => assertSafeItemId(9007199254740991))
  assert.throws(() => assertSafeItemId(0))
  assert.throws(() => assertSafeItemId(-5))
  assert.throws(() => assertSafeItemId(1.5))
  assert.throws(() => assertSafeItemId(9007199254740992))

  // Safe JSON passes
  assert.deepEqual(
    detectUnsafeJsonItemIds('{"items":[{"item_id":1000001,"description":"safe \\"item_id\\": 9007199254740993 text"}]}'),
    [],
  )
  // Unsafe item_id and recovery_item_id in raw JSON are caught before JSON.parse rounds them
  assert.deepEqual(
    detectUnsafeJsonItemIds('{"items":[{"item_id":9007199254740993},{"recovery_item_id":9223372036854775807}]}'),
    ['item_id=9007199254740993', 'recovery_item_id=9223372036854775807'],
  )
  // Unsafe next_item_id in item_exchange is also caught
  assert.deepEqual(
    detectUnsafeJsonItemIds('{"item_exchange":{"item_id":1000001,"next_item_id":9007199254740995}}'),
    ['next_item_id=9007199254740995'],
  )
})

test('extractItemDocument strips computed ItemDetail fields cleanly', () => {
  const detail = {
    kind: 'general',
    item_id: 1,
    origin: 'official',
    archived: false,
    protected: false,
    subtype: 'scouting_ticket',
    subtype_label: 'Scouting ticket',
    effect_summary: '',
    in_game_usable: true,
    usage_note: 'Supported by the current game server',
    asset_previews: { icon_image_asset: '/api/v1/items/assets/assets/image/item/ticket.png' },
    usage_stats: { owner_count: 10, total_amount: 50, static_references: [] },
    can_restore: true,
    overridden: false,
    base_commit_sha: 'abc1234',
    item: {
      item_id: 1,
      item_tab_id: 1,
      name: '勧誘チケット',
      name_en: 'Scouting Ticket',
      item_category_id: 1,
      item_sub_category_id: 1,
      effect_value: null,
      image_asset: 'assets/image/item/ticket.png',
      image_asset_en: null,
      icon_image_asset: 'assets/image/item/ticket.png',
      icon_image_asset_en: null,
      description: '特待生勧誘に使えるチケット',
      description_en: null,
      rank: null,
      enhancement_exp_id: null,
      enhancement_pattern_id: null,
      merchandise_group_id: null,
      merchandise_flag: 0,
      release_tag: null,
      _encryption_release_id: null,
    },
    asset_overrides: {},
    buff: null,
    expire: { item_id: 1, add_type: 1000, expire_date: '2099-12-31 23:59:59' },
  }

  const doc = extractItemDocument(detail)
  assert.equal('base_commit_sha' in doc, false)
  assert.equal('usage_stats' in doc, false)
  assert.equal('asset_previews' in doc, false)
  assert.equal('can_restore' in doc, false)
  assert.equal('buff' in doc, false)
  assert.deepEqual(doc.expire, { item_id: 1, add_type: 1000, expire_date: '2099-12-31 23:59:59' })
  assert.equal(doc.origin, 'official')
})

test('effect summary, live subtype, submit normalization, and dirty-state normalization (L3)', () => {
  const rec = createBlankDocument('recovery')
  rec.item.name = 'シュガーポット'
  rec.item.description = 'LPを100%回復'
  rec.item.recovery_type = 1
  rec.item.recovery_value = 100
  rec.expire = { item_id: null, add_type: 1000, expire_date: '2099-01-01 00:00:00' }

  assert.equal(computeEffectSummary('recovery', rec), 'LP +100%')
  assert.equal(computeLiveSubtype('recovery', rec), 'recovery_percentage')
  assert.equal(formatSubtypeLabel('recovery_percentage'), 'LP 百分比回复')

  rec.item.recovery_type = 2
  rec.item.recovery_value = 50
  assert.equal(computeEffectSummary('recovery', rec), 'LP +50')
  assert.equal(computeLiveSubtype('recovery', rec), 'recovery_fixed')

  const submittedRec = buildSubmitDocument('recovery', rec)
  assert.equal(submittedRec.expire?.add_type, EXPIRE_ADD_TYPE.recovery)
  assert.equal('buff' in submittedRec, false)

  // L3: Enabling then disabling an optional sub-table produces the exact same normalized snapshot
  const gen = createBlankDocument('general')
  const before = normalizeDocumentForComparison('general', gen)
  gen.buff = {
    item_id: null,
    buff_type: 1,
    buff_logic: 1,
    buff_amount: 10,
    limit_logic: 1,
    limit_amount: 1,
    event_id: null,
  }
  assert.equal(computeLiveSubtype('general', gen), 'buff')
  assert.notEqual(normalizeDocumentForComparison('general', gen), before)
  gen.buff = null
  assert.equal(normalizeDocumentForComparison('general', gen), before)
})

test('validateItemDraft enforces custom IDs, recovery fields, protected currencies, and unit_reinforce_target_units (M1, M3)', () => {
  const rec = createBlankDocument('recovery')
  rec.item.recovery_item_id = 500
  rec.item.name = ''
  rec.item.description = ''
  rec.item.recovery_value = 0
  const recErrors = validateItemDraft('recovery', rec, true)
  assert.ok(recErrors.some((e) => e.includes(String(CUSTOM_ITEM_MIN_ID))))
  assert.ok(recErrors.some((e) => e.includes('name')))
  assert.ok(recErrors.some((e) => e.includes('description')))
  assert.ok(recErrors.some((e) => e.includes('正整数')))

  const validRec = createBlankDocument('recovery')
  validRec.item.recovery_item_id = CUSTOM_ITEM_MIN_ID
  validRec.item.name = 'Custom Sugar'
  validRec.item.description = 'Restores 50 LP'
  validRec.item.recovery_type = 2
  validRec.item.recovery_value = 50
  assert.deepEqual(validateItemDraft('recovery', validRec, true), [])

  // M3: Invalid numeric strings are surfaced explicitly
  const withInvalidNum = validateItemDraft('recovery', validRec, true, { '回复数值': '「1.5」不是有效的整数' })
  assert.ok(withInvalidNum.some((e) => e.includes('1.5')))

  // Protected currency checks only apply when editing (!isNew)
  const coreCurrency = createBlankDocument('general')
  coreCurrency.origin = 'official'
  coreCurrency.archived = true
  coreCurrency.item.item_id = 4
  coreCurrency.item.item_category_id = 99
  const coreErrors = validateItemDraft('general', coreCurrency, false)
  assert.ok(coreErrors.some((e) => e.includes('不可归档')))
  assert.ok(coreErrors.some((e) => e.includes('分类 ID')))

  // M1: unit_reinforce_target_units duplicate, unique, empty, and disabled-parent cases
  const gen = createBlankDocument('general')
  gen.unit_reinforce = { item_id: null, reinforce_type: 1, addition_value: 5, event_id: null }
  gen.unit_reinforce_target_units = []
  assert.deepEqual(validateItemDraft('general', gen, true), [])

  gen.unit_reinforce_target_units = [
    { item_id: null, unit_id: 101 },
    { item_id: null, unit_id: 202 },
  ]
  assert.deepEqual(validateItemDraft('general', gen, true), [])

  gen.unit_reinforce_target_units = [
    { item_id: null, unit_id: 101 },
    { item_id: null, unit_id: 202 },
    { item_id: null, unit_id: 101 },
  ]
  const dupErrors = validateItemDraft('general', gen, true)
  assert.ok(dupErrors.some((e) => e.includes('101') && e.includes('重复')))

  // Disabled parent with leftover target units
  gen.unit_reinforce = null
  gen.unit_reinforce_target_units = [{ item_id: null, unit_id: 101 }]
  const orphanErrors = validateItemDraft('general', gen, true)
  assert.ok(orphanErrors.some((e) => e.includes('unit_reinforce')))
})

test('parseStrictIntInput distinguishes empty vs invalid strings and rejects unsafe integers (M3)', () => {
  assert.deepEqual(parseStrictIntInput('', { allowEmpty: true }), { ok: true, value: null })
  assert.equal(parseStrictIntInput('', { allowEmpty: false }).ok, false)
  assert.deepEqual(parseStrictIntInput(' 42 ', { allowEmpty: true }), { ok: true, value: 42 })
  assert.deepEqual(parseStrictIntInput('-5', { allowEmpty: false }), { ok: true, value: -5 })
  assert.equal(parseStrictIntInput('1.5', { allowEmpty: true }).ok, false)
  assert.equal(parseStrictIntInput('abc', { allowEmpty: true }).ok, false)
  assert.equal(parseStrictIntInput('1e5', { allowEmpty: true }).ok, false)
  // Beyond Number.MAX_SAFE_INTEGER (9007199254740991)
  assert.equal(parseStrictIntInput('9007199254740992', { allowEmpty: true }).ok, false)
})

test('parseDeleteConflict preserves forceable and reason for non-forceable 409 conflicts (H1)', () => {
  const forceableConflict = parseDeleteConflict({
    status: 409,
    body: {
      owner_count: 2,
      total_amount: 15,
      static_references: ['songs/live_goal_reward_m/5'],
      forceable: true,
    },
  })
  assert.deepEqual(forceableConflict, {
    owner_count: 2,
    total_amount: 15,
    static_references: ['songs/live_goal_reward_m/5'],
    forceable: true,
  })

  const nonForceable = parseDeleteConflict({
    status: 409,
    body: {
      owner_count: 0,
      total_amount: 0,
      static_references: ['items/general/1000005/item.json/item_exchange'],
      forceable: false,
      reason: 'Referenced by item_exchange.next_item_id',
    },
  })
  assert.deepEqual(nonForceable, {
    owner_count: 0,
    total_amount: 0,
    static_references: ['items/general/1000005/item.json/item_exchange'],
    forceable: false,
    reason: 'Referenced by item_exchange.next_item_id',
  })

  assert.equal(parseDeleteConflict({ status: 409, body: { detail: 'Revision mismatch' } }), null)
  assert.equal(parseDeleteConflict({ status: 422, body: { owner_count: 1, total_amount: 1, static_references: [] } }), null)
  assert.equal(parseDeleteConflict(null), null)
})

test('normalizePersistedFilters and reconcileSubtypeFilter sanitize corrupted storage (M7)', () => {
  assert.deepEqual(normalizePersistedFilters(null), {
    kind: 'general',
    q: '',
    subtype: '',
    origin: 'all',
    status: 'all',
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
  })

  assert.deepEqual(
    normalizePersistedFilters({
      kind: 'invalid',
      q: 123,
      subtype: ['bad'],
      origin: 'hacked',
      status: 'deleted',
      page: -3,
      pageSize: 999,
    }),
    {
      kind: 'general',
      q: '',
      subtype: '',
      origin: 'all',
      status: 'all',
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    },
  )

  assert.deepEqual(
    normalizePersistedFilters({
      kind: 'recovery',
      q: 'sugar',
      subtype: 'recovery_fixed',
      origin: 'custom',
      status: 'archived',
      page: 3,
      pageSize: 48,
    }),
    {
      kind: 'recovery',
      q: 'sugar',
      subtype: 'recovery_fixed',
      origin: 'custom',
      status: 'archived',
      page: 3,
      pageSize: 48,
    },
  )

  assert.equal(
    reconcileSubtypeFilter('recovery_fixed', [
      { value: 'recovery_fixed', label: 'LP recovery (fixed)' },
    ]),
    'recovery_fixed',
  )
  assert.equal(
    reconcileSubtypeFilter('stale_subtype', [
      { value: 'recovery_fixed', label: 'LP recovery (fixed)' },
    ]),
    '',
  )
})

test('pagination defaults and window helper', () => {
  assert.equal(DEFAULT_PAGE_SIZE, 24)
  assert.deepEqual([...PAGE_SIZE_OPTIONS], [24, 48, 96])
  assert.deepEqual(buildPageWindow(1, 1), [1])
  assert.deepEqual(buildPageWindow(1, 10), [1, 2, 3, '…', 10])
  assert.deepEqual(buildPageWindow(5, 10), [1, '…', 3, 4, 5, 6, 7, '…', 10])
})
