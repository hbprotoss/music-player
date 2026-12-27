export interface LoginRateLimiterOptions {
  maxFailures: number
  windowMs: number
  now?: () => number
}

export interface RateLimitCheckResult {
  blocked: boolean
  retryAfterSeconds?: number
}

interface RateLimitEntry {
  count: number
  resetAt: number
}

export class LoginRateLimiter {
  private readonly maxFailures: number
  private readonly windowMs: number
  private readonly now: () => number
  private readonly entries = new Map<string, RateLimitEntry>()

  constructor(options: LoginRateLimiterOptions) {
    this.maxFailures = options.maxFailures
    this.windowMs = options.windowMs
    this.now = options.now ?? Date.now
  }

  check(key: string): RateLimitCheckResult {
    const entry = this.entries.get(key)
    if (!entry) return { blocked: false }
    const now = this.now()
    if (now >= entry.resetAt) {
      this.entries.delete(key)
      return { blocked: false }
    }
    if (entry.count >= this.maxFailures) {
      return {
        blocked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
      }
    }
    return { blocked: false }
  }

  recordFailure(key: string): void {
    const now = this.now()
    this.pruneExpired(now)
    const entry = this.entries.get(key)
    if (!entry || now >= entry.resetAt) {
      this.entries.set(key, { count: 1, resetAt: now + this.windowMs })
      return
    }
    entry.count += 1
  }

  attempt(key: string): RateLimitCheckResult {
    const now = this.now()
    this.pruneExpired(now)
    const entry = this.entries.get(key)
    if (!entry || now >= entry.resetAt) {
      this.entries.set(key, { count: 1, resetAt: now + this.windowMs })
      return { blocked: false }
    }
    if (entry.count >= this.maxFailures) {
      return {
        blocked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
      }
    }
    entry.count += 1
    return { blocked: false }
  }

  reset(key: string): void {
    this.entries.delete(key)
  }

  private pruneExpired(now: number): void {
    for (const [key, entry] of this.entries) {
      if (now >= entry.resetAt) this.entries.delete(key)
    }
  }
}
