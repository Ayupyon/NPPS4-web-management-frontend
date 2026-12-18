// Keep local file names, unconfirmed crops and editor state out of the shared repository.
export function sharedEvent(data) {
  const { k, team, name, focus, multi, noFocus, additional, songs, song_pool_mode, times, rows } = data
  const event = { k, team, name: name.trim(), focus, multi, noFocus, additional, songs, song_pool_mode, times, rows }
  if (data.prize_bindings) event.prize_bindings = data.prize_bindings
  if (data.rules) event.rules = data.rules
  if (data.preview_minutes) event.preview_minutes = data.preview_minutes
  if (data.policy?.id) {
    const { id, v, variant, name: label, groups } = data.policy
    const edited = groups.filter(g => !data.files[g]?.fromPolicy || data.files[g].edited)
    event.policy = { id, v, variant, name: label, groups, edited }
  }
  return event
}

export function restoreEvent(stored) {
  const { art, revision, policy, ...event } = structuredClone(stored)
  event.files = {}
  if (policy) {
    const { edited, ...source } = policy
    event.policy = {
      ...source, k: event.k, focus: [...event.focus], multi: event.multi, noFocus: !!event.noFocus,
    }
    for (const g of source.groups) {
      event.files[g] = {
        fromPolicy: true, name: '活动模板 · ' + source.name + ' v' + source.v, edited: edited.includes(g),
      }
    }
  }
  return event
}

export function imageChanges(images, revision) {
  return images.map(item => revision && item.savedRevision === revision
    ? null
    : item.output.toDataURL('image/png').split(',')[1])
}

// A recovered draft can predate the currently loaded repository snapshot.
export function matchesRevision(stored, base) {
  return (stored?.revision ?? null) === base
}

export function resolveRewards(rows, focus, additional) {
  return rows.map(([group, start, end, prize, quantity]) => {
    if (typeof prize === 'string' && /^[sa][0-9]+$/.test(prize)) {
      const id = prize.startsWith('s') ? focus[Number(prize.slice(1)) - 1] : additional[prize]
      prize = 'u' + id
    }
    return [group, start, end, prize, quantity]
  })
}
