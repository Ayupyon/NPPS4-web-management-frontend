export type Language = 'zh-CN' | 'ja' | 'en'
export type StatRow = [level: number, hp: number, smile: number, pure: number, cool: number]
type SkillRow = [trigger: number, chance: number, amount: number, duration: number, limit: number | null, exp: number]
type Names = Record<number, string>
export interface Card {
  no: number
  id: number
  who: number
  name: string
  title: string
  en: string | null
  color: string
  rarity: string
  team: string
  year: string
  sub: string
  originalSub: string
  subSource: string
  subReason: string
  subTeam: string
  tag: number[]
  album: number[]
  kind: number
  usage: string
  stats: StatRow[]
  pattern: number
  rank: number
  sid: number | null
  skill: string
  effect: number
  trigger: number
  skillCap: number
  lid: number | null
  lead: number
  rate: number
  extra: [tag: number, attribute: number, rate: number][]
  icon: string
  art: [number, number]
  /** Admin API preview URLs. Absent on cards built locally from a form. */
  previews?: Record<string, string | string[]>
  paired?: boolean
}
export interface PairArt { ids: [number, number]; path: string }
export interface Catalog {
  cards: Card[]
  people: Record<number, [string, string | null, string, ...Array<string | null>]>
  tags: Names
  series: Record<number, [string, number, string]>
  duos: PairArt[][]
  growth: Record<number, number[][]>
  limitGrowth: Record<number, number[][]>
  skillLevels: Record<number, SkillRow[]>
  zh: {
    people: Names; titles: Names; skills: Names; series: Names; tags: Names
    schools: Record<string, string>; cv: Names; added: { titles: number[]; skills: number[] }
  }
  en: { tags: Names; skills: Names }
  centers: Record<Language, { name: Record<string, string>; description: Names; target: Names; extra: Names }>
  /** Installed baselines of units whose effective card was edited, keyed by unit ID. */
  baselines?: Map<number, Card>
}

export const languages: Language[] = ['zh-CN', 'ja', 'en']
export const colors = ['Smile', 'Pure', 'Cool', 'All']
export const rarities = ['N', 'R', 'SR', 'SSR', 'UR']
export const teams = ["μ's", 'Aqours', '虹咲', 'Liella!', '其他']
export const common = ['1', '2', '3', '5']
export const kinds: Names = { 1:'通常卡', 2:'活动卡', 3:'特典卡', 4:'练习用卡', 5:'BOX 限定卡', 6:'服装卡', 7:'LIVE ARENA 对手' }
export const kindOrder = [...common, ...Object.keys(kinds).filter(id => !common.includes(id))]
export const effects: Names = {
  [-1]:'无', 0:'技能经验获取', 4:'判定强化（小）', 5:'判定强化（大）', 9:'体力回复', 11:'分数增加',
  2000:'技能发动率上升', 2100:'重复上一技能', 2200:'PERFECT 加分', 2300:'COMBO FEVER',
  2400:'属性值同步', 2500:'技能等级上升', 2600:'属性值上升',
}
export const triggers: Names = { 0:'无', 1:'时间', 3:'节奏图标', 4:'COMBO', 5:'得分', 6:'PERFECT', 12:'星星 PERFECT', 100:'连锁发动' }
export const labels = {
  rarity:'稀有度', color:'属性', team:'团队', who:'角色', sub:'小队', subSource:'小队来源', year:'年级',
  tag:'特殊分组', album:'套卡', kind:'卡片种类', trigger:'技能发动条件', effect:'技能效果', lead:'主唱技能',
  bonus:'额外主唱技能', sid:'技能 ID', lid:'主唱技能 ID', rate:'主唱提升比例', threshold:'发动阈值',
}
export type Facet = keyof typeof labels
export const searchablePickers = new Set<Facet>(['who', 'sub', 'tag', 'album', 'bonus'])

// 59.4 has two tag IDs for some pairs. They select identical card sets.
// Use the more descriptive label and index both names only in this picker.
export const pairAliases: Record<number, number> = {
  23: 74, 24: 105, 25: 90, 26: 86, 27: 97, 28: 103, 29: 80, 30: 83,
  54: 132, 55: 133, 56: 108, 148: 117, 149: 126, 150: 141,
}
const alternateIds = new Set(Object.values(pairAliases))
const pairs = Array.from({ length: 72 }, (_, i) => 71 + i).filter(id => !alternateIds.has(id))
export const specialGroups: Record<string, number[]> = {
  '成员组合': [
    23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 38, 39, 40,
    53, 54, 55, 56, 57, 58, 148, 149, 150, 151, ...pairs,
  ],
  '歌曲组合': [37],
  '联动作品': [70, 144, 145, 147],
  '特殊身份': [12, 13, 146, 50, 51, 52, 0],
}
export const specialGroupByTag = new Map(Object.entries(specialGroups).flatMap(([name, ids]) =>
  ids.map(id => [String(id), name] as const)))
export type Filters = Partial<Record<Facet, string[]>>
export const defaultFilters = (): Filters => ({ kind: [...common] })
export const defaultKinds = (ids: string[] = []) => ids.length === common.length && common.every(id => ids.includes(id))
export const number = (n: number) => n.toLocaleString('en-US')
export const cardLevelCap = (card: Card, data: Catalog) =>
  card.rarity === 'UR' && card.stats.length > 1
    ? 99 + (data.limitGrowth[1]?.length ?? 401)
    : (data.growth[card.pattern]?.length ?? card.stats[card.stats.length - 1]?.[0] ?? 1)

export function statsAt(card: Card, data: Catalog, lv: number, curve = 1) {
  if (!Number.isInteger(lv) || lv < 1 || lv > cardLevelCap(card, data)) return null
  // The first row of each limit table is the unmodified level 100.
  const diff = lv > 100 ? data.limitGrowth[curve]?.[lv - 100] : data.growth[card.pattern]?.[lv - 1]
  if (!diff) return null
  return card.stats[card.stats.length - 1].slice(1).map((base, i) => base - diff[i])
}

export function skillAt(card: Card, data: Catalog, lv: number) {
  return card.sid && Number.isInteger(lv) ? data.skillLevels[card.sid]?.[lv - 1] ?? null : null
}

export function leaderText(card: Card, data: Catalog, lang: Language) {
  if (!card.lead) return ''
  const strings = data.centers[lang]
  let text = strings.description[card.lead].replace('{{effect_value}}', String(card.rate))
  for (const [tag, attr, n] of card.extra) {
    const name = lang === 'ja' ? data.tags[tag] : data[lang === 'en' ? 'en' : 'zh'].tags[tag]
    const fields = [name || data.tags[tag], strings.target[attr], String(n)]
    text += strings.extra[1].replace(/%s|%%/g, token => token === '%%' ? '%' : fields.shift()!)
  }
  return text
}

export function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/μ'?s|muse/g, '缪斯')
    .replace(/虹ヶ咲/g, '虹咲').replace(/編/g, '篇').replace(/後半/g, '后半').replace(/水着/g, '泳装').replace(/\s+/g, '')
}
export const words = (q: string) => q.trim().split(/\s+/).filter(Boolean).map(normalize)
export function directKey(q: string) {
  const key = q.normalize('NFKC').trim().match(/^(?:(unit_id|id|no\.?|#)\s*:?\s*)?(\d+)$/i)
  if (!key) return null
  return { internal: /^(unit_id|id)$/i.test(key[1]), value: Number(key[2]) }
}

export interface IndexEntry {
  card: Card
  fields: Record<Facet, string[]>
  search: string
  paired: boolean
}
export function matches(item: IndexEntry, checks: [Facet, string[]][], tokens: string[]) {
  return checks.every(([key, ids]) => item.fields[key].some(id => ids.includes(id))) && tokens.every(word => {
    if (['合卡', '双人合卡', 'ペア', 'ペアカード', 'pair'].includes(word)) return item.paired
    const skill = word.match(/^(技能|主唱|skill|leader):(\d+)$/)
    if (skill) return item.card[['技能','skill'].includes(skill[1]) ? 'sid' : 'lid'] === Number(skill[2])
    return item.search.includes(word)
  })
}

export function sortCards(order: number, direction: number) {
  const key = (card: Card) => {
    if (order === 0) return card.no
    if (order === 1) return rarities.indexOf(card.rarity)
    if (order === 2) return colors.indexOf(card.color)
    if (order === 3) return card.who
    return card.stats[Math.floor((order - 4) / 3)]?.[2 + (order - 4) % 3]
  }
  return (a: Card, b: Card) => {
    const x = key(a), y = key(b)
    if ((x == null) !== (y == null)) return x == null ? 1 : -1
    return direction * (x - y) || rarities.indexOf(a.rarity) - rarities.indexOf(b.rarity) || a.no - b.no
  }
}

export function pageNumbers(page: number, end: number) {
  const anchors = new Set([1, 2, 3, page - 1, page, page + 1, end - 2, end - 1, end])
  const pages: number[] = []
  let prev = 0
  for (const n of [...anchors].sort((a, b) => a - b)) {
    if (n < 1 || n > end) continue
    if (n - prev > 1) pages.push(n - prev === 2 ? n - 1 : 0)
    pages.push(n)
    prev = n
  }
  return pages
}
