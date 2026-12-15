import { effects, kinds, leaderText, number, teams, triggers } from './catalog'
import type { Card, Catalog, Facet, Language } from './catalog'
import { messages } from './messages'

export function textFor(data: Catalog, lang: Language) {
  const { people, series, tags, centers, zh, en } = data
  const tr = (cn: string, jp: string, english: string) => lang === 'en' ? english : lang === 'ja' ? jp : cn
  const t = (key: string) => lang === 'zh-CN' ? key : messages[key]?.[lang === 'ja' ? 0 : 1] ?? key
  const local = (jp: string | null, cn?: string, english?: string | null) =>
    (lang === 'en' ? english : lang === 'zh-CN' ? cn : jp) || jp || ''
  const person = (id: number) => local(people[id][0], zh.people[id], people[id][1])
  const name = (c: Card) => person(c.who)
  const title = (c: Card) => local(c.title, zh.titles[c.id], c.en)
  const tag = (id: number) => local(tags[id], zh.tags[id], en.tags[id])
  const album = (id: number) => local(series[id][0], zh.series[id], series[id][2])
  const skill = (c: Card) => c.sid ? local(c.skill, zh.skills[c.sid], en.skills[c.sid]) : ''
  const leader = (c: Card) => leaderText(c, data, lang) || t('无')
  const leaderName = (c: Card) => centers[lang].name[c.lead + '_' + c.rate] || ''
  const hint = (added: boolean, original: string) => lang === 'zh-CN' && added ? '中文补译 · ' + original : undefined
  const count = (n: number) => number(n) + tr(' 张', ' 枚', n === 1 ? ' card' : ' cards')
  const picked = (n: number) => tr('已选 ' + n + ' 项', n + ' 件選択中', n + ' selected')
  const teamsById = new Map(data.cards.map(c => [c.who, c.team]))

  function bio(id: number) {
    const [,,,school, birth, cv, enSchool, enBirth, enCv] = people[id]
    const voice = local(cv, zh.cv[id], enCv)
    return [local(school, zh.schools[school || ''], enSchool), local(birth, undefined, enBirth),
      voice ? 'CV ' + voice : ''].filter(Boolean).join(' · ')
  }

  function option(key: Facet, v: string) {
    const id = Number(v)
    switch (key) {
      case 'who': return [person(id), t(teamsById.get(id) || '其他'), v].join(' · ')
      case 'kind': return t(kinds[id])
      case 'effect': return t(effects[id])
      case 'trigger': return t(triggers[id])
      case 'rate': return v + '%'
      case 'tag': return id ? tag(id) : t('无成员标签')
      case 'bonus': return id ? tag(id) : t('无额外主唱技能')
      case 'lead': {
        if (!id) return t('无')
        if (id < 10) return centers[lang].target[id]
        return centers[lang].description[id].replace('{{effect_value}}', '12')
      }
      case 'album': {
        if (v === '0') return t('未收录套卡')
        const whole = v.startsWith('s')
        const set = whole ? Number(v.slice(1)) : id
        const prefix = t(teams[series[set][1] - 1] || '其他') + ' · '
        return prefix + (whole ? album(set).replace(/\s*(前半|\(1\/2\)|Part\s*1)$/i, '') + ' · ' + t('整套') : album(set))
      }
      default: return t(v)
    }
  }
  return { lang, tr, t, name, person, title, tag, album, skill, leader, leaderName, hint, count, picked, bio, option }
}
export type MemberText = ReturnType<typeof textFor>
