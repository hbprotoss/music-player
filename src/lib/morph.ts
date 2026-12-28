/**
 * 「正在播放 → 歌词」页面切换的共享元素过渡（FLIP）：
 * 在跳转前记录正在播放页各元素的几何位置，歌词页挂载后让对应元素从旧位置
 * 平滑过渡到版面中的新位置。
 */

interface RectSnapshot {
  left: number
  top: number
  width: number
  height: number
  radius: number
}

interface PairSnapshot {
  to: string
  mode: 'morph' | 'fade'
  duration: number
  from: RectSnapshot
}

interface MorphSnapshot {
  kind: 'forward' | 'back'
  desktop: boolean
  pairs: PairSnapshot[]
}

interface PairDef {
  from: string
  to: string
  mode?: 'morph' | 'fade'
  duration?: number
}

interface ExtraDef {
  selector: string
  dx?: number
  dy?: number
  delay?: number
  duration?: number
  fadeOnly?: boolean
}

const MOBILE_PAIRS: PairDef[] = [
  { from: '.np-head', to: '.np-head', duration: 360 },
  { from: '.np-cover .cover', to: '.ly-chip .cover', duration: 560 },
  { from: '.np-info > div', to: '.ly-chip-text', duration: 500 },
  { from: '.np-wave', to: '.ly-bottom .wave', duration: 460 },
  { from: '.np-controls', to: '.ly-controls', duration: 460 },
]

const DESKTOP_PAIRS: PairDef[] = [
  { from: '.np-head', to: '.di-top', duration: 380 },
  { from: '.np-cover .cover', to: '.di-cover .cover', duration: 580 },
  { from: '.np-cover .disc', to: '.di-cover .disc', duration: 580 },
  { from: '.np-info > div', to: '.di-info', duration: 520 },
  { from: '.np-wave', to: '.di-wave', duration: 480 },
  { from: '.np-controls', to: '.di-controls', duration: 480 },
  { from: '.np-utils', to: '.di-utils', mode: 'fade', duration: 420 },
]

const MOBILE_EXTRAS: ExtraDef[] = [
  { selector: '.lyrics', dy: 18, delay: 110, duration: 460 },
]

const DESKTOP_EXTRAS: ExtraDef[] = [
  { selector: '.di-lyrics', dx: 26, delay: 100, duration: 480 },
]

const MOBILE_BACK_EXTRAS: ExtraDef[] = [
  { selector: '.np-utils', dy: 10, delay: 140, duration: 360 },
  { selector: '.np-cover .disc', fadeOnly: true, delay: 120, duration: 360 },
]

const DESKTOP_BACK_EXTRAS: ExtraDef[] = []

const EASE_OUT = 'cubic-bezier(.22, 1, .36, 1)'
const EASE_SOFT = 'cubic-bezier(.22, .8, .24, 1)'

let pending: MorphSnapshot | null = null

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/**
 * 测量元素未旋转的布局盒（相对页面根节点）。
 * 黑胶唱片持续自转，getBoundingClientRect 会得到旋转后膨胀的外接矩形，
 * 改用外接矩形中心 + offsetWidth/Height 还原其真实布局尺寸。
 */
function measureBox(el: HTMLElement, rootRect: DOMRect): RectSnapshot {
  const rect = el.getBoundingClientRect()
  const spinning = el.classList.contains('disc')
  const width = spinning ? el.offsetWidth : rect.width
  const height = spinning ? el.offsetHeight : rect.height
  const left = rect.left + rect.width / 2 - width / 2
  const top = rect.top + rect.height / 2 - height / 2
  return {
    left: left - rootRect.left,
    top: top - rootRect.top,
    width,
    height,
    radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0,
  }
}

function capture(root: HTMLElement, desktop: boolean, kind: 'forward' | 'back'): void {
  const defs = desktop ? DESKTOP_PAIRS : MOBILE_PAIRS
  const rootRect = root.getBoundingClientRect()
  const pairs: PairSnapshot[] = []
  for (const def of defs) {
    const fromSel = kind === 'forward' ? def.from : def.to
    const toSel = kind === 'forward' ? def.to : def.from
    const el = root.querySelector<HTMLElement>(fromSel)
    if (!el) continue
    const from = measureBox(el, rootRect)
    if (!from.width || !from.height) continue
    // 记录相对页面根节点的坐标：切换瞬间新旧页面可能同时处于文档流中，
    // 用绝对视口坐标会受页面纵向错位影响。
    pairs.push({
      to: toSel,
      mode: def.mode ?? 'morph',
      duration: def.duration ?? 480,
      from,
    })
  }
  pending = pairs.length ? { kind, desktop, pairs } : null
}

/** 在离开正在播放页、进入歌词页之前调用：记录各元素当前在视口中的位置 */
export function captureLyricsMorph(root: HTMLElement, desktop: boolean): void {
  capture(root, desktop, 'forward')
}

/** 在离开歌词页、返回正在播放页之前调用：记录歌词页各元素当前位置 */
export function captureLyricsReturnMorph(root: HTMLElement, desktop: boolean): void {
  capture(root, desktop, 'back')
}

function animateExtra(el: HTMLElement, def: ExtraDef): void {
  const keyframes: Keyframe[] = def.fadeOnly
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [
        { opacity: 0, transform: `translate(${def.dx ?? 0}px, ${def.dy ?? 0}px)` },
        { opacity: 1, transform: 'none' },
      ]
  el.animate(
    keyframes,
    {
      duration: def.duration ?? 440,
      delay: def.delay ?? 0,
      easing: EASE_SOFT,
      fill: 'backwards',
    },
  )
}

function animateMorph(el: HTMLElement, pair: PairSnapshot, rootRect: DOMRect): void {
  const to = measureBox(el, rootRect)
  if (!to.width || !to.height) return
  const { from } = pair

  if (pair.mode === 'fade') {
    el.animate(
      [
        { opacity: 0, transform: 'translateY(10px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: pair.duration, delay: 80, easing: EASE_SOFT, fill: 'backwards' },
    )
    return
  }

  const sx = from.width / to.width
  const sy = from.height / to.height
  const dx = from.left + from.width / 2 - (to.left + to.width / 2)
  const dy = from.top + from.height / 2 - (to.top + to.height / 2)
  const startTransform = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`

  // 黑胶唱片自身有 rotate 自转动画：用独立的 translate / scale 属性做 FLIP，
  // 与 transform 上的自转叠加，避免切换期间记录/覆盖旋转矩阵。
  if (el.classList.contains('disc')) {
    el.animate(
      [
        { translate: `${dx}px ${dy}px`, scale: `${sx} ${sy}` },
        { translate: '0 0', scale: '1 1' },
      ],
      { duration: pair.duration, easing: EASE_OUT, fill: 'backwards' },
    )
    return
  }

  const keyframes: Keyframe[] = [{ transform: startTransform }, { transform: 'none' }]

  // 封面的圆角也会被 scale 拉伸，按比例还原起始圆角，避免动画一开始过于圆润
  if (el.classList.contains('cover') && from.radius > 0) {
    const endRadius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0
    const avgScale = (sx + sy) / 2
    if (avgScale > 0) {
      const startRadius = from.radius / avgScale
      keyframes[0].borderRadius = `${startRadius}px`
      keyframes[1].borderRadius = `${endRadius}px`
    }
  }

  el.animate(keyframes, {
    duration: pair.duration,
    easing: EASE_OUT,
    fill: 'backwards',
  })
}

function consume(root: HTMLElement): void {
  const snapshot = pending
  pending = null
  if (!snapshot || prefersReducedMotion()) return

  const rootRect = root.getBoundingClientRect()
  for (const pair of snapshot.pairs) {
    const el = root.querySelector<HTMLElement>(pair.to)
    if (el) animateMorph(el, pair, rootRect)
  }

  const extras =
    snapshot.kind === 'back'
      ? snapshot.desktop ? DESKTOP_BACK_EXTRAS : MOBILE_BACK_EXTRAS
      : snapshot.desktop ? DESKTOP_EXTRAS : MOBILE_EXTRAS
  for (const def of extras) {
    const el = root.querySelector<HTMLElement>(def.selector)
    if (el) animateExtra(el, def)
  }

  // 背景环境光淡入，让整页切换更连贯
  const ambient = root.querySelector<HTMLElement>('.ambient')
  if (ambient) {
    ambient.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 460,
      easing: EASE_SOFT,
      fill: 'backwards',
    })
  }
}

/** 在歌词页挂载后（首次绘制前）调用：让对应元素从记录的位置过渡到自身版面位置 */
export function consumeLyricsMorph(root: HTMLElement): void {
  consume(root)
}

/** 在正在播放页挂载后（首次绘制前）调用：歌词页元素平滑回到正在播放页版面位置 */
export function consumeNowPlayingMorph(root: HTMLElement): void {
  consume(root)
}

/** 清除未消费的快照（例如跳转被取消） */
export function clearLyricsMorph(): void {
  pending = null
}
