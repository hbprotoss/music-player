/** 把秒数格式化为 m:ss */
export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/**
 * 时间为 m:ss 的标签预留的固定宽度（px）：按该时长下可能出现的最长文案预留，
 * 让标签宽度不随进度文字（0:00 → 0:54、9:59 → 10:00）变化而挤压相邻的进度条。
 */
export function timeLabelWidth(maxSeconds: number, fontSize = 14): number {
  const chars = formatTime(maxSeconds).length;
  // Instrument Serif 最宽的数字 0 为 0.46em，冒号更窄；回退字体约 0.56em，按 0.62em 留余量
  return Math.ceil(chars * fontSize * 0.62);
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
