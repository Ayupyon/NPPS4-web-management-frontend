import { defineStore } from 'pinia'
import { request, setUnauthorizedHandler } from '../api/client'
import router from '../router'
import { useOverlayStore } from './overlays'

interface AuthState { authenticated: boolean; expires_at?: number }

export const useAuthStore = defineStore('auth', {
  state: () => ({ authenticated: false, expiresAt: null as number | null, checked: false }),
  actions: {
    async fetchMe() {
      try {
        const r = await request<AuthState>('/api/v1/auth/me', { skipAuthRedirect: true })
        this.authenticated = r.authenticated
        this.expiresAt = r.expires_at ?? null
      } catch {
        this.clear()
      } finally {
        this.checked = true
      }
    },
    async login(password: string) {
      const r = await request<AuthState>('/api/v1/auth/login', {
        method: 'POST',
        body: { password },
        skipAuthRedirect: true,
      })
      this.authenticated = r.authenticated
      this.expiresAt = r.expires_at ?? null
      this.checked = true
    },
    async logout() {
      try {
        await request('/api/v1/auth/logout', { method: 'POST', skipAuthRedirect: true })
      } catch {
        /* ignore */
      }
      this.clear()
      await router.replace('/login')
    },
    clear() {
      useOverlayStore().clear()
      this.authenticated = false
      this.expiresAt = null
    },
    handleUnauthorized() {
      this.clear()
      this.checked = true
      if (router.currentRoute.value.path !== '/login') void router.replace('/login')
    },
  },
})

export function installAuthInterceptor() {
  setUnauthorizedHandler(() => useAuthStore().handleUnauthorized())
}
