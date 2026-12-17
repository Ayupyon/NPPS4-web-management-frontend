import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '../stores/auth'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', redirect: '/monitor' },
    { path: '/login', name: 'login', component: () => import('../views/LoginView.vue') },
    { path: '/monitor', name: 'monitor', component: () => import('../views/MonitorView.vue'), meta: { requiresAuth: true } },
    { path: '/events', name: 'events', component: () => import('../views/EventsView.vue'), meta: { requiresAuth: true } },
    { path: '/songs', name: 'songs', component: () => import('../views/SongsListView.vue'), meta: { requiresAuth: true } },
    { path: '/songs/new', name: 'song-new', component: () => import('../views/SongEditorView.vue'), meta: { requiresAuth: true } },
    { path: '/songs/:trackId(\\d+)', name: 'song-edit', component: () => import('../views/SongEditorView.vue'), meta: { requiresAuth: true } },
    { path: '/items', name: 'items', component: () => import('../views/ItemsListView.vue'), meta: { requiresAuth: true } },
    { path: '/items/new/:kind(general|recovery)', name: 'item-new', component: () => import('../views/ItemEditorView.vue'), meta: { requiresAuth: true } },
    { path: '/items/:kind(general|recovery)/:itemId(\\d+)', name: 'item-edit', component: () => import('../views/ItemEditorView.vue'), meta: { requiresAuth: true } },
    {
      path: '/members',
      component: () => import('../views/MembersListView.vue'),
      meta: { requiresAuth: true },
      children: [
        { path: '', name: 'members', component: () => import('../members/MemberWorkspace.vue') },
        { path: 'custom/new', name: 'custom-new', component: () => import('../views/MemberEditorView.vue') },
        { path: 'custom/:customId(\\d+)/edit', name: 'custom-edit', component: () => import('../views/MemberEditorView.vue') },
        { path: ':unitId(\\d+)/edit', name: 'member-edit', component: () => import('../views/MemberEditorView.vue') },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/monitor' },
  ],
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  if (!auth.checked) await auth.fetchMe()
  if (to.meta.requiresAuth && !auth.authenticated) return { path: '/login' }
  if (to.path === '/login' && auth.authenticated) return { path: '/monitor' }
  return true
})

export default router
