import type { LayoutAnimationAnimation } from "nsh";

/** 共享元素过渡曲线：与 Web 端 morph.ts 的 EASE_OUT 一致 */
const MORPH_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function morphTransition(duration: number): LayoutAnimationAnimation {
  return { type: "bezier", duration, bezier: MORPH_EASE };
}
