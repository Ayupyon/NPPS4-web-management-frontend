// Keep local file names, unconfirmed crops and editor state out of the shared repository.
export function sharedEvent(data) {
  const { k, team, name, focus, multi, noFocus, additional, songs, song_pool_mode, times, rows } = data
  return { k, team, name: name.trim(), focus, multi, noFocus, additional, songs, song_pool_mode, times, rows }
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
