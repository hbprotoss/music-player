/* ==========================================================================
   拾音 SHIYIN · 搜索历史（本地存储）
   ========================================================================== */
import { ref } from 'vue'
import { defaultRecentSearches } from '@/data/catalog'
import { isStringArray, readJSON, writeJSON } from '@/lib/storage'

const KEY = 'shiyin-recent-search'
const MAX_ITEMS = 8

const stored = readJSON<unknown>(KEY, null)
export const recentSearches = ref<string[]>(
  isStringArray(stored) ? stored.filter((s) => s.trim()).slice(0, MAX_ITEMS) : defaultRecentSearches.slice(),
)

export function addRecentSearch(raw: string): void {
  const q = raw.trim()
  if (!q) return
  const next = recentSearches.value.filter((s) => s.toLowerCase() !== q.toLowerCase())
  next.unshift(q)
  recentSearches.value = next.slice(0, MAX_ITEMS)
  writeJSON(KEY, recentSearches.value)
}

export function clearRecentSearches(): void {
  recentSearches.value = []
  writeJSON(KEY, recentSearches.value)
}
