import { difficultyCode, difficultyLabel, type SpecialEntry } from './api/songs'

export function entryTitle(e: SpecialEntry): string {
  return e.name || e.name_en || `曲目 ${e.live_track_id}`
}

export function entryDifficulty(e: SpecialEntry): string {
  return `${difficultyCode(e.difficulty)} ${difficultyLabel(e.difficulty)}`
}

export function entryMatches(e: SpecialEntry, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const hay = [
    e.name,
    e.name_en,
    difficultyCode(e.difficulty),
    difficultyLabel(e.difficulty),
    String(e.live_difficulty_id),
    String(e.live_track_id),
  ]
  return hay.some((x) => (x ?? '').toLowerCase().includes(q))
}

export function difficultyTagClass(v: number): string {
  switch (v) {
    case 1:
      return 'is-success'
    case 2:
      return 'is-info'
    case 3:
      return 'is-warning'
    case 4:
      return 'is-danger'
    case 5:
      return 'is-dark'
    case 6:
      return 'is-link'
    default:
      return 'is-light'
  }
}
