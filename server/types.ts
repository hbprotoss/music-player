import type { UserRecord } from './users/repo'

export interface AppEnv {
  Variables: {
    user: UserRecord
    sessionToken: string
  }
}
