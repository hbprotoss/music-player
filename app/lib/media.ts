import type { Track } from "../api/types";

const LOSSLESS_SUFFIXES = new Set(["flac", "wav", "alac", "aiff", "aif", "ape", "dsf", "dff"]);

/** 音质徽标：FLAC · 无损 / MP3 · 320k / 音频 */
export function formatLabel(track: Pick<Track, "suffix" | "bitRate" | "contentType">): string {
  const rawSuffix = track.suffix?.trim() ?? "";
  let label = rawSuffix ? rawSuffix.toUpperCase() : "";
  if (!label && track.contentType) {
    const mime = track.contentType.split(";", 1)[0]?.trim() ?? "";
    const subtype = mime.includes("/") ? mime.slice(mime.indexOf("/") + 1) : mime;
    if (subtype && subtype !== "*") label = subtype.toUpperCase();
  }
  if (!label) return "音频";
  if (LOSSLESS_SUFFIXES.has(label.toLowerCase())) return `${label} · 无损`;
  const bitRate = track.bitRate;
  if (typeof bitRate === "number" && Number.isFinite(bitRate) && bitRate > 0) {
    // Navidrome/OpenSubsonic 的 bitRate 单位为 kbps；兼容部分上游返回的 bps
    const kbps = bitRate >= 10000 ? bitRate / 1000 : bitRate;
    return `${label} · ${Math.round(kbps)}k`;
  }
  return label;
}
