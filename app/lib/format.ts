/** 把秒数格式化为 m:ss */
export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** 把秒数格式化为「1 小时 15 分」/「48 分钟」 */
export function formatTotalDuration(seconds: number): string {
  const minutes = Math.round((Number.isFinite(seconds) ? seconds : 0) / 60);
  if (minutes >= 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
  }
  return `${minutes} 分钟`;
}

/** 按时段问候 */
export function greetingFor(date: Date): string {
  const h = date.getHours();
  if (h < 5) return "夜深了";
  if (h < 11) return "早上好";
  if (h < 13) return "中午好";
  if (h < 18) return "下午好";
  return "晚上好";
}

/** 「12月27日 · 周日」 */
export function dateLabel(date: Date): string {
  const week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][date.getDay()];
  return `${date.getMonth() + 1}月${date.getDate()}日 · ${week}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
