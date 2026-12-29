import type { ImageStyle, ScrollRef, TextStyle, ViewStyle } from "nsh";
import { effect, Image, reduceMotion, resource, safeArea, Scroll, signal, Text, View } from "nsh";
import { NavPage } from "nsh/base";
import { ApiError, coverUrl } from "../api/client";
import type { Lyrics, LyricsLine } from "../api/types";
import { fetchLyrics } from "../api/music";
import { Art, Cover } from "../components/Cover";
import { Icon, type IconName } from "../components/Icon";
import { IconButton } from "../components/ui";
import { WaveBar } from "../components/WaveBar";
import { activeLyricIndex, lyricSeekTime } from "../lib/lyrics";
import { closeLyrics } from "../nav";
import {
  currentTrack,
  duration,
  hasCurrentTrack,
  isPlaying,
  next,
  position,
  progress,
  prev,
  seekRatio,
  seekTo,
  shuffle,
  togglePlay,
  toggleShuffle,
} from "../state/player";
import { showToast } from "../state/ui";
import { EASE, FONT_SANS, FONT_SERIF, t } from "../theme";

type LineState = "past" | "active" | "next";

function ambientDeepStyle(): ImageStyle {
  const p = t();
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

function lineRowStyle(state: LineState): ViewStyle {
  return {
    position: "relative",
    flexShrink: 0,
    maxWidth: "100%",
    alignItems: "center",
    paddingBottom: state === "active" ? 13 : 0,
  };
}

function lineTextStyle(state: LineState): TextStyle {
  const p = t();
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
      transitionProperty: "opacity, colors",
      transitionDuration: 350,
      transitionTimingFunction: EASE,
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

function translationStyle(): TextStyle {
  return {
    marginTop: 4,
    fontFamily: FONT_SANS,
    fontSize: 12,
    fontWeight: 500,
    lineHeight: 17,
    letterSpacing: 0,
    color: t().text3,
    textAlign: "center",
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

/** 歌词页：当前句高亮居中，点击任意一句跳转 */
export function LyricsScreen() {
  const showTranslation = signal(true);
  const ambientFailed = signal("");
  const scroller = signal<ScrollRef | undefined>(undefined);
  const boxH = signal(0);
  const layouts = signal<Record<number, { y: number; height: number }>>({});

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
    if (!list[idx] || !lay || box <= 0) return;
    scroller()?.scrollTo({ y: Math.max(0, lay.y + lay.height / 2 - box / 2), animated: !reduceMotion() });
  });

  const ambientCover = (): string => (hasCurrentTrack() ? currentTrack().coverArt ?? "" : "");
  const repeatSeek = (index: number): void => {
    seekTo(lyricSeekTime(lines(), index, duration()));
  };

  return (
    <NavPage headerVisible={false} style={{ flex: 1, backgroundColor: t().bg1 }}>
      <View style={{ flex: 1, backgroundColor: t().bg1, position: "relative", overflow: "hidden" }}>
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            overflow: "hidden",
            pointerEvents: "none",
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
              backgroundImage: t().ambientShadeDeep,
            }}
          />
        </View>

        <View style={{ flex: 1, minHeight: 0 }}>
          <View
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
            <Cover coverArt={currentTrack().coverArt} art="night" size={46} radius={13} />
            <View style={{ flex: 1, minWidth: 0 }}>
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
              onLayout={(e) => boxH.set(e.bounds.size.height)}
              style={{
                flex: 1,
                minHeight: 0,
                marginTop: 6,
                maskImage: "linear-gradient(180deg, transparent 0%, #000 14%, #000 87%, transparent 100%)",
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
                      style={lineRowStyle(state())}
                    >
                      <Text style={lineTextStyle(state())}>{line().text}</Text>
                      <If when={showTranslation() && !!line().translation}>
                        <Text style={translationStyle()}>{line().translation}</Text>
                      </If>
                      <If when={state() === "active"}>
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
                            }}
                          />
                        </View>
                      </If>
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
              progress={progress()}
              bars={60}
              seed={6}
              slim
              label="播放进度"
              onSeek={seekRatio}
              style={{ paddingLeft: 6, paddingRight: 6 }}
            />
            <View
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
      </View>
    </NavPage>
  );
}
