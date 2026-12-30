/* ==========================================================================
   拾音 SHIYIN · 设计令牌（NSH 版）
   深色「夜幕 Nightfall」/ 浅色「晨雾 Morning Mist」两套调色板，
   跟随 colorScheme()（由 setColorScheme 跟随用户偏好）。
   所有取色函数都必须在 JSX 表达式里调用（调用即响应式绑定）。
   ========================================================================== */
import { colorScheme, computed, setColorScheme, signal, Storage } from "nsh";
import Manrope from "./assets/fonts/manrope-latin-wght-normal.woff2";
import InstrumentSerif from "./assets/fonts/instrument-serif-latin-400-normal.woff2";
import "./assets/fonts/instrument-serif-latin-400-italic.woff2";

export type ThemePreference = "system" | "light" | "dark";

export const THEME_KEY = "shiyin-theme";

export const FONT_SANS = `${Manrope}, "Noto Sans SC", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", system-ui, sans-serif`;
export const FONT_SERIF = `"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", serif`;
export const FONT_LATIN = `${InstrumentSerif}, "Noto Serif SC", Georgia, serif`;

export const EASE = "cubic-bezier(0.22, 0.8, 0.24, 1)";

/** 叠在封面上的玻璃徽标始终用奶油白字色 */
export const ON_COVER = "#F5EFE4";

export interface Palette {
  isLight: boolean;
  bg0: string;
  bg1: string;
  bg2: string;
  bg3: string;
  bg4: string;
  line: string;
  line2: string;
  text: string;
  text2: string;
  text3: string;
  text4: string;
  accent: string;
  accent2: string;
  accentSoft: string;
  accentInk: string;
  accentBorder: string;
  accentBorderSoft: string;
  accentRing: string;
  gold: string;
  mint: string;
  danger: string;
  dangerSoft: string;
  dangerLine: string;
  coverBg: string;
  glow: string;
  surface: string;
  surfaceStrong: string;
  /** 桌面端悬停态底色（列表行 / 侧栏项 / 图标按钮） */
  hover: string;
  cardGrad: string;
  chipBg: string;
  miniBg: string;
  miniShadow: string;
  progressTrack: string;
  waveOff: string;
  waveOffSlim: string;
  btnShadow: string;
  playBigShadow: string;
  playMidShadow: string;
  logoShadow: string;
  logoXlShadow: string;
  cardShadow: string;
  coverShadowNp: string;
  coverShadowPl: string;
  discShadow: string;
  authCardShadow: string;
  sheetBg: string;
  sheetShadow: string;
  backdrop: string;
  handle: string;
  switchOff: string;
  switchKnob: string;
  ambientFilterArt: string;
  ambientOpacityArt: number;
  ambientFilterDeep: string;
  ambientOpacityDeep: number;
  ambientShadeArt: string;
  ambientShadeDeep: string;
  ambientShadeHero: string;
  toastBg: string;
  toastShadow: string;
  tagNewBg: string;
  tagWarmBg: string;
  avatarText: string;
  fieldShadow: string;
  hotBg: string;
  hotShadow: string;
}

const DARK: Palette = {
  isLight: false,
  bg0: "#070709",
  bg1: "#0C0C10",
  bg2: "#131318",
  bg3: "#1A1A21",
  bg4: "#23232C",
  line: "rgba(245, 239, 228, 0.08)",
  line2: "rgba(245, 239, 228, 0.14)",
  text: "#F5EFE4",
  text2: "rgba(245, 239, 228, 0.66)",
  text3: "rgba(245, 239, 228, 0.43)",
  text4: "rgba(245, 239, 228, 0.25)",
  accent: "#FF6B3D",
  accent2: "#FFB23E",
  accentSoft: "rgba(255, 107, 61, 0.15)",
  accentInk: "#1B0A04",
  accentBorder: "rgba(255, 107, 61, 0.5)",
  accentBorderSoft: "rgba(255, 107, 61, 0.38)",
  accentRing: "rgba(255, 107, 61, 0.12)",
  gold: "#F4C56A",
  mint: "#7FE7D2",
  danger: "#FF8A7A",
  dangerSoft: "rgba(255, 107, 107, 0.12)",
  dangerLine: "rgba(255, 107, 107, 0.34)",
  coverBg: "#1A1A22",
  glow:
    "radial-gradient(circle at top left, rgba(255, 107, 61, 0.11), transparent 70%), radial-gradient(circle at top right, rgba(124, 92, 252, 0.09), transparent 70%)",
  surface: "rgba(245, 239, 228, 0.06)",
  surfaceStrong: "rgba(245, 239, 228, 0.07)",
  hover: "rgba(245, 239, 228, 0.05)",
  cardGrad: "linear-gradient(150deg, rgba(245, 239, 228, 0.08), rgba(245, 239, 228, 0.035))",
  chipBg: "#131318",
  miniBg: "rgba(25, 25, 32, 0.84)",
  miniShadow: "0 16px 34px -16px rgba(0, 0, 0, 0.7)",
  progressTrack: "rgba(245, 239, 228, 0.13)",
  waveOff: "rgba(245, 239, 228, 0.2)",
  waveOffSlim: "rgba(245, 239, 228, 0.18)",
  btnShadow:
    "0 14px 30px -10px rgba(255, 107, 61, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.35)",
  playBigShadow:
    "0 18px 40px -10px rgba(255, 107, 61, 0.6), inset 0 1.5px 0 rgba(255, 255, 255, 0.38), inset 0 -2px 6px rgba(120, 30, 0, 0.22)",
  playMidShadow:
    "0 14px 32px -10px rgba(255, 107, 61, 0.55), inset 0 1.5px 0 rgba(255, 255, 255, 0.38)",
  logoShadow:
    "0 8px 22px -8px rgba(255, 107, 61, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.35)",
  logoXlShadow:
    "0 24px 60px -14px rgba(255, 107, 61, 0.65), inset 0 1.5px 0 rgba(255, 255, 255, 0.4)",
  cardShadow: "0 14px 28px -16px rgba(0, 0, 0, 0.7)",
  coverShadowNp:
    "0 36px 70px -24px rgba(0, 0, 0, 0.85), 0 0 0 1px rgba(245, 239, 228, 0.12)",
  coverShadowPl:
    "0 24px 46px -16px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(245, 239, 228, 0.14)",
  discShadow: "0 22px 44px -14px rgba(0, 0, 0, 0.85), inset 0 0 0 1px rgba(255, 255, 255, 0.08)",
  authCardShadow: "0 22px 44px -28px rgba(0, 0, 0, 0.75)",
  sheetBg: "linear-gradient(180deg, #1E1E26 0%, #16161C 32%, #121217 100%)",
  sheetShadow: "0 -32px 80px rgba(0, 0, 0, 0.65)",
  backdrop: "rgba(6, 6, 9, 0.5)",
  handle: "rgba(245, 239, 228, 0.24)",
  switchOff: "rgba(245, 239, 228, 0.15)",
  switchKnob: "#F5EFE4",
  ambientFilterArt: "blur(42px) saturate(1.7) brightness(1.12)",
  ambientOpacityArt: 0.95,
  ambientFilterDeep: "blur(54px) saturate(1.3)",
  ambientOpacityDeep: 0.62,
  ambientShadeArt:
    "linear-gradient(180deg, rgba(8, 8, 12, 0.26) 0%, rgba(8, 8, 12, 0.52) 42%, rgba(8, 8, 12, 0.9) 100%)",
  ambientShadeDeep:
    "linear-gradient(180deg, rgba(8, 8, 12, 0.46) 0%, rgba(8, 8, 12, 0.68) 45%, rgba(8, 8, 12, 0.95) 100%)",
  ambientShadeHero:
    "linear-gradient(180deg, rgba(8, 8, 12, 0.28) 0%, rgba(8, 8, 12, 0.5) 42%, #0C0C10 96%)",
  toastBg: "rgba(26, 26, 33, 0.92)",
  toastShadow: "0 14px 30px -16px rgba(0, 0, 0, 0.7)",
  tagNewBg: "rgba(127, 231, 210, 0.16)",
  tagWarmBg: "rgba(244, 197, 106, 0.16)",
  avatarText: "#1B0A04",
  fieldShadow: "none",
  hotBg: "linear-gradient(160deg, rgba(245, 239, 228, 0.06), rgba(245, 239, 228, 0.025))",
  hotShadow: "none",
};

const LIGHT: Palette = {
  isLight: true,
  bg0: "#E4EAE8",
  bg1: "#F2F5F3",
  bg2: "#FFFFFF",
  bg3: "#FFFFFF",
  bg4: "#E7EDEA",
  line: "rgba(21, 33, 30, 0.09)",
  line2: "rgba(21, 33, 30, 0.16)",
  text: "#15211E",
  text2: "rgba(21, 33, 30, 0.68)",
  text3: "rgba(21, 33, 30, 0.48)",
  text4: "rgba(21, 33, 30, 0.28)",
  accent: "#B83C0B",
  accent2: "#D97706",
  accentSoft: "rgba(184, 60, 11, 0.1)",
  accentInk: "#FFF9F3",
  accentBorder: "rgba(184, 60, 11, 0.5)",
  accentBorderSoft: "rgba(184, 60, 11, 0.38)",
  accentRing: "rgba(184, 60, 11, 0.1)",
  gold: "#8A5B06",
  mint: "#0E7C6C",
  danger: "#B42318",
  dangerSoft: "rgba(180, 35, 24, 0.08)",
  dangerLine: "rgba(180, 35, 24, 0.28)",
  coverBg: "#E7EDEA",
  glow:
    "radial-gradient(circle at top left, rgba(255, 146, 96, 0.26), transparent 70%), radial-gradient(circle at top right, rgba(76, 152, 142, 0.16), transparent 70%)",
  surface: "rgba(21, 33, 30, 0.045)",
  surfaceStrong: "rgba(21, 33, 30, 0.05)",
  hover: "rgba(21, 33, 30, 0.045)",
  cardGrad: "linear-gradient(150deg, #FFFFFF, rgba(255, 255, 255, 0.74))",
  chipBg: "rgba(255, 255, 255, 0.8)",
  miniBg: "rgba(255, 255, 255, 0.9)",
  miniShadow: "0 18px 36px -20px rgba(21, 33, 30, 0.34), 0 2px 6px rgba(21, 33, 30, 0.05)",
  progressTrack: "rgba(21, 33, 30, 0.1)",
  waveOff: "rgba(21, 33, 30, 0.16)",
  waveOffSlim: "rgba(21, 33, 30, 0.14)",
  btnShadow:
    "0 14px 28px -14px rgba(184, 60, 11, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.25)",
  playBigShadow:
    "0 18px 34px -14px rgba(184, 60, 11, 0.55), inset 0 1.5px 0 rgba(255, 255, 255, 0.3), inset 0 -2px 6px rgba(80, 22, 0, 0.2)",
  playMidShadow:
    "0 14px 28px -14px rgba(184, 60, 11, 0.5), inset 0 1.5px 0 rgba(255, 255, 255, 0.3)",
  logoShadow:
    "0 8px 20px -8px rgba(184, 60, 11, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.32)",
  logoXlShadow:
    "0 24px 50px -18px rgba(184, 60, 11, 0.55), inset 0 1.5px 0 rgba(255, 255, 255, 0.35)",
  cardShadow: "0 18px 30px -20px rgba(21, 33, 30, 0.42)",
  coverShadowNp:
    "0 34px 56px -26px rgba(21, 33, 30, 0.46), 0 0 0 1px rgba(255, 255, 255, 0.62)",
  coverShadowPl:
    "0 26px 44px -22px rgba(21, 33, 30, 0.46), 0 0 0 1px rgba(255, 255, 255, 0.62)",
  discShadow: "0 20px 36px -16px rgba(21, 33, 30, 0.42), inset 0 0 0 1px rgba(255, 255, 255, 0.08)",
  authCardShadow: "0 18px 34px -26px rgba(21, 33, 30, 0.34), 0 1px 2px rgba(21, 33, 30, 0.04)",
  sheetBg: "linear-gradient(180deg, #FFFFFF 0%, #FBFCFB 36%, #EFF3F1 100%)",
  sheetShadow: "0 -30px 70px rgba(21, 33, 30, 0.24)",
  backdrop: "rgba(228, 234, 232, 0.58)",
  handle: "rgba(21, 33, 30, 0.2)",
  switchOff: "rgba(21, 33, 30, 0.14)",
  switchKnob: "#FFFFFF",
  ambientFilterArt: "blur(44px) saturate(1.3) brightness(1.5)",
  ambientOpacityArt: 0.52,
  ambientFilterDeep: "blur(54px) saturate(1.25) brightness(1.55)",
  ambientOpacityDeep: 0.42,
  ambientShadeArt:
    "linear-gradient(180deg, rgba(242, 245, 243, 0.38) 0%, rgba(242, 245, 243, 0.62) 42%, rgba(242, 245, 243, 0.96) 100%)",
  ambientShadeDeep:
    "linear-gradient(180deg, rgba(242, 245, 243, 0.52) 0%, rgba(242, 245, 243, 0.72) 45%, rgba(242, 245, 243, 0.97) 100%)",
  ambientShadeHero:
    "linear-gradient(180deg, rgba(242, 245, 243, 0.32) 0%, rgba(242, 245, 243, 0.56) 44%, #F2F5F3 97%)",
  toastBg: "rgba(255, 255, 255, 0.95)",
  toastShadow: "0 14px 30px -18px rgba(21, 33, 30, 0.4)",
  tagNewBg: "rgba(14, 124, 108, 0.12)",
  tagWarmBg: "rgba(180, 120, 12, 0.14)",
  avatarText: "#24120A",
  fieldShadow: "0 12px 26px -20px rgba(21, 33, 30, 0.4)",
  hotBg: "linear-gradient(160deg, rgba(255, 255, 255, 0.94), rgba(255, 255, 255, 0.64))",
  hotShadow: "0 18px 34px -26px rgba(21, 33, 30, 0.34), 0 1px 2px rgba(21, 33, 30, 0.04)",
};

export const palette = computed<Palette>(() => (colorScheme() === "light" ? LIGHT : DARK));

/** 当前调色板；在 JSX 中调用 t() 会随深浅色切换自动更新 */
export const t = (): Palette => palette();

export const themePref = signal<ThemePreference>("system");

/** 应用主题偏好（bootstrap 时读取存储后调用，不写回存储） */
export function applyThemePreference(pref: ThemePreference): void {
  themePref.set(pref);
  try {
    setColorScheme(pref);
  } catch {
    /* 忽略 */
  }
}

export function setThemePreference(pref: ThemePreference): void {
  applyThemePreference(pref);
  try {
    void Storage.setItem(THEME_KEY, pref).catch(() => {});
  } catch {
    /* 忽略 */
  }
}

/** 在深浅色之间切换（按当前实际生效的主题决定下一项） */
export function toggleThemePreference(): void {
  const next: ThemePreference = colorScheme() === "dark" ? "light" : "dark";
  setThemePreference(next);
}

export function parseThemePreference(raw: string | null): ThemePreference {
  return raw === "light" || raw === "dark" || raw === "system" ? raw : "system";
}
