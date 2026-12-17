import type { EventCatalog } from '../api/events'
import type * as api from '../api/events'
import type { Catalog } from '../members/catalog'

export function mountEditor(root: HTMLElement, snapshot: EventCatalog, catalog: Catalog,
  items: Awaited<ReturnType<typeof api.loadItems>>, downloads: Record<string, string>, service: typeof api,
  cover: (path: string) => string, showMembers: (ids: number[] | null, team?: string, preview?: number) => void,
): (id: number) => void
