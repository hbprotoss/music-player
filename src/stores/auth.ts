import { computed, reactive } from 'vue'
import { ApiError } from '../api/client'
import {
  fetchSession,
  login as loginApi,
  logout as logoutApi,
  updateMe,
  type ApiUser,
  type ProfilePatch,
} from '../api/auth'
import { readJSON, writeJSON } from '../lib/storage'

const LAST_USER_KEY = 'shiyin-last-user'

export const authState = reactive({
  user: null as ApiUser | null,
  initialized: false,
  loading: false,
  offline: false,
})

export const isAdmin = computed(() => authState.user?.role === 'admin')

export function setUser(user: ApiUser): void {
  authState.user = user
  writeJSON(LAST_USER_KEY, user)
}

export function clearAuth(): void {
  authState.user = null
  authState.offline = false
  try {
    localStorage.removeItem(LAST_USER_KEY)
  } catch {
    /* 忽略 */
  }
}

export async function ensureSession(opts: { force?: boolean } = {}): Promise<void> {
  if (authState.initialized && !opts.force) return

  authState.loading = true
  try {
    const user = await fetchSession()
    setUser(user)
    authState.offline = false
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      clearAuth()
    } else if (!(error instanceof ApiError)) {
      const cached = readJSON<ApiUser | null>(LAST_USER_KEY, null)
      if (cached && typeof cached === 'object') {
        authState.user = cached
        authState.offline = true
      }
    }
  } finally {
    authState.loading = false
    authState.initialized = true
  }
}

export async function login(
  username: string,
  password: string,
  remember: boolean,
): Promise<void> {
  authState.loading = true
  try {
    const user = await loginApi(username, password, remember)
    authState.offline = false
    setUser(user)
  } finally {
    authState.loading = false
  }
}

export async function logout(): Promise<void> {
  try {
    await logoutApi()
  } finally {
    clearAuth()
  }
}

export async function updateProfile(patch: ProfilePatch): Promise<void> {
  const user = await updateMe(patch)
  authState.offline = false
  setUser(user)
}
