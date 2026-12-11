import type { GoalRewards, LiveNote, RewardTemplate, Track, TrackEntry, TrackSetting, ValidateBeatmapResponse } from '../api/songs'
import { MARATHON_LP_COSTS } from '../api/songs'

/** Entry as edited in the UI: client-only stable id + "newly added" marker (both stripped before saving). */
export type EditEntry = TrackEntry & { _uid: string; _new?: boolean }
/** Setting as edited in the UI: the saved shape plus client-only keys. */
export type EditSetting = Omit<TrackSetting, 'entries'> & { _uid: string; _new?: boolean; entries: EditEntry[] }
export type EditTrack = Omit<Track, 'settings'> & { settings: EditSetting[] }

export interface SettingUi {
  /** Beatmap notes currently attached to the setting (loaded from server or picked from a local file). */
  notes: LiveNote[] | null
  /** True when `notes` came from a local file and must be uploaded on save. */
  chartDirty: boolean
  loadingChart: boolean
  validating: boolean
  chartError: string
  result: ValidateBeatmapResponse | null
  /** Name of the locally picked file (display only). */
  pickedName: string
  /** True once an automatic load has been attempted for this setting. */
  autoLoaded: boolean
}

export function newSettingUi(): SettingUi {
  return { notes: null, chartDirty: false, loadingChart: false, validating: false, chartError: '', result: null, pickedName: '', autoLoaded: false }
}

let uidSeq = 0
export function nextUid(prefix = 's'): string {
  uidSeq += 1
  return `${prefix}${uidSeq}`
}

export const STANDARD_GOAL_NAME = /^goal-\d+-rank-\d+$/

export function defaultGoalRewards(templates: RewardTemplate[]): GoalRewards {
  const names = templates
    .map((t) => t.name)
    .filter((n) => STANDARD_GOAL_NAME.test(n))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  return names.map((template) => ({ template, overrides: {} }))
}

export function defaultEntry(mode: 'normal' | 'special', settingId: number | null, templates: RewardTemplate[]): EditEntry {
  return {
    _uid: nextUid('e'),
    _new: true,
    mode,
    live_difficulty_id: null,
    live_setting_id: settingId,
    enabled: true,
    capital_type: 1,
    capital_value: mode === 'normal' ? 5 : 25,
    default_unlocked_flag: 0,
    c_rank_complete: 1,
    b_rank_complete: 5,
    a_rank_complete: 10,
    s_rank_complete: 20,
    exclude_clear_count_flag: 0,
    exclude_effort_point_flag: 0,
    exclude_live_bonus_flag: 0,
    goal_rewards: defaultGoalRewards(templates),
  }
}

export function isStandardLp(entry: Pick<TrackEntry, 'capital_type' | 'capital_value'>): boolean {
  return entry.capital_type === 1 && MARATHON_LP_COSTS.includes(entry.capital_value)
}

export function blankTrack(): EditTrack {
  return {
    live_track_id: null,
    origin: 'custom',
    enabled: true,
    archived: false,
    name: '',
    name_en: null,
    name_kana: '',
    name_kana_en: null,
    member_category: 1,
    member_tag_id: 1,
    unit_type_id: null,
    live_time: 0,
    title_asset: null,
    title_asset_en: null,
    sound_asset: null,
    asset_overrides: {},
    settings: [],
  }
}

export function blankSetting(difficulty: number, template?: EditSetting): EditSetting {
  return {
    _uid: nextUid(),
    _new: true,
    live_setting_id: null,
    live_track_id: template?.live_track_id ?? null,
    difficulty,
    stage_level: Math.min(12, Math.max(1, difficulty * 2)),
    attribute_icon_id: template?.attribute_icon_id ?? 1,
    live_icon_asset: template?.live_icon_asset ?? null,
    live_icon_asset_en: null,
    asset_movie_id: null,
    asset_background_id: template?.asset_background_id ?? 1,
    notes_setting_asset: null,
    notes_setting_asset_en: null,
    c_rank_score: 10000,
    b_rank_score: 15000,
    a_rank_score: 20000,
    s_rank_score: 25000,
    c_rank_combo: 0,
    b_rank_combo: 0,
    a_rank_combo: 0,
    s_rank_combo: 0,
    ac_flag: 0,
    swing_flag: 0,
    lane_count: 9,
    entries: [],
  }
}

export function toEditTrack(track: Track): EditTrack {
  const clone = JSON.parse(JSON.stringify(track)) as Track
  return {
    ...clone,
    asset_overrides: clone.asset_overrides ?? {},
    settings: (clone.settings ?? []).map((s) => ({
      ...s,
      missing_beatmaps: s.missing_beatmaps ?? [],
      _uid: nextUid(),
      entries: (s.entries ?? []).map((e) => ({
        ...e,
        // The backend only accepts an array; tolerate any legacy object shape from older responses.
        goal_rewards: Array.isArray(e.goal_rewards) ? e.goal_rewards : [],
        _uid: nextUid('e'),
      })),
    })),
  }
}

/** Strip client-only keys and return a plain Track suitable for the API. */
export function toApiTrack(track: EditTrack): Track {
  const clone = JSON.parse(JSON.stringify(track)) as EditTrack
  return {
    ...clone,
    settings: clone.settings.map((s) => {
      const { _uid, _new, entries, ...rest } = s
      void _uid
      void _new
      return {
        ...rest,
        entries: entries.map((e) => {
          const { _uid: eu, _new: en, ...er } = e
          void eu
          void en
          return er
        }),
      }
    }),
  }
}
