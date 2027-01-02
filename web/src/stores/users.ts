/* ==========================================================================
   拾音 SHIYIN · 成员账号仓库
   账号管理 / Navidrome 绑定 / 概览共用同一份成员列表，避免各页面重复请求
   ========================================================================== */
import { reactive } from 'vue'
import { ApiError } from '@/api/client'
import { listUsers, type ApiUser } from '@/api/auth'
import { authState, setUser } from './auth'
import { showToast } from './ui'

export const usersState = reactive({
  users: [] as ApiUser[],
  loading: false,
  loaded: false,
  error: '',
})

export function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : '无法连接服务器，请稍后重试'
}

export async function loadUsers(): Promise<void> {
  usersState.loading = true
  usersState.error = ''
  try {
    usersState.users = await listUsers()
    usersState.loaded = true
  } catch (err) {
    usersState.error = errorMessage(err)
    showToast(usersState.error)
  } finally {
    usersState.loading = false
  }
}

/** 首次进入管理页面时加载；已加载过则直接复用缓存 */
export async function ensureUsers(): Promise<void> {
  if (usersState.loaded || usersState.loading) return
  await loadUsers()
}

export function replaceUser(updated: ApiUser): void {
  const idx = usersState.users.findIndex((u) => u.id === updated.id)
  if (idx >= 0) usersState.users[idx] = updated
  if (updated.id === authState.user?.id) setUser(updated)
}
