import type { UserRecord } from './users/repo'
import type { NavidromeCredentials } from './auth/navidrome'

export interface AppEnv {
  Variables: {
    user: UserRecord
    sessionToken: string
    navidrome: NavidromeCredentials
  }
}
