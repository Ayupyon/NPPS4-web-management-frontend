import { defineStore } from 'pinia'
import { getOverlayStatus, type OverlayStatus } from '../api/overlays'

let sequence = 0
export const useOverlayStore = defineStore('overlays', {
  state: () => ({ status: null as OverlayStatus | null, error: '', loading: false }),
  actions: {
    async refresh() {
      const id = ++sequence
      this.loading = true
      try {
        const status = await getOverlayStatus()
        if (id !== sequence) return
        this.status = status
        this.error = ''
      } catch (error) {
        if (id !== sequence) return
        this.error = error instanceof Error ? error.message : '无法读取覆盖状态'
      } finally {
        if (id === sequence) this.loading = false
      }
    },
    clear() { sequence++; this.status = null; this.error = ''; this.loading = false },
  },
})
