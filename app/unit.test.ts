import { expect, test } from "nsh/test";
import { AVATAR_PRESETS, isAvatarId } from "./lib/avatars";
import { clamp, dateLabel, formatTime, formatTotalDuration, greetingFor, timeLabelWidth } from "./lib/format";
import {
  albumColumnCount,
  albumGridColumnCount,
  isDesktopWidth,
  isNarrowDesktopWidth,
  isWideMobileWidth,
  MAX_ALBUM_CARD_WIDTH,
  mobileGutterWidth,
} from "./lib/layout";
import { activeLyricIndex, lyricSeekTime } from "./lib/lyrics";
import { formatLabel } from "./lib/media";
import { morphTransition } from "./lib/motion";
import { createScrobbleTracker, shouldScrobble } from "./lib/scrobble";
import {
  clampExpandedWidth,
  parseSidebarState,
  resolveSidebarDrag,
  sidebarActualWidth,
} from "./lib/sidebar";
import { deriveFavorites } from "./state/favorites";
import {
  cancelSidebarDrag,
  previewSidebarDrag,
  sidebarDragPreview,
  sidebarDragging,
  sidebarEffectiveCollapsed,
  sidebarEffectiveWidth,
} from "./state/sidebar";
import type { LyricsLine } from "./api/types";
import { waveBarFill, waveCurIndex } from "./components/WaveBar";
import { ALBUMS, TRACKS } from "./testFixtures";

test("formatTime: m:ss with floor and guards", () => {
  expect(formatTime(0)).toBe("0:00");
  expect(formatTime(65)).toBe("1:05");
  expect(formatTime(214.9)).toBe("3:34");
  expect(formatTime(3599)).toBe("59:59");
  expect(formatTime(-5)).toBe("0:00");
  expect(formatTime(Number.NaN)).toBe("0:00");
  expect(formatTime(Number.POSITIVE_INFINITY)).toBe("0:00");
});

test("timeLabelWidth: reserves a slot wide enough for every m:ss the track can show", () => {
  // 同一时长下，进度推进不会改变预留宽度（宽度只按时长文案的字符数算）
  expect(timeLabelWidth(0)).toBe(timeLabelWidth(65));
  expect(timeLabelWidth(65)).toBe(timeLabelWidth(599));
  // 4 字符（如 3:34）与 5 字符（如 10:52）的槽宽：按字体最大数字宽度预留并取整
  expect(timeLabelWidth(214)).toBe(Math.ceil(4 * 14 * 0.62));
  expect(timeLabelWidth(652)).toBe(Math.ceil(5 * 14 * 0.62));
  // 9:59 → 10:00 多出一位数字，槽宽按时长预留后不再随进度变化
  expect(timeLabelWidth(600)).toBe(timeLabelWidth(3599));
  expect(timeLabelWidth(600)).toBeGreaterThan(timeLabelWidth(599));
  // 槽宽必须容纳 Instrument Serif 在 14px 下最宽的数字（0 为 0.46em）与冒号，留出回退字体的余量
  expect(timeLabelWidth(214)).toBeGreaterThanOrEqual(24);
  expect(timeLabelWidth(214, 19)).toBeGreaterThanOrEqual(33);
});

test("formatTotalDuration: minutes and hours", () => {
  expect(formatTotalDuration(0)).toBe("0 分钟");
  expect(formatTotalDuration(45)).toBe("1 分钟");
  expect(formatTotalDuration(465)).toBe("8 分钟");
  expect(formatTotalDuration(3600)).toBe("1 小时");
  expect(formatTotalDuration(4500)).toBe("1 小时 15 分");
  expect(formatTotalDuration(Number.NaN)).toBe("0 分钟");
});

test("greetingFor: time-of-day buckets", () => {
  const at = (hour: number): string => greetingFor(new Date(2026, 11, 29, hour, 0, 0));
  expect(at(3)).toBe("夜深了");
  expect(at(6)).toBe("早上好");
  expect(at(11)).toBe("中午好");
  expect(at(13)).toBe("下午好");
  expect(at(18)).toBe("晚上好");
  expect(at(23)).toBe("晚上好");
});

test("dateLabel: month, day and weekday", () => {
  expect(dateLabel(new Date(2026, 11, 27))).toBe("12月27日 · 周日");
  expect(dateLabel(new Date(2026, 11, 29))).toBe("12月29日 · 周二");
});

test("clamp: keeps values within range", () => {
  expect(clamp(5, 0, 10)).toBe(5);
  expect(clamp(-1, 0, 10)).toBe(0);
  expect(clamp(11, 0, 10)).toBe(10);
});

test("formatLabel: lossless, bitrate and fallbacks", () => {
  expect(formatLabel({ suffix: "flac" })).toBe("FLAC · 无损");
  expect(formatLabel({ suffix: " wav " })).toBe("WAV · 无损");
  expect(formatLabel({ suffix: "mp3", bitRate: 320 })).toBe("MP3 · 320k");
  expect(formatLabel({ suffix: "aac", bitRate: 960000 })).toBe("AAC · 960k");
  expect(formatLabel({ suffix: "ogg" })).toBe("OGG");
  expect(formatLabel({ contentType: "audio/ogg; codecs=opus" })).toBe("OGG");
  expect(formatLabel({})).toBe("音频");
  expect(formatLabel({ contentType: "audio/*" })).toBe("音频");
});

test("activeLyricIndex: synced lines follow start times", () => {
  const lines: LyricsLine[] = [
    { start: 0, text: "a" },
    { start: 5, text: "b" },
    { start: 10, text: "c" },
  ];
  expect(activeLyricIndex(lines, 0, 100)).toBe(0);
  expect(activeLyricIndex(lines, 4.9, 100)).toBe(0);
  expect(activeLyricIndex(lines, 5, 100)).toBe(1);
  expect(activeLyricIndex(lines, 9.9, 100)).toBe(1);
  expect(activeLyricIndex(lines, 10, 100)).toBe(2);
  expect(activeLyricIndex(lines, 999, 100)).toBe(2);
});

test("activeLyricIndex: unsynced lines split by progress", () => {
  const lines: LyricsLine[] = [{ text: "a" }, { text: "b" }, { text: "c" }, { text: "d" }];
  expect(activeLyricIndex(lines, 0, 100)).toBe(0);
  expect(activeLyricIndex(lines, 24, 100)).toBe(0);
  expect(activeLyricIndex(lines, 25, 100)).toBe(1);
  expect(activeLyricIndex(lines, 75, 100)).toBe(3);
  expect(activeLyricIndex(lines, 150, 100)).toBe(3);
  expect(activeLyricIndex([], 10, 100)).toBe(0);
});

test("lyricSeekTime: start time, or the middle of an unsynced slice", () => {
  const synced: LyricsLine[] = [{ text: "a" }, { start: 12, text: "b" }, { text: "c" }];
  expect(lyricSeekTime(synced, 1, 100)).toBe(12);
  const unsynced: LyricsLine[] = [{ text: "a" }, { text: "b" }, { text: "c" }, { text: "d" }];
  expect(lyricSeekTime(unsynced, 0, 100)).toBe(12.5);
  expect(lyricSeekTime(unsynced, 2, 100)).toBe(62.5);
  expect(lyricSeekTime(unsynced, 9, 100)).toBe(87.5);
  expect(lyricSeekTime(unsynced, 0, 0)).toBe(0);
  expect(lyricSeekTime([], 0, 100)).toBe(0);
});

test("shouldScrobble: min(50%, 240s) rule", () => {
  expect(shouldScrobble(99, 200)).toBe(false);
  expect(shouldScrobble(100, 200)).toBe(true);
  expect(shouldScrobble(239, 600)).toBe(false);
  expect(shouldScrobble(240, 600)).toBe(true);
  expect(shouldScrobble(10, 0)).toBe(false);
});

test("createScrobbleTracker: start once, submit at threshold, reset on finish", () => {
  const sent: { id: string; time?: number; submission?: boolean }[][] = [];
  let clock = 1000;
  const tracker = createScrobbleTracker({
    send: async (items) => {
      sent.push(items);
    },
    now: () => clock,
  });

  tracker.start("t1", 200);
  tracker.start("t1", 200); // same track: no duplicate start
  expect(sent).toEqual([[{ id: "t1", time: 1000, submission: false }]]);

  tracker.update(50);
  expect(sent.length).toBe(1);
  tracker.update(100);
  tracker.update(150); // already submitted
  expect(sent).toEqual([
    [{ id: "t1", time: 1000, submission: false }],
    [{ id: "t1", time: 1000, submission: true }],
  ]);

  tracker.finish();
  clock = 2000;
  tracker.start("t2", 100);
  expect(sent.length).toBe(3);
  expect(sent[2]).toEqual([{ id: "t2", time: 2000, submission: false }]);
});

test("isAvatarId: only known presets", () => {
  expect(AVATAR_PRESETS.length).toBe(8);
  expect(isAvatarId("night")).toBe(true);
  expect(isAvatarId("neon")).toBe(true);
  expect(isAvatarId("unknown")).toBe(false);
  expect(isAvatarId(null)).toBe(false);
  expect(isAvatarId(3)).toBe(false);
});

test("layout breakpoints: mobile / wide mobile / narrow desktop / desktop", () => {
  expect(isWideMobileWidth(390)).toBe(false);
  expect(isDesktopWidth(390)).toBe(false);
  expect(isWideMobileWidth(759)).toBe(false);
  expect(isWideMobileWidth(760)).toBe(true);
  expect(isWideMobileWidth(1023)).toBe(true);
  expect(isDesktopWidth(1023)).toBe(false);
  expect(isWideMobileWidth(1024)).toBe(false);
  expect(isDesktopWidth(1024)).toBe(true);
  expect(isNarrowDesktopWidth(1024)).toBe(true);
  expect(isNarrowDesktopWidth(1240)).toBe(false);
  expect(isDesktopWidth(1280)).toBe(true);
});

test("album grid columns: two on mobile, four on desktop, no jumps while widening", () => {
  expect(albumColumnCount(390)).toBe(2);
  expect(albumColumnCount(639)).toBe(2);
  expect(albumColumnCount(640)).toBe(2);
  expect(albumColumnCount(879)).toBe(2);
  expect(albumColumnCount(880)).toBe(2);
  expect(albumColumnCount(1023)).toBe(2);
  expect(albumColumnCount(1024)).toBe(4);
  expect(albumColumnCount(1280)).toBe(4);
});

test("mobile gutter: 20px, ramps smoothly to 32px after 760px", () => {
  expect(mobileGutterWidth(390)).toBe(20);
  expect(mobileGutterWidth(759)).toBe(20);
  expect(mobileGutterWidth(760)).toBe(20);
  expect(mobileGutterWidth(800)).toBe(30);
  expect(mobileGutterWidth(808)).toBe(32);
  expect(mobileGutterWidth(1023)).toBe(32);
});

test("album grid columns with max card width: add columns once cards hit the cap", () => {
  expect(MAX_ALBUM_CARD_WIDTH).toBe(280);
  // 手机：至少两列，可用宽度不足 3 张最大卡片时保持两列
  expect(albumGridColumnCount(0, 14, 2)).toBe(2);
  expect(albumGridColumnCount(350, 14, 2)).toBe(2);
  expect(albumGridColumnCount(574, 14, 2)).toBe(2);
  expect(albumGridColumnCount(867, 14, 2)).toBe(2);
  // 3 × 280 + 2 × 14 = 868：刚好放下三张最大卡片
  expect(albumGridColumnCount(868, 14, 2)).toBe(3);
  expect(albumGridColumnCount(959, 14, 2)).toBe(3);
  // 桌面：至少四列，宽窗口继续加列
  expect(albumGridColumnCount(700, 18, 4)).toBe(4);
  expect(albumGridColumnCount(956, 18, 4)).toBe(4);
  // 5 × 280 + 4 × 18 = 1472
  expect(albumGridColumnCount(1471, 18, 4)).toBe(4);
  expect(albumGridColumnCount(1472, 18, 4)).toBe(5);
  expect(albumGridColumnCount(1596, 18, 4)).toBe(5);
});

test("morphTransition: bezier curve and duration for shared element moves", () => {
  const t = morphTransition(560);
  expect(t.type).toBe("bezier");
  expect(t.duration).toBe(560);
  expect(t.bezier).toEqual([0.22, 1, 0.36, 1]);
});

test("sidebar width: clamp, actual width and drag resolution", () => {
  expect(clampExpandedWidth(252)).toBe(252);
  expect(clampExpandedWidth(120)).toBe(200);
  expect(clampExpandedWidth(900)).toBe(400);
  expect(clampExpandedWidth(Number.NaN)).toBe(252);
  expect(clampExpandedWidth(300.6)).toBe(301);

  expect(sidebarActualWidth(252, false)).toBe(252);
  expect(sidebarActualWidth(252, true)).toBe(72);
  expect(sidebarActualWidth(900, false)).toBe(400);

  // 展开态拖动：夹紧到 200–400；低于吸附阈值 140 时折叠并保留原展开宽度
  expect(resolveSidebarDrag(252, 60, false)).toEqual({ width: 312, collapsed: false });
  expect(resolveSidebarDrag(252, -300, false)).toEqual({ width: 252, collapsed: true });
  expect(resolveSidebarDrag(252, 500, false)).toEqual({ width: 400, collapsed: false });
  expect(resolveSidebarDrag(252, -20, false)).toEqual({ width: 232, collapsed: false });
  // 折叠态：向右拖过 60px 展开并恢复原展开宽度，否则保持折叠
  expect(resolveSidebarDrag(312, 80, true)).toEqual({ width: 312, collapsed: false });
  expect(resolveSidebarDrag(312, 30, true)).toEqual({ width: 312, collapsed: true });

  expect(parseSidebarState(null)).toEqual({ width: 252, collapsed: false });
  expect(parseSidebarState("坏数据")).toEqual({ width: 252, collapsed: false });
  expect(parseSidebarState({ width: 320, collapsed: true })).toEqual({ width: 320, collapsed: true });
  expect(parseSidebarState({ width: 9999, collapsed: "yes" })).toEqual({ width: 400, collapsed: false });
  expect(parseSidebarState({ width: 50 })).toEqual({ width: 200, collapsed: false });
});

test("sidebar effective width: drag preview only applies while dragging", () => {
  sidebarDragPreview.set(150);
  expect(sidebarEffectiveWidth()).toBe(252);
  sidebarDragging.set(true);
  expect(sidebarEffectiveWidth()).toBe(150);
  cancelSidebarDrag();
  expect(sidebarEffectiveWidth()).toBe(252);
});

test("sidebar drag preview: snaps to the icon rail below the threshold", () => {
  previewSidebarDrag(150);
  sidebarDragging.set(true);
  expect(sidebarEffectiveWidth()).toBe(150);
  expect(sidebarEffectiveCollapsed()).toBe(false);
  previewSidebarDrag(139);
  expect(sidebarEffectiveWidth()).toBe(72);
  expect(sidebarEffectiveCollapsed()).toBe(true);
  previewSidebarDrag(500);
  expect(sidebarEffectiveWidth()).toBe(400);
  expect(sidebarEffectiveCollapsed()).toBe(false);
  cancelSidebarDrag();
  expect(sidebarEffectiveCollapsed()).toBe(false);
});

test("waveBarFill: continuous fill across the current bar", () => {
  // 10 根条、进度 0.25：前 2 根填满，第 3 根填一半，之后为空
  expect(waveBarFill(0.25, 10, 0)).toBe(1);
  expect(waveBarFill(0.25, 10, 1)).toBe(1);
  expect(waveBarFill(0.25, 10, 2)).toBeCloseTo(0.5);
  expect(waveBarFill(0.25, 10, 3)).toBe(0);
  // 同一根条内进度连续变化时填充比例随之连续变化
  expect(waveBarFill(0.21, 10, 2)).toBeCloseTo(0.1);
  expect(waveBarFill(0.29, 10, 2)).toBeCloseTo(0.9);
  expect(waveCurIndex(0.29, 10)).toBe(2);
  // 越界与非法值
  expect(waveBarFill(-1, 10, 0)).toBe(0);
  expect(waveBarFill(2, 10, 9)).toBe(1);
  expect(waveBarFill(Number.NaN, 10, 0)).toBe(0);
  expect(waveBarFill(0.5, 0, 0)).toBeCloseTo(0.5);
});

test("deriveFavorites: album favorites expand all songs in album order", () => {
  const view = deriveFavorites(TRACKS.slice().reverse(), ALBUMS, [], ["album:al1"]);
  expect(view.albums.map((a) => a.id)).toEqual(["al1"]);
  expect(view.tracks.map((f) => f.track.id)).toEqual(["t1", "t3"]);
  expect(view.tracks.map((f) => f.fromAlbum?.id)).toEqual(["al1", "al1"]);
});

test("deriveFavorites: explicit likes first, dedupe album songs and skip unknown ids", () => {
  const view = deriveFavorites(TRACKS, ALBUMS, ["t3", "t2", "missing"], ["album:al1", "playlist:pl1"]);
  expect(view.albums.map((a) => a.id)).toEqual(["al1"]);
  expect(view.tracks.map((f) => f.track.id)).toEqual(["t3", "t2", "t1"]);
  expect(view.tracks.map((f) => f.fromAlbum?.id)).toEqual([undefined, undefined, "al1"]);
});

test("deriveFavorites: favorite albums sort by title and unknown albums are skipped", () => {
  const albums = [
    { ...ALBUMS[0], id: "b", title: "B Album" },
    { ...ALBUMS[1], id: "a", title: "A Album" },
  ];
  const songs = [
    { ...TRACKS[0], albumId: "a" },
    { ...TRACKS[1], albumId: "b" },
  ];
  const view = deriveFavorites(songs, albums, [], ["album:b", "album:a", "album:missing"]);
  expect(view.albums.map((a) => a.id)).toEqual(["a", "b"]);
  expect(view.tracks.map((f) => f.track.id)).toEqual(["t1", "t2"]);
  expect(view.tracks.map((f) => f.fromAlbum?.id)).toEqual(["a", "b"]);
});

test("deriveFavorites: album songs sort by disc then track ascending, missing fields as 0, stable ties", () => {
  const albums = [{ ...ALBUMS[0], id: "al1" }];
  const songs = [
    { ...TRACKS[0], id: "d2t1", albumId: "al1", discNumber: 2, track: 1 },
    { ...TRACKS[0], id: "d1t5", albumId: "al1", discNumber: 1, track: 5 },
    { ...TRACKS[0], id: "d1t2a", albumId: "al1", discNumber: 1, track: 2 },
    { ...TRACKS[0], id: "none", albumId: "al1", discNumber: undefined, track: undefined },
    { ...TRACKS[0], id: "d1t2b", albumId: "al1", discNumber: 1, track: 2 },
  ];
  const view = deriveFavorites(songs, albums, [], ["album:al1"]);
  expect(view.tracks.map((f) => f.track.id)).toEqual(["none", "d1t2a", "d1t2b", "d1t5", "d2t1"]);
});

test("deriveFavorites: nothing starred yields empty view", () => {
  expect(deriveFavorites(TRACKS, ALBUMS, [], [])).toEqual({ albums: [], tracks: [] });
});
