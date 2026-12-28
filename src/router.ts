import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from '@/views/HomeView.vue'
import LibraryView from '@/views/LibraryView.vue'
import SearchView from '@/views/SearchView.vue'
import CollectionView from '@/views/CollectionView.vue'
import ArtistView from '@/views/ArtistView.vue'
import NowPlayingView from '@/views/NowPlayingView.vue'
import LyricsView from '@/views/LyricsView.vue'
import SplashView from '@/views/SplashView.vue'
import LoginView from '@/views/LoginView.vue'
import ProfileView from '@/views/ProfileView.vue'
import AdminUsersView from '@/views/AdminUsersView.vue'
import { setUnauthorizedHandler } from '@/api/client'
import { isDesktop } from '@/composables/useDesktop'
import { authState, clearAuth, ensureSession } from '@/stores/auth'
import { showToast } from '@/stores/ui'

declare module 'vue-router' {
  interface RouteMeta {
    /** 叠加层深度：0 普通页面，1 正在播放，2 歌词（用于决定切换方向） */
    overlayDepth?: number
    /** 公开路由：无需登录即可访问 */
    public?: boolean
    /** 需要管理员角色 */
    requiresAdmin?: boolean
  }
}

export const router = createRouter({
  // hash 路由：静态托管 / 子路径部署无需服务端重写规则
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/library', name: 'library', component: LibraryView },
    { path: '/search', name: 'search', component: SearchView },
    {
      path: '/playlist/:id', name: 'playlist', component: CollectionView,
      props: (route) => ({ kind: 'playlist', id: String(route.params.id) }),
    },
    {
      path: '/album/:id', name: 'album', component: CollectionView,
      props: (route) => ({ kind: 'album', id: String(route.params.id) }),
    },
    { path: '/artist/:id', name: 'artist', component: ArtistView },
    { path: '/now-playing', name: 'now-playing', component: NowPlayingView, meta: { overlayDepth: 1 } },
    { path: '/lyrics', name: 'lyrics', component: LyricsView, meta: { overlayDepth: 2 } },
    { path: '/splash', name: 'splash', component: SplashView },
    { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
    { path: '/profile', name: 'profile', component: ProfileView },
    { path: '/admin/users', name: 'admin-users', component: AdminUsersView, meta: { requiresAdmin: true } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

/* 冷启动（本次会话首次打开首页）时先展示品牌启动页；深链直接进入目标页 */
let bootChecked = false
router.beforeEach(async (to) => {
  await ensureSession()

  if (to.meta.public) {
    if (authState.user && to.name === 'login') return { name: 'home' }
    return true
  }

  if (!authState.user) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }

  if (to.meta.requiresAdmin) {
    if (authState.user.role !== 'admin') return { name: 'home' }
    // 所有账号管理功能只在 PC 端开放
    if (!isDesktop.value) {
      showToast('账号管理功能请在电脑端使用')
      return { name: 'home' }
    }
  }

  if (!bootChecked) {
    bootChecked = true
    let started = false
    try {
      started = sessionStorage.getItem('shiyin-session-started') === '1'
    } catch {
      /* 忽略 */
    }
    if (!started && to.name === 'home') return { name: 'splash' }
  }
  return true
})

/* 任意接口返回 401 时清除登录态并跳转登录页（已在登录页则避免循环） */
setUnauthorizedHandler(() => {
  clearAuth()
  const current = router.currentRoute.value
  // 首次导航（START_LOCATION）尚无匹配路由，交给守卫携带完整 redirect 重定向，避免竞态
  if (current.matched.length > 0 && current.name !== 'login') {
    void router.replace({ name: 'login', query: { redirect: current.fullPath } })
  }
})
