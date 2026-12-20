import { effects, kinds, leaderText, number, teams, triggers } from './catalog'
import type { Card, Catalog, Facet, Language } from './catalog'
import { messages } from './messages'
import taxonomy from './taxonomy.json'

export function textFor(data: Catalog, lang: Language) {
  const { people, series, tags, centers, zh, en } = data
  const tr = (cn: string, jp: string, english: string) => lang === 'en' ? english : lang === 'ja' ? jp : cn
  const t = (key: string) => lang === 'zh-CN' ? key : messages[key]?.[lang === 'ja' ? 0 : 1] ?? key
  const local = (jp: string | null, cn?: string, english?: string | null) =>
    (lang === 'en' ? english : lang === 'zh-CN' ? cn : jp) || jp || ''
  const person = (id: number) => people[id] ? local(people[id][0], zh.people[id], people[id][1]) : ''
  const unknownPerson = (id: number) => id === 0
    ? tr('自定义社员', 'カスタム部員', 'Custom member')
    : tr('未知角色', '不明な部員', 'Unknown member')
  const name = (c: Card) => c.who && people[c.who] ? person(c.who) : (c.name || unknownPerson(c.who))
  const title = (c: Card) => local(c.title, zh.titles[c.id], c.en)
  const tag = (id: number) => local(tags[id], zh.tags[id], en.tags[id])
  const album = (id: number) => series[id] ? local(series[id][0], zh.series[id], series[id][2]) : String(id)
  const skill = (c: Card) => c.sid ? local(c.skill, zh.skills[c.sid], en.skills[c.sid]) : ''
  const leader = (c: Card) => leaderText(c, data, lang) || t('无')
  const leaderName = (c: Card) => centers[lang].name[c.lead + '_' + c.rate] || ''
  const hint = (added: boolean, original: string) => lang === 'zh-CN' && added ? '中文补译 · ' + original : undefined
  const count = (n: number) => number(n) + tr(' 张', ' 枚', n === 1 ? ' card' : ' cards')
  const picked = (n: number) => tr('已选 ' + n + ' 项', n + ' 件選択中', n + ' selected')
  const teamsById = new Map(Object.entries(taxonomy.roles).map(([id, role]) => [Number(id), role.team]))

  function bio(id: number) {
    if (!people[id]) return ''
    const [,,,school, birth, cv, enSchool, enBirth, enCv] = people[id]
    const voice = local(cv, zh.cv[id], enCv)
    return [local(school, zh.schools[school || ''], enSchool), local(birth, undefined, enBirth),
      voice ? 'CV ' + voice : ''].filter(Boolean).join(' · ')
  }

  function option(key: Facet, v: string) {
    const id = Number(v)
    switch (key) {
      case 'who': return [person(id) || unknownPerson(id), t(teamsById.get(id) || '其他'), v].join(' · ')
      case 'kind': return t(kinds[id])
      case 'effect': return t(effects[id])
      case 'trigger': return t(triggers[id])
      case 'rate': return v + '%'
      case 'tag': return id ? tag(id) : t('无成员标签')
      case 'bonus': return id ? tag(id) : t('无额外主唱技能')
      case 'lead': {
        if (!id) return t('无')
        if (id < 10) return centers[lang].target[id] || v
        return (centers[lang].description[id] || v).replace('{{effect_value}}', '12')
      }
      case 'album': {
        if (v === '0') return t('未收录套卡')
        const whole = v.startsWith('s')
        const set = whole ? Number(v.slice(1)) : id
        if (!series[set]) return album(set)
        const prefix = t(teams[series[set][1] - 1] || '其他') + ' · '
        return prefix + (whole ? album(set).replace(/\s*(前半|\(1\/2\)|Part\s*1)$/i, '') + ' · ' + t('整套') : album(set))
      }
      default: return v ? t(v) : t('无')
    }
  }
  return { lang, tr, t, name, person, title, tag, album, skill, leader, leaderName, hint, count, picked, bio, option }
}
export type MemberText = ReturnType<typeof textFor>
