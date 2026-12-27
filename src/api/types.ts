export type UserRole = 'admin' | 'member'

export interface ApiUser {
  id: number
  username: string
  displayName: string
  role: UserRole
  active: boolean
  avatar: string
  hasNavidromeBinding: boolean
  navidromeUsername: string | null
  createdAt: number
}

export interface ProfilePatch {
  displayName?: string
  avatar?: string
}

export interface CreateUserInput {
  username: string
  displayName?: string
  password: string
}

export interface UpdateUserPatch {
  displayName?: string
  active?: boolean
  password?: string
}

export interface NavidromeBindingInput {
  username: string
  apiKey: string
}
