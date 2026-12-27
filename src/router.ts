import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from '@/views/HomeView.vue'
import LibraryView from '@/views/LibraryView.vue'
import SearchView from '@/views/SearchView.vue'
import CollectionView from '@/views/CollectionView.vue'
import NowPlayingView from '@/views/NowPlayingView.vue'
import LyricsView from '@/views/LyricsView.vue'
import SplashView from '@/views/SplashView.vue'

declare module 'vue-router' {
  interface RouteMeta {
    /** 叠加层深度：0 普通页面，1 正在播放，2 歌词（用于决定切换方向） */
    overlayDepth?: number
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
    { path: '/now-playing', name: 'now-playing', component: NowPlayingView, meta: { overlayDepth: 1 } },
    { path: '/lyrics', name: 'lyrics', component: LyricsView, meta: { overlayDepth: 2 } },
    { path: '/splash', name: 'splash', component: SplashView },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

/* 冷启动（本次会话首次打开首页）时先展示品牌启动页；深链直接进入目标页 */
let bootChecked = false
router.beforeEach((to) => {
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
