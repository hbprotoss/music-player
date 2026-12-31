import type { GestureResponderEvent, ImageStyle, ResponderGestureState, ScrollRef, Signal, TextStyle, ViewStyle } from "nsh";
import { cleanup, effect, Image, reduceMotion, resource, safeArea, Scroll, signal, Text, View, windowSize } from "nsh";
import { ApiError, coverUrl } from "../api/client";
import type { Lyrics, LyricsLine } from "../api/types";
import { fetchLyrics } from "../api/music";
import { Art, Cover } from "../components/Cover";
import { Icon, type IconName } from "../components/Icon";
import { IconButton } from "../components/ui";
import { WaveBar } from "../components/WaveBar";
import { activeLyricIndex, lyricSeekTime } from "../lib/lyrics";
import { formatTime } from "../lib/format";
import { closeLyrics, immersiveEnterSlide } from "../nav";
import { morphTransition } from "../lib/motion";
import { isDesktop, isWideMobile, titleBarInset } from "../state/layout";
import {
  currentTrack,
  duration,
  hasCurrentTrack,
  isLiked,
  isPlaying,
  next,
  position,
  progress,
  prev,
  remaining,
  seekRatio,
  seekTo,
  shuffle,
  sourceLabel,
  toggleLike,
  togglePlay,
  toggleShuffle,
} from "../state/player";
import { showToast } from "../state/ui";
import { EASE, FONT_LATIN, FONT_SANS, FONT_SERIF, ON_COVER, t } from "../theme";

type LineState = "past" | "active" | "next";

function ambientDeepStyle(): ImageStyle {
  const p = t();
  if (isDesktop()) {
    return {
      position: "absolute",
      left: "-10%",
      top: "-30%",
      width: "120%",
      height: "160%",
      opacity: p.isLight ? 0.5 : 0.74,
      filter: p.isLight ? "blur(96px) saturate(1.25) brightness(1.4)" : "blur(96px) saturate(1.4)",
    };
  }
  return {
    position: "absolute",
    left: "-20%",
    top: "-18%",
    width: "140%",
    height: "140%",
    opacity: p.ambientOpacityDeep,
    filter: p.ambientFilterDeep,
  };
}

function shadeStyle(): string {
  if (isDesktop()) {
    return t().isLight
      ? "linear-gradient(102deg, rgba(242, 245, 243, 0.64) 0%, rgba(242, 245, 243, 0.62) 42%, rgba(242, 245, 243, 0.88) 100%)"
      : "linear-gradient(102deg, rgba(8, 8, 14, 0.56) 0%, rgba(8, 8, 14, 0.52) 42%, rgba(8, 8, 14, 0.8) 100%)";
  }
  return t().ambientShadeDeep;
}

function chipStyle(): ViewStyle {
  const p = t();
  return {
    flexShrink: 0,
    marginTop: 6,
    marginLeft: 24,
    marginRight: 24,
    paddingTop: 8,
    paddingBottom: 8,
    paddingLeft: 8,
    paddingRight: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    borderRadius: 18,
    backgroundColor: p.isLight ? "rgba(255, 255, 255, 0.74)" : "rgba(25, 25, 32, 0.55)",
    borderWidth: 1,
    borderColor: p.line,
    boxShadow: p.isLight ? "0 14px 28px -22px rgba(21, 33, 30, 0.32)" : "0 14px 28px -22px rgba(0, 0, 0, 0.6)",
    backdropFilter: "blur(18px)",
  };
}

const LINE_SHIFT = 6;

/** 用户手动浏览后恢复自动跟随的等待时间（毫秒） */
const FOLLOW_RESUME_DELAY = 3000;

/** 歌词切换过渡：减少动态效果时直接跳到目标样式 */
function switchTransition(property: string, duration: number): ViewStyle {
  if (reduceMotion()) return {};
  return {
    transitionProperty: property,
    transitionDuration: duration,
    transitionTimingFunction: EASE,
  };
}

function lineRowStyle(state: LineState, desktop: boolean): ViewStyle {
  const offset = state === "active" ? 0 : state === "next" ? LINE_SHIFT : -LINE_SHIFT;
  return {
    position: "relative",
    flexShrink: 0,
    maxWidth: "100%",
    alignItems: desktop ? "flex-start" : "center",
    paddingBottom: state === "active" ? 13 : 0,
    translate: [0, offset],
    scale: state === "active" ? 1 : 0.96,
    transformOrigin: desktop ? "left center" : "center",
    ...switchTransition("transform", 420),
  };
}

function lineTextStyle(state: LineState, desktop: boolean): TextStyle {
  const p = t();
  if (desktop) {
    if (state === "active") {
      return {
        fontFamily: FONT_SERIF,
        fontWeight: 800,
        fontSize: 30,
        lineHeight: 40,
        letterSpacing: 1.8,
        color: p.text,
        textAlign: "left",
        opacity: 1,
        ...switchTransition("opacity, colors", 420),
      };
    }
    return {
      fontFamily: FONT_SERIF,
      fontWeight: 500,
      fontSize: 21,
      lineHeight: 29,
      letterSpacing: 1.05,
      color: p.text,
      textAlign: "left",
      opacity: state === "past" ? 0.22 : 0.44,
      ...switchTransition("opacity, colors", 420),
    };
  }
  if (state === "active") {
    return {
      fontFamily: FONT_SERIF,
      fontWeight: 800,
      fontSize: 26,
      lineHeight: 35,
      letterSpacing: 1.56,
      color: p.text,
      textAlign: "center",
      opacity: 1,
      textShadow: p.isLight ? "0 0 26px rgba(255, 255, 255, 0.95)" : "0 0 30px rgba(255, 222, 186, 0.4)",
      ...switchTransition("opacity, colors", 420),
    };
  }
  return {
    fontFamily: FONT_SERIF,
    fontWeight: 500,
    fontSize: 19,
    lineHeight: 28,
    letterSpacing: 0.95,
    color: p.text,
    textAlign: "center",
    opacity: state === "past" ? 0.24 : 0.46,
    transitionProperty: "opacity, colors",
    transitionDuration: 350,
    transitionTimingFunction: EASE,
  };
}

function translationStyle(desktop: boolean): TextStyle {
  return {
    marginTop: 4,
    fontFamily: FONT_SANS,
    fontSize: desktop ? 13 : 12,
    fontWeight: 500,
    lineHeight: desktop ? 18 : 17,
    letterSpacing: 0,
    color: t().text3,
    textAlign: desktop ? "left" : "center",
  };
}

function emptyNoteStyle(): TextStyle {
  return {
    paddingTop: 18,
    paddingBottom: 10,
    textAlign: "center",
    fontSize: 12.5,
    lineHeight: 18,
    color: t().text3,
  };
}

function enterStyle(
  entered: boolean,
  opts: { x?: number; y?: number; delay?: number; duration?: number },
): ViewStyle {
  if (reduceMotion()) return {};
  const { x = 0, y = 0, delay = 0, duration = 440 } = opts;
  return {
    opacity: entered ? 1 : 0,
    translate: entered ? [0, 0] : [x, y],
    transitionProperty: "opacity, transform",
    transitionDuration: duration,
    transitionDelay: delay,
    transitionTimingFunction: EASE,
  };
}

function CtrlBtn(props: {
  testID?: string;
  icon: IconName;
  size: number;
  label: string;
  active?: boolean;
  sm?: boolean;
  onPress: () => void;
}) {
  const box = (): number => (props.sm ? 38 : 44);
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: Boolean(props.active) }}
      onPress={props.onPress}
      activeStyle={{ opacity: 0.7, scale: 0.9 }}
      hoverStyle={{ backgroundColor: isDesktop() ? t().hover : undefined }}
      style={{
        width: box(),
        height: box(),
        flexShrink: 0,
        borderRadius: 999,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name={props.icon} size={props.size} color={props.active ? t().accent : t().text2} />
    </View>
  );
}

/** 歌词页：手机端单列沉浸；桌面端（≥ 1024px）左播放区 + 右毛玻璃歌词面板 */
export function LyricsScreen() {
  const showTranslation = signal(true);
  const ambientFailed = signal("");
  const scroller = signal<ScrollRef | undefined>(undefined);
  const boxH = signal(0);
  const layouts = signal<Record<number, { y: number; height: number }>>({});
  const followPaused = signal(false);
  const scrollY = signal(0);
  let resumeTimer: ReturnType<typeof setTimeout> | undefined;
  let lastScrollKey = "";
  let lastTrackKey = "";

  const clearFollowTimer = (): void => {
    if (resumeTimer !== undefined) {
      clearTimeout(resumeTimer);
      resumeTimer = undefined;
    }
  };
  /** 暂停跟随但不计时：拖动进行中保持暂停，松手后才开始倒计时 */
  const holdFollow = (): void => {
    followPaused.set(true);
    clearFollowTimer();
  };
  /** 从最后一次交互起等待 3 秒后恢复跟随 */
  const scheduleResume = (): void => {
    clearFollowTimer();
    resumeTimer = setTimeout(() => {
      resumeTimer = undefined;
      lastScrollKey = "";
      followPaused.set(false);
    }, FOLLOW_RESUME_DELAY);
  };
  const pauseFollow = (): void => {
    holdFollow();
    scheduleResume();
  };
  const resumeFollow = (): void => {
    clearFollowTimer();
    lastScrollKey = "";
    followPaused.set(false);
  };
  cleanup(() => clearFollowTimer());

  /** 桌面鼠标拖动滚动歌词：Scroll 原生只支持触摸拖动与滚轮 */
  let mouseDrag: { startOffset: number; startPageY: number } | null = null;
  const onMouseDragStart = (e: GestureResponderEvent, g: ResponderGestureState): boolean =>
    e.pointerType === "mouse" && Math.abs(g.dy) > 4 && Math.abs(g.dy) >= Math.abs(g.dx);
  const onMouseDragGrant = (e: GestureResponderEvent): boolean => {
    if (e.pointerType !== "mouse") return false;
    mouseDrag = { startOffset: scrollY(), startPageY: e.pageY };
    holdFollow();
    return true;
  };
  const onMouseDragMove = (e: GestureResponderEvent): void => {
    if (!mouseDrag) return;
    const y = Math.max(0, mouseDrag.startOffset - (e.pageY - mouseDrag.startPageY));
    scroller()?.scrollTo({ y, animated: false });
  };
  const onMouseDragEnd = (): void => {
    if (!mouseDrag) return;
    mouseDrag = null;
    pauseFollow();
  };
  const entered = signal(false);
  const listEntered = signal(false);
  const pageEntered = signal(!immersiveEnterSlide() || reduceMotion());
  const flipEntered = (target: Signal<boolean>): void => {
    if (target() || reduceMotion()) {
      target.set(true);
      return;
    }
    requestAnimationFrame(() => target.set(true));
  };
  const markEntered = (): void => flipEntered(entered);
  const markListEntered = (): void => flipEntered(listEntered);
  const markPageEntered = (): void => flipEntered(pageEntered);

  /** 从主界面直接打开歌词时自底部上滑入场（420ms）；从正在播放进入由共享元素接管 */
  const pageSlideStyle = (): ViewStyle => {
    if (reduceMotion()) return {};
    return {
      translate: [0, pageEntered() ? 0 : windowSize().height],
      transitionProperty: "transform",
      transitionDuration: 420,
      transitionTimingFunction: EASE,
    };
  };

  const lyricsRes = resource(
    () => (hasCurrentTrack() ? currentTrack().id : null),
    async (id: string, info): Promise<Lyrics> => {
      try {
        return await fetchLyrics(id, info.signal);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 404 || e.code === "not_found")) {
          return { synced: false, lines: [] };
        }
        throw e;
      }
    },
  );

  const lines = (): LyricsLine[] => lyricsRes()?.lines ?? [];
  const hasTranslation = (): boolean =>
    lines().some((line) => typeof line.translation === "string" && line.translation.length > 0);
  const activeIndex = (): number => activeLyricIndex(lines(), position(), duration());
  const likedNow = (): boolean => hasCurrentTrack() && isLiked(currentTrack().id);

  const stateMessage = (): string => {
    if (!hasCurrentTrack()) return "当前没有播放中的歌曲";
    if (lyricsRes.loading()) return "正在加载歌词…";
    if (lyricsRes.error()) return "";
    if (lines().length === 0) return "这首歌暂时没有歌词";
    return "";
  };

  const errorText = (): string => {
    const e = lyricsRes.error();
    if (!e) return "";
    return e instanceof ApiError ? e.message : "歌词加载失败";
  };

  const errorDetail = (): string => {
    const msg = errorText();
    return msg && msg !== "歌词加载失败" ? msg : "";
  };

  const spacerHeight = (): number => Math.max(60, Math.round(boxH() * 0.45));

  effect(() => {
    const idx = activeIndex();
    const list = lines();
    const lay = layouts()[idx];
    const box = boxH();
    const paused = followPaused();
    if (paused || !list[idx] || !lay || box <= 0) return;
    const y = Math.max(0, lay.y + lay.height / 2 - box / 2);
    const key = `${idx}:${lay.y}:${lay.height}:${box}`;
    if (key === lastScrollKey) return;
    lastScrollKey = key;
    scroller()?.scrollTo({ y, animated: !reduceMotion() });
  });

  effect(() => {
    const id = hasCurrentTrack() ? currentTrack().id : "";
    if (id === lastTrackKey) return;
    lastTrackKey = id;
    resumeFollow();
  });

  const ambientCover = (): string => (hasCurrentTrack() ? currentTrack().coverArt ?? "" : "");
  const repeatSeek = (index: number): void => {
    resumeFollow();
    seekTo(lyricSeekTime(lines(), index, duration()));
  };
  const onToggleLike = (): void => {
    if (hasCurrentTrack()) void toggleLike(currentTrack().id);
  };
  const bodyGap = (): number => Math.min(52, Math.max(28, Math.round(windowSize().width * 0.04)));

  return (
    <View
      onLayout={markPageEntered}
      style={{
        flex: 1,
        backgroundColor: isDesktop() ? (t().isLight ? t().bg1 : "#0A0A12") : t().bg1,
        position: "relative",
        overflow: "hidden",
        ...pageSlideStyle(),
      }}
    >
        <View
          onLayout={markEntered}
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            overflow: "hidden",
            pointerEvents: "none",
            ...enterStyle(entered(), { duration: 460 }),
          }}
        >
          <If
            when={!!ambientCover() && ambientFailed() !== ambientCover()}
            else={<Art art="night" style={ambientDeepStyle()} />}
          >
            {() => (
              <Image
                src={coverUrl(ambientCover(), 512)}
                onError={() => ambientFailed.set(ambientCover())}
                style={ambientDeepStyle()}
              />
            )}
          </If>
          <View
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 0,
              bottom: 0,
              backgroundImage: shadeStyle(),
            }}
          />
        </View>

        {/* ---------- 桌面端沉浸歌词 ---------- */}
        <If when={isDesktop()}>
          <View style={{ flex: 1, minHeight: 0, paddingTop: titleBarInset() }}>
            <View
              sharedElement="now-head"
              sharedTransition={morphTransition(380)}
              style={{
                height: 74,
                flexShrink: 0,
                paddingLeft: 32,
                paddingRight: 32,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <View
                testID="lyrics-close"
                role="button"
                accessibilityLabel="返回"
                onPress={closeLyrics}
                activeStyle={{ opacity: 0.8 }}
                hoverStyle={{
                  backgroundColor: t().isLight ? "rgba(255, 255, 255, 0.82)" : "rgba(12, 12, 18, 0.62)",
                }}
                style={{
                  height: 40,
                  paddingLeft: 10,
                  paddingRight: 16,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  borderRadius: 999,
                  backgroundColor: t().isLight ? "rgba(255, 255, 255, 0.66)" : "rgba(12, 12, 18, 0.4)",
                  borderWidth: 1,
                  borderColor: t().isLight ? t().line2 : "rgba(245, 239, 228, 0.18)",
                  backdropFilter: "blur(14px)",
                }}
              >
                <Icon name="chev-left" size={18} color={t().isLight ? t().text : ON_COVER} />
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    letterSpacing: 0.65,
                    lineHeight: 18,
                    color: t().isLight ? t().text : ON_COVER,
                  }}
                >
                  返回
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0, paddingLeft: 12, paddingRight: 12, alignItems: "center" }}>
                <Text
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: 2.4,
                    lineHeight: 14,
                    color: t().text3,
                  }}
                >
                  正在播放 · LYRICS
                </Text>
                <Text
                  style={{
                    numberOfLines: 1,
                    marginTop: 4,
                    fontSize: 12.5,
                    letterSpacing: 0.38,
                    lineHeight: 16,
                    color: t().text2,
                  }}
                >
                  {hasCurrentTrack() ? sourceLabel() || currentTrack().album : "暂无歌曲"}
                </Text>
              </View>
              <IconButton
                testID="lyrics-share"
                icon="share"
                label="分享"
                variant="round40"
                iconSize={18}
                onPress={() => showToast("分享文案已复制（示例）")}
              />
            </View>

            <View
              style={{
                flex: 1,
                minHeight: 0,
                flexDirection: "row",
                alignItems: "center",
                gap: bodyGap(),
                paddingLeft: 84,
                paddingRight: 64,
                paddingBottom: 40,
              }}
            >
              {/* 左侧：黑胶封面 + 歌曲信息 + 波形 + 播放控制 */}
              <View style={{ flex: 1, minWidth: 0, alignItems: "center" }}>
                <View style={{ position: "relative", width: 340, height: 340, alignItems: "center", justifyContent: "center" }}>
                  <View
                    sharedElement="now-disc"
                    sharedTransition={morphTransition(580)}
                    style={{
                      position: "absolute",
                      left: 340 * 0.139,
                      top: 340 * 0.019,
                      width: 340 * 0.962,
                      height: 340 * 0.962,
                      borderRadius: 9999,
                      backgroundImage: "repeating-radial-gradient(circle at 50% 50%, #0E0E12 0 2px, #1D1D24 2px 4px)",
                      boxShadow: t().discShadow,
                      animationName: isPlaying() ? "spin" : undefined,
                      animationDuration: 26000,
                      animationIterationCount: "infinite",
                      animationTimingFunction: "linear",
                    }}
                  >
                    <View
                      style={{
                        position: "absolute",
                        left: 340 * 0.26,
                        top: 340 * 0.26,
                        right: 340 * 0.26,
                        bottom: 340 * 0.26,
                        borderRadius: 9999,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundImage: `radial-gradient(circle at 50% 50%, #1A1A22 0 13%, ${t().accent} 13% 60%, #C94A1F 60% 100%)`,
                        boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.16)",
                      }}
                    >
                      <View
                        style={{
                          width: 16,
                          height: 16,
                          borderRadius: 8,
                          backgroundColor: "#0B0B0F",
                          boxShadow: "0 0 0 2px rgba(245, 239, 228, 0.25)",
                        }}
                      />
                    </View>
                  </View>
                  <Cover
                    coverArt={currentTrack().coverArt}
                    art="night"
                    size={340}
                    radius={30}
                    sharedElement="now-cover"
                    sharedTransition={morphTransition(580)}
                    style={{ zIndex: 2, boxShadow: t().coverShadowNp }}
                  />
                </View>

                <View
                  sharedElement="now-info"
                  sharedTransition={morphTransition(520)}
                  style={{ marginTop: 30, alignItems: "center", maxWidth: 520 }}
                >
                  <Text
                    style={{
                      numberOfLines: 1,
                      fontFamily: FONT_SERIF,
                      fontWeight: 900,
                      fontSize: 38,
                      letterSpacing: 2.66,
                      lineHeight: 46,
                      color: t().text,
                    }}
                  >
                    {hasCurrentTrack() ? currentTrack().title : "还没有播放中的歌曲"}
                  </Text>
                  <Text
                    style={{
                      numberOfLines: 1,
                      marginTop: 9,
                      fontSize: 14,
                      letterSpacing: 0.42,
                      lineHeight: 20,
                      color: t().text2,
                    }}
                  >
                    {hasCurrentTrack()
                      ? `${currentTrack().artist} · 专辑《${currentTrack().album}》`
                      : "去音乐库挑一首喜欢的歌，或从首页心情歌单开始播放。"}
                  </Text>
                </View>

                <View style={{ marginTop: 26, width: 452, maxWidth: "100%" }}>
                  <WaveBar
                    testID="lyrics-wave"
                    sharedElement="now-wave"
                    sharedTransition={morphTransition(480)}
                    progress={hasCurrentTrack() ? progress() : 0}
                    bars={56}
                    seed={3}
                    label="播放进度"
                    interactive={hasCurrentTrack()}
                    onSeek={seekRatio}
                    style={{ height: 32 }}
                  />
                  <View
                    style={{
                      marginTop: 8,
                      flexDirection: "row",
                      alignItems: "baseline",
                      justifyContent: "space-between",
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: FONT_LATIN,
                        fontSize: 19,
                        letterSpacing: 0.57,
                        lineHeight: 22,
                        color: t().text,
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {formatTime(hasCurrentTrack() ? position() : 0)}
                    </Text>
                    <Text
                      style={{
                        fontFamily: FONT_LATIN,
                        fontSize: 19,
                        letterSpacing: 0.57,
                        lineHeight: 22,
                        color: t().text3,
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {`-${formatTime(hasCurrentTrack() ? remaining() : 0)}`}
                    </Text>
                  </View>
                </View>

                <View
                  sharedElement="now-controls"
                  sharedTransition={morphTransition(480)}
                  style={{
                    marginTop: 14,
                    width: 452,
                    maxWidth: "100%",
                    paddingLeft: 12,
                    paddingRight: 12,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <CtrlBtn
                    testID="lyrics-shuffle"
                    icon="shuffle"
                    size={20}
                    label="随机播放"
                    active={shuffle()}
                    onPress={toggleShuffle}
                  />
                  <CtrlBtn testID="lyrics-prev" icon="prev" size={28} label="上一首" onPress={prev} />
                  <View
                    testID="lyrics-play"
                    role="button"
                    accessibilityLabel={isPlaying() ? "暂停" : "播放"}
                    accessibilityState={{ pressed: isPlaying() }}
                    onPress={togglePlay}
                    activeStyle={{ opacity: 0.9, scale: 0.95 }}
                    style={{
                      width: 56,
                      height: 56,
                      flexShrink: 0,
                      borderRadius: 28,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: t().accent,
                      boxShadow: t().playMidShadow,
                    }}
                  >
                    <Icon name={isPlaying() ? "pause" : "play"} size={26} color={t().accentInk} />
                  </View>
                  <CtrlBtn testID="lyrics-next" icon="next" size={28} label="下一首" onPress={next} />
                  <CtrlBtn
                    testID="lyrics-timer"
                    icon="timer"
                    size={20}
                    label="定时关闭"
                    onPress={() => showToast("示例数据：定时关闭暂未开放")}
                  />
                </View>

                <View
                  onLayout={markEntered}
                  style={{
                    marginTop: 24,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    flexWrap: "wrap",
                    ...enterStyle(entered(), { y: 10, delay: 80, duration: 420 }),
                  }}
                >
                  <View
                    testID="lyrics-like"
                    role="button"
                    accessibilityLabel={likedNow() ? "取消喜欢" : "喜欢"}
                    accessibilityState={{ pressed: likedNow(), disabled: !hasCurrentTrack() }}
                    disabled={!hasCurrentTrack()}
                    onPress={onToggleLike}
                    activeStyle={{ opacity: 0.75 }}
                    style={{
                      height: 36,
                      paddingLeft: 14,
                      paddingRight: 14,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      borderRadius: 999,
                      backgroundColor: likedNow() ? t().accentSoft : t().surface,
                      borderWidth: 1,
                      borderColor: likedNow() ? t().accentBorderSoft : t().line2,
                    }}
                  >
                    <Icon name={likedNow() ? "heart-fill" : "heart"} size={16} color={likedNow() ? t().accent : t().text2} />
                    <Text
                      style={{
                        fontSize: 12,
                        letterSpacing: 0.24,
                        lineHeight: 16,
                        color: likedNow() ? t().accent : t().text2,
                      }}
                    >
                      {likedNow() ? "已喜欢" : "喜欢"}
                    </Text>
                  </View>
                  <View
                    role="button"
                    accessibilityLabel="定时关闭"
                    onPress={() => showToast("示例数据：定时关闭暂未开放")}
                    activeStyle={{ opacity: 0.75 }}
                    style={{
                      height: 36,
                      paddingLeft: 14,
                      paddingRight: 14,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      borderRadius: 999,
                      backgroundColor: t().surface,
                      borderWidth: 1,
                      borderColor: t().line2,
                    }}
                  >
                    <Icon name="timer" size={16} color={t().text2} />
                    <Text style={{ fontSize: 12, letterSpacing: 0.24, lineHeight: 16, color: t().text2 }}>定时</Text>
                  </View>
                </View>
              </View>

              {/* 右侧：毛玻璃歌词面板 */}
              <View
                onLayout={markEntered}
                style={{
                  width: 504,
                  maxWidth: "46%",
                  alignSelf: "stretch",
                  ...enterStyle(entered(), { x: 26, delay: 100, duration: 480 }),
                  minHeight: 0,
                  paddingTop: 28,
                  paddingBottom: 20,
                  paddingLeft: 34,
                  paddingRight: 34,
                  borderRadius: 30,
                  backgroundColor: t().isLight ? "rgba(255, 255, 255, 0.68)" : "rgba(13, 13, 20, 0.55)",
                  borderWidth: 1,
                  borderColor: t().isLight ? t().line2 : "rgba(245, 239, 228, 0.1)",
                  backdropFilter: "blur(30px) saturate(1.2)",
                  boxShadow: t().isLight
                    ? "0 30px 60px -40px rgba(21, 33, 30, 0.35)"
                    : "0 44px 90px -44px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(245, 239, 228, 0.07)",
                }}
              >
                <View
                  style={{
                    flexShrink: 0,
                    flexDirection: "row",
                    alignItems: "flex-end",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <View>
                    <Text
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        letterSpacing: 1.7,
                        lineHeight: 14,
                        color: t().accent,
                      }}
                    >
                      LYRICS
                    </Text>
                    <Text
                      style={{
                        marginTop: 5,
                        fontFamily: FONT_SERIF,
                        fontWeight: 700,
                        fontSize: 23,
                        letterSpacing: 1.15,
                        lineHeight: 29,
                        color: t().text,
                      }}
                    >
                      歌词
                    </Text>
                  </View>
                  <If when={hasTranslation()}>
                    <View
                      testID="lyrics-translation"
                      role="button"
                      accessibilityLabel={showTranslation() ? "隐藏翻译" : "显示翻译"}
                      accessibilityState={{ pressed: showTranslation() }}
                      onPress={() => showTranslation.set(!showTranslation())}
                      activeStyle={{ opacity: 0.7 }}
                      style={{
                        height: 32,
                        minWidth: 46,
                        paddingLeft: 12,
                        paddingRight: 12,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        borderRadius: 999,
                        backgroundColor: showTranslation() ? t().accentSoft : t().surface,
                        borderWidth: 1,
                        borderColor: showTranslation() ? t().accentBorderSoft : t().line2,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: FONT_SERIF,
                          fontSize: 12.5,
                          fontWeight: 600,
                          lineHeight: 17,
                          color: showTranslation() ? t().accent : t().text2,
                        }}
                      >
                        译文
                      </Text>
                    </View>
                  </If>
                </View>

                <If when={!!lyricsRes.error()}>
                  <View
                    style={{
                      flex: 1,
                      minHeight: 0,
                      alignItems: "center",
                      justifyContent: "center",
                      paddingLeft: 10,
                      paddingRight: 10,
                      gap: 8,
                    }}
                  >
                    <Text style={emptyNoteStyle()}>歌词加载失败</Text>
                    <If when={!!errorDetail()}>
                      <Text style={{ marginTop: -8, fontSize: 12, lineHeight: 17, color: t().text3, textAlign: "center" }}>
                        {errorDetail()}
                      </Text>
                    </If>
                    <View
                      testID="lyrics-retry"
                      role="button"
                      accessibilityLabel="重试"
                      onPress={() => lyricsRes.refetch()}
                      activeStyle={{ opacity: 0.7 }}
                      style={{
                        paddingTop: 8,
                        paddingBottom: 8,
                        paddingLeft: 20,
                        paddingRight: 20,
                        borderRadius: 999,
                        backgroundColor: t().isLight ? "rgba(21, 33, 30, 0.06)" : "rgba(245, 239, 228, 0.08)",
                        borderWidth: 1,
                        borderColor: t().line2,
                      }}
                    >
                      <Text style={{ fontFamily: FONT_SERIF, fontSize: 13, fontWeight: 700, lineHeight: 18, color: t().text }}>
                        重试
                      </Text>
                    </View>
                  </View>
                </If>

                <If when={!lyricsRes.error() && !!stateMessage()}>
                  <View style={{ flex: 1, minHeight: 0, alignItems: "center", justifyContent: "center" }}>
                    <Text testID="lyrics-state" style={emptyNoteStyle()}>
                      {stateMessage()}
                    </Text>
                  </View>
                </If>

                <If when={!lyricsRes.error() && !stateMessage()}>
                  <Scroll
                    ref={scroller}
                    scrollbar={false}
                    onLayout={(e) => boxH.set(e.bounds.size.height)}
                    onScroll={(e) => scrollY.set(e.offset.y)}
                    onScrollDragStart={holdFollow}
                    onScrollDragEnd={pauseFollow}
                    onMomentumStart={holdFollow}
                    onMomentumEnd={pauseFollow}
                    onWheel={pauseFollow}
                    onMoveShouldSetResponder={onMouseDragStart}
                    onResponderGrant={onMouseDragGrant}
                    onResponderMove={onMouseDragMove}
                    onResponderRelease={onMouseDragEnd}
                    onResponderTerminate={onMouseDragEnd}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      marginTop: 14,
                      maskImage: "linear-gradient(180deg, transparent 0%, #000 13%, #000 88%, transparent 100%)",
                    }}
                    contentStyle={{
                      alignItems: "flex-start",
                      gap: 15,
                      paddingLeft: 22,
                      paddingRight: 4,
                    }}
                  >
                    <View style={{ width: 1, height: spacerHeight(), flexShrink: 0 }} />
                    <Each of={lines()} key="index">
                      {(line, i) => {
                        const state = (): LineState => {
                          const active = activeIndex();
                          const k = i();
                          if (k < active) return "past";
                          if (k === active) return "active";
                          return "next";
                        };
                        return (
                          <View
                            testID={`lyric-line-${i()}`}
                            role="button"
                            accessibilityLabel={line().text}
                            accessibilityState={{ selected: state() === "active" }}
                            onPress={() => repeatSeek(i())}
                            onLayout={(e) => {
                              const b = e.bounds;
                              layouts.set({ ...layouts(), [i()]: { y: b.origin.y, height: b.size.height } });
                            }}
                            activeStyle={{ opacity: 0.8 }}
                            style={lineRowStyle(state(), true)}
                          >
                            <Text style={lineTextStyle(state(), true)}>{line().text}</Text>
                            <If when={showTranslation() && !!line().translation}>
                              <Text style={translationStyle(true)}>{line().translation}</Text>
                            </If>
                            <View
                              style={{
                                position: "absolute",
                                left: -22,
                                top: 5,
                                width: 4,
                                height: 30,
                                borderRadius: 99,
                                backgroundColor: t().accent,
                                boxShadow: t().isLight
                                  ? "0 0 12px rgba(184, 60, 11, 0.45)"
                                  : "0 0 16px rgba(255, 107, 61, 0.9)",
                                pointerEvents: "none",
                                opacity: state() === "active" ? 1 : 0,
                                translate: state() === "active" ? [0, 0] : [-6, 0],
                                scale: state() === "active" ? 1 : 0.5,
                                ...switchTransition("opacity, transform", 360),
                              }}
                            />
                          </View>
                        );
                      }}
                    </Each>
                    <View style={{ width: 1, height: spacerHeight(), flexShrink: 0 }} />
                  </Scroll>
                </If>

                <View
                  style={{
                    flexShrink: 0,
                    marginTop: 14,
                    paddingTop: 14,
                    borderTopWidth: 1,
                    borderTopColor: t().line,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                  }}
                >
                  <Text
                    style={{
                      numberOfLines: 1,
                      flexShrink: 1,
                      fontSize: 11.5,
                      letterSpacing: 0.57,
                      lineHeight: 16,
                      color: t().text3,
                    }}
                  >
                    {hasCurrentTrack() ? `${currentTrack().artist} · ${currentTrack().album}` : "SHIYIN"}
                  </Text>
                  <Text
                    style={{
                      numberOfLines: 1,
                      flexShrink: 0,
                      fontSize: 11.5,
                      letterSpacing: 0.57,
                      lineHeight: 16,
                      color: t().text3,
                    }}
                  >
                    点击任意一句跳转到该句
                  </Text>
                </View>
              </View>
            </View>
          </View>
        </If>

        {/* ---------- 手机端歌词 ---------- */}
        <If when={!isDesktop()}>
          <View
            style={{
              flex: 1,
              minHeight: 0,
              width: "100%",
              maxWidth: isWideMobile() ? 560 : undefined,
              alignSelf: "center",
              paddingTop: titleBarInset(),
            }}
          >
            <View
              sharedElement="now-head"
              sharedTransition={morphTransition(360)}
              style={{
                height: 46,
                paddingLeft: 12,
                paddingRight: 12,
                flexShrink: 0,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <IconButton testID="lyrics-close" icon="chev-down" label="收起歌词" iconSize={24} onPress={closeLyrics} />
              <View style={{ flex: 1, minWidth: 0, paddingLeft: 8, paddingRight: 8, alignItems: "center" }}>
                <Text
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: 2.2,
                    lineHeight: 14,
                    color: t().text3,
                  }}
                >
                  歌词 · LYRICS
                </Text>
                <Text
                  style={{ numberOfLines: 1,
                    marginTop: 3,
                    fontSize: 12,
                    letterSpacing: 0.36,
                    lineHeight: 16,
                    color: t().text2,
                  }}
                >
                  {currentTrack().title}
                </Text>
              </View>
              <IconButton
                testID="lyrics-share"
                icon="share"
                label="分享"
                iconSize={21}
                onPress={() => showToast("分享文案已复制（示例）")}
              />
            </View>

            <View style={chipStyle()}>
              <Cover
                coverArt={currentTrack().coverArt}
                art="night"
                size={46}
                radius={13}
                sharedElement="now-cover"
                sharedTransition={morphTransition(560)}
              />
              <View
                sharedElement="now-info"
                sharedTransition={morphTransition(500)}
                style={{ flex: 1, minWidth: 0 }}
              >
                <Text
                  style={{ numberOfLines: 1,
                    fontFamily: FONT_SERIF,
                    fontWeight: 700,
                    fontSize: 15,
                    letterSpacing: 0.6,
                    lineHeight: 20,
                    color: t().text,
                  }}
                >
                  {currentTrack().title}
                </Text>
                <Text
                  style={{ numberOfLines: 1,
                    marginTop: 2,
                    fontSize: 11.5,
                    lineHeight: 15,
                    color: t().text3,
                  }}
                >
                  {`${currentTrack().artist} · ${currentTrack().album}`}
                </Text>
              </View>
              <If when={hasTranslation()}>
                <View
                  testID="lyrics-translation"
                  role="button"
                  accessibilityLabel={showTranslation() ? "隐藏翻译" : "显示翻译"}
                  accessibilityState={{ pressed: showTranslation() }}
                  onPress={() => showTranslation.set(!showTranslation())}
                  activeStyle={{ opacity: 0.6 }}
                  style={{
                    width: 34,
                    height: 34,
                    flexShrink: 0,
                    borderRadius: 17,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: t().isLight ? "rgba(21, 33, 30, 0.05)" : "rgba(245, 239, 228, 0.06)",
                    borderWidth: 1,
                    borderColor: t().line2,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: FONT_SERIF,
                      fontSize: 13,
                      fontWeight: 700,
                      lineHeight: 17,
                      color: showTranslation() ? t().text : t().text3,
                    }}
                  >
                    译
                  </Text>
                </View>
              </If>
            </View>

            <If when={!!lyricsRes.error()}>
              <View
                style={{
                  flex: 1,
                  minHeight: 0,
                  alignItems: "center",
                  justifyContent: "center",
                  paddingLeft: 18,
                  paddingRight: 18,
                  gap: 8,
                }}
              >
                <Text style={emptyNoteStyle()}>歌词加载失败</Text>
                <If when={!!errorDetail()}>
                  <Text style={{ marginTop: -8, fontSize: 12, lineHeight: 17, color: t().text3, textAlign: "center" }}>
                    {errorDetail()}
                  </Text>
                </If>
                <View
                  testID="lyrics-retry"
                  role="button"
                  accessibilityLabel="重试"
                  onPress={() => lyricsRes.refetch()}
                  activeStyle={{ opacity: 0.7 }}
                  style={{
                    paddingTop: 8,
                    paddingBottom: 8,
                    paddingLeft: 20,
                    paddingRight: 20,
                    borderRadius: 999,
                    backgroundColor: t().isLight ? "rgba(21, 33, 30, 0.06)" : "rgba(245, 239, 228, 0.08)",
                    borderWidth: 1,
                    borderColor: t().line2,
                  }}
                >
                  <Text style={{ fontFamily: FONT_SERIF, fontSize: 13, fontWeight: 700, lineHeight: 18, color: t().text }}>
                    重试
                  </Text>
                </View>
              </View>
            </If>

            <If when={!lyricsRes.error() && !!stateMessage()}>
              <View
                style={{
                  flex: 1,
                  minHeight: 0,
                  alignItems: "center",
                  justifyContent: "center",
                  paddingLeft: 18,
                  paddingRight: 18,
                }}
              >
                <Text testID="lyrics-state" style={emptyNoteStyle()}>
                  {stateMessage()}
                </Text>
              </View>
            </If>

            <If when={!lyricsRes.error() && !stateMessage()}>
              <Scroll
                ref={scroller}
                scrollbar={false}
                onLayout={(e) => {
                  boxH.set(e.bounds.size.height);
                  markListEntered();
                }}
                onScroll={(e) => scrollY.set(e.offset.y)}
                onScrollDragStart={holdFollow}
                onScrollDragEnd={pauseFollow}
                onMomentumStart={holdFollow}
                onMomentumEnd={pauseFollow}
                onWheel={pauseFollow}
                onMoveShouldSetResponder={onMouseDragStart}
                onResponderGrant={onMouseDragGrant}
                onResponderMove={onMouseDragMove}
                onResponderRelease={onMouseDragEnd}
                onResponderTerminate={onMouseDragEnd}
                style={{
                  flex: 1,
                  minHeight: 0,
                  marginTop: 6,
                  maskImage: "linear-gradient(180deg, transparent 0%, #000 14%, #000 87%, transparent 100%)",
                  ...enterStyle(listEntered(), { y: 18, delay: 110, duration: 460 }),
                }}
                contentStyle={{
                  alignItems: "center",
                  gap: 13,
                  paddingLeft: 18,
                  paddingRight: 18,
                }}
              >
                <View style={{ width: 1, height: spacerHeight(), flexShrink: 0 }} />
                <Each of={lines()} key="index">
                  {(line, i) => {
                    const state = (): LineState => {
                      const active = activeIndex();
                      const k = i();
                      if (k < active) return "past";
                      if (k === active) return "active";
                      return "next";
                    };
                    return (
                      <View
                        testID={`lyric-line-${i()}`}
                        role="button"
                        accessibilityLabel={line().text}
                        accessibilityState={{ selected: state() === "active" }}
                        onPress={() => repeatSeek(i())}
                        onLayout={(e) => {
                          const b = e.bounds;
                          layouts.set({ ...layouts(), [i()]: { y: b.origin.y, height: b.size.height } });
                        }}
                        activeStyle={{ opacity: 0.8 }}
                        style={lineRowStyle(state(), false)}
                      >
                        <Text style={lineTextStyle(state(), false)}>{line().text}</Text>
                        <If when={showTranslation() && !!line().translation}>
                          <Text style={translationStyle(false)}>{line().translation}</Text>
                        </If>
                        <View
                          style={{
                            position: "absolute",
                            left: 0,
                            right: 0,
                            bottom: 0,
                            alignItems: "center",
                            pointerEvents: "none",
                          }}
                        >
                          <View
                            style={{
                              width: 22,
                              height: 3,
                              borderRadius: 99,
                              backgroundColor: t().accent,
                              boxShadow: t().isLight
                                ? "0 0 12px rgba(184, 60, 11, 0.45)"
                                : "0 0 14px rgba(255, 107, 61, 0.9)",
                              opacity: state() === "active" ? 1 : 0,
                              scale: state() === "active" ? 1 : 0.3,
                              ...switchTransition("opacity, transform", 360),
                            }}
                          />
                        </View>
                      </View>
                    );
                  }}
                </Each>
                <View style={{ width: 1, height: spacerHeight(), flexShrink: 0 }} />
              </Scroll>
            </If>

            <View
              style={{
                flexShrink: 0,
                paddingLeft: 24,
                paddingRight: 24,
                paddingBottom: Math.max(safeArea().bottom, 14),
              }}
            >
              <WaveBar
                testID="lyrics-wave"
                sharedElement="now-wave"
                sharedTransition={morphTransition(460)}
                progress={progress()}
                bars={60}
                seed={6}
                slim
                label="播放进度"
                onSeek={seekRatio}
                style={{ paddingLeft: 6, paddingRight: 6 }}
              />
              <View
                sharedElement="now-controls"
                sharedTransition={morphTransition(460)}
                style={{
                  marginTop: 8,
                  paddingLeft: 4,
                  paddingRight: 4,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <CtrlBtn
                  testID="lyrics-shuffle"
                  icon="shuffle"
                  size={18}
                  label="随机播放"
                  active={shuffle()}
                  sm
                  onPress={toggleShuffle}
                />
                <CtrlBtn testID="lyrics-prev" icon="prev" size={26} label="上一首" onPress={prev} />
                <View
                  testID="lyrics-play"
                  role="button"
                  accessibilityLabel={isPlaying() ? "暂停" : "播放"}
                  accessibilityState={{ pressed: isPlaying() }}
                  onPress={togglePlay}
                  activeStyle={{ opacity: 0.9, scale: 0.95 }}
                  style={{
                    width: 56,
                    height: 56,
                    flexShrink: 0,
                    borderRadius: 28,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: t().accent,
                    boxShadow: t().playMidShadow,
                  }}
                >
                  <Icon name={isPlaying() ? "pause" : "play"} size={22} color={t().accentInk} />
                </View>
                <CtrlBtn testID="lyrics-next" icon="next" size={26} label="下一首" onPress={next} />
                <CtrlBtn
                  testID="lyrics-timer"
                  icon="timer"
                  size={18}
                  label="定时关闭"
                  sm
                  onPress={() => showToast("示例数据：定时关闭暂未开放")}
                />
              </View>
            </View>
          </View>
        </If>
    </View>
  );
}
