import { useRouter } from 'vue-router'

/** 应用内是否还有上一层历史（直接打开的深链没有，用 fallback 兜底） */
function hasInAppHistory(): boolean {
  const state = window.history.state as Record<string, unknown> | null
  return Boolean(state && typeof state.back === 'string' && state.back.length > 0)
}

/** 关闭叠加层 / 二级页：有历史就后退，否则回到 fallback */
export function useOverlay(fallback = '/') {
  const router = useRouter()
  function close(): void {
    if (hasInAppHistory()) router.back()
    else void router.replace(fallback)
  }
  return { close }
}
