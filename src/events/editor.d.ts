import type { EventCatalog } from '../api/events'
import type * as api from '../api/events'

export interface EventMemberCard {
  id: number
  no: number
  who: number
  zhName: string
  zhTitle: string
  rarity: string
  color: string
  team: string
  name: string
  title: string
  sub: string
  kind: number
  avatar: string
}

export interface EventMemberService {
  peopleCount: number
  ensureCards: (ids: number[]) => Promise<EventMemberCard[]>
  getCard: (id: number) => EventMemberCard | undefined
  previewUrl: (path: string, variant?: 'thumb' | 'medium' | 'card' | 'full') => string
}

export function mountEditor(
  root: HTMLElement,
  snapshot: EventCatalog,
  members: EventMemberService,
  downloads: Record<string, string>,
  service: typeof api,
  cover: (path: string) => string,
  showMembers: (
    ids: number[] | null,
    group?: string,
    preview?: number,
    rarity?: string,
    slotLabel?: string,
  ) => void | Promise<void>,
): (id: number) => void
