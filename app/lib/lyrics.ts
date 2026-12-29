import type { LyricsLine } from "../api/types";

function isFiniteNumber(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** 当前应高亮的歌词行索引：有时间轴按 start，无时间轴按进度均分 */
export function activeLyricIndex(lines: LyricsLine[], position: number, duration: number): number {
  const n = lines.length;
  if (n === 0) return 0;

  const hasStart = lines.some((line) => isFiniteNumber(line.start));
  if (hasStart) {
    let index = 0;
    for (let i = 0; i < n; i++) {
      const start = lines[i].start;
      if (isFiniteNumber(start) && start <= position) index = i;
    }
    return index;
  }

  const ratio = position / Math.max(duration, 0.001);
  return Math.min(n - 1, Math.max(0, Math.floor(ratio * n)));
}

/** 点击某句歌词时的跳转时间（秒） */
export function lyricSeekTime(lines: LyricsLine[], index: number, duration: number): number {
  const n = lines.length;
  if (n === 0) return 0;
  const i = Math.min(Math.max(0, index), n - 1);
  const line = lines[i];
  if (line && isFiniteNumber(line.start)) return line.start;
  if (!(duration > 0)) return 0;
  return ((i + 0.5) / n) * duration;
}
