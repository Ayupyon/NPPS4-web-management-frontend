export function phase(entry, now) {
  if (!entry) return '已配置'
  if (entry.state === 'withdrawn') return '已撤回'
  if (entry.state === 'archived') return '已归档'
  if (now < entry.open_at) return '待开放'
  if (now < entry.start_at) return '预告中'
  if (now < entry.end_at) return '进行中'
  if (now < entry.close_at) return '结算及领奖'
  return '已结束'
}

export function actions(event, entry, now) {
  if (!entry) return event.k === 5 ? ['delete'] : ['preview', 'publish', 'delete']
  if (entry.state === 'withdrawn') return ['preview', 'publish']
  if (entry.state === 'archived') return []
  if (now >= entry.close_at) return ['archive']
  if (now >= entry.end_at) return []
  const result = ['preview', 'publish']
  if (now < entry.open_at) result.push('withdraw')
  if (now > entry.start_at) result.push('terminate')
  return result
}

export function differences(before, after) {
  return Object.keys(after).filter(key => JSON.stringify(before?.[key]) !== JSON.stringify(after[key]))
}
