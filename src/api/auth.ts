import { apiFetch } from './client'
import type {
  ApiUser,
  CreateUserInput,
  NavidromeBindingInput,
  ProfilePatch,
  UpdateUserPatch,
  UserRole,
} from './types'

export type {
  ApiUser,
  CreateUserInput,
  NavidromeBindingInput,
  ProfilePatch,
  UpdateUserPatch,
  UserRole,
}

export async function login(
  username: string,
  password: string,
  remember = false,
): Promise<ApiUser> {
  const data = await apiFetch<{ user: ApiUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password, remember }),
  })
  return data.user
}

export async function logout(): Promise<void> {
  await apiFetch<void>('/api/auth/logout', { method: 'POST' })
}

export async function fetchSession(): Promise<ApiUser> {
  const data = await apiFetch<{ user: ApiUser }>('/api/auth/session')
  return data.user
}

export async function updateMe(patch: ProfilePatch): Promise<ApiUser> {
  const data = await apiFetch<{ user: ApiUser }>('/api/me', {
    method: 'PUT',
    body: JSON.stringify(patch),
  })
  return data.user
}

export async function listUsers(): Promise<ApiUser[]> {
  const data = await apiFetch<{ users: ApiUser[] }>('/api/admin/users')
  return data.users
}

export async function createUser(input: CreateUserInput): Promise<ApiUser> {
  const data = await apiFetch<{ user: ApiUser }>('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return data.user
}

export async function updateUser(id: number, patch: UpdateUserPatch): Promise<ApiUser> {
  const data = await apiFetch<{ user: ApiUser }>(`/api/admin/users/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
  return data.user
}

export async function bindNavidrome(
  id: number,
  input: NavidromeBindingInput,
): Promise<ApiUser> {
  const data = await apiFetch<{ user: ApiUser }>(`/api/admin/users/${id}/navidrome`, {
    method: 'PUT',
    body: JSON.stringify(input),
  })
  return data.user
}

export async function unbindNavidrome(id: number): Promise<ApiUser> {
  const data = await apiFetch<{ user: ApiUser }>(`/api/admin/users/${id}/navidrome`, {
    method: 'DELETE',
  })
  return data.user
}
