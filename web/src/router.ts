import { createRouter, createWebHashHistory } from 'vue-router'
import LoginView from '@/views/LoginView.vue'
import AdminLayout from '@/views/admin/AdminLayout.vue'
import AdminOverviewView from '@/views/admin/AdminOverviewView.vue'
import AdminUsersView from '@/views/admin/AdminUsersView.vue'
import AdminNavidromeView from '@/views/admin/AdminNavidromeView.vue'
import { setUnauthorizedHandler } from '@/api/client'
import { authState, clearAuth, ensureSession } from '@/stores/auth'

declare module 'vue-router' {
  interface RouteMeta {
    /** 公开路由：无需登录即可访问 */
    public?: boolean
    /** 顶栏显示的后台页面标题 */
    title?: string
  }
}

export const router = createRouter({
  // hash 路由：静态托管 / 子路径部署无需服务端重写规则
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: { name: 'admin-users' } },
    { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
    {
      path: '/admin',
      component: AdminLayout,
      redirect: { name: 'admin-users' },
      children: [
        {
          path: 'overview',
          name: 'admin-overview',
          component: AdminOverviewView,
          meta: { title: '概览' },
        },
        {
          path: 'users',
          name: 'admin-users',
          component: AdminUsersView,
          meta: { title: '家人账号管理' },
        },
        {
          path: 'navidrome',
          name: 'admin-navidrome',
          component: AdminNavidromeView,
          meta: { title: 'Navidrome 绑定' },
        },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: { name: 'admin-users' } },
  ],
})

router.beforeEach(async (to) => {
  await ensureSession()

  // 账号管理后台只对管理员开放：非管理员会话直接清除
  if (authState.user && authState.user.role !== 'admin') {
    clearAuth()
  }

  if (to.meta.public) {
    if (authState.user && to.name === 'login') return { name: 'admin-users' }
    return true
  }

  if (!authState.user) {
    return { name: 'login', query: { redirect: to.fullPath } }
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
