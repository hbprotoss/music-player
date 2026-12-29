export type ArtId = "night" | "dusk" | "tide" | "lime" | "rose" | "mist" | "amber" | "neon";

export const DEFAULT_ART_ID: ArtId = "night";

export interface AvatarPreset {
  id: ArtId;
  label: string;
}

/** 与后端 AVATAR_IDS 保持一致的 8 张预设封面头像 */
export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  { id: "night", label: "夜色" },
  { id: "dusk", label: "黄昏" },
  { id: "tide", label: "潮汐" },
  { id: "lime", label: "青柠" },
  { id: "rose", label: "玫瑰" },
  { id: "mist", label: "雾霭" },
  { id: "amber", label: "琥珀" },
  { id: "neon", label: "霓虹" },
];

export function isAvatarId(value: unknown): value is ArtId {
  return typeof value === "string" && AVATAR_PRESETS.some((p) => p.id === value);
}
