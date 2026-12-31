import type { GestureResponderEvent, ImageStyle, ViewStyle } from "nsh";
import { Image, reduceMotion, safeArea, Scroll, signal, Text, View, windowSize } from "nsh";
import { coverUrl } from "../api/client";
import { Art, Cover } from "../components/Cover";
import { Icon, type IconName } from "../components/Icon";
import { IconButton, EmptyState } from "../components/ui";
import { VolumeSlider } from "../components/VolumeSlider";
import { WaveBar } from "../components/WaveBar";
import { formatTime } from "../lib/format";
import { formatLabel } from "../lib/media";
import { morphTransition } from "../lib/motion";
import {
  goHome,
  immersiveEnterSlide,
  nowPlayingClosing,
  nowPlayingDragY,
  nowPlayingDragging,
  openLyrics,
  requestCloseImmersive,
} from "../nav";
import { isDesktop, isWideMobile, titleBarInset } from "../state/layout";
import {
  currentTrack,
  cycleRepeat,
  hasCurrentTrack,
  isLiked,
  isPlaying,
  next,
  position,
  prev,
  progress,
  remaining,
  repeat,
  seekRatio,
  shuffle,
  sourceLabel,
  toggleLike,
  togglePlay,
  toggleShuffle,
  volume,
} from "../state/player";
import { queueSheetOpen, showToast } from "../state/ui";
import { EASE, FONT_LATIN, FONT_SERIF, ON_COVER, t } from "../theme";

function ambientArtStyle(): ImageStyle {
  const p = t();
  return {
    position: "absolute",
    left: "-20%",
    top: "-18%",
    width: "140%",
    height: "140%",
    opacity: p.ambientOpacityArt,
    filter: p.ambientFilterArt,
  };
}

function compactLayout(): boolean {
  return windowSize().height <= 700;
}

function repeatLabel(): string {
  if (repeat() === "one") return "单曲循环";
  if (repeat() === "off") return "不循环";
  return "列表循环";
}

function CtrlButton(props: {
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

function UtilButton(props: {
  testID?: string;
  icon: IconName;
  label: string;
  active?: boolean;
  onPress: () => void;
}) {
  const color = (): string => (props.active ? t().accent : t().text3);
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: Boolean(props.active) }}
      onPress={props.onPress}
      activeStyle={{ opacity: 0.7, scale: 0.94 }}
      style={{ width: isDesktop() ? 74 : 58, flexShrink: 0, alignItems: "center", gap: 6 }}
    >
      <Icon name={props.icon} size={21} color={props.active ? t().accent : t().text2} />
      <Text
        style={{
          fontSize: isDesktop() ? 11 : 10.5,
          letterSpacing: 0.52,
          lineHeight: 13,
          color: color(),
        }}
      >
        {props.label}
      </Text>
    </View>
  );
}

/** 正在播放页：手机全屏单列；桌面端（≥ 1024px）左封面 + 右信息与控制的宽屏双栏 */
export function NowPlayingScreen() {
  const ambientFailed = signal("");
  const entered = signal(!immersiveEnterSlide() || reduceMotion());

  const markEntered = (): void => {
    if (entered() || reduceMotion()) {
      entered.set(true);
      return;
    }
    requestAnimationFrame(() => entered.set(true));
  };

  /** 正在播放页自底部上滑进入（420ms），收起时下滑退出（320ms），与 Web 端 view-up / view-down 一致 */
  const slideStyle = (): ViewStyle => {
    if (reduceMotion()) return {};
    const closing = nowPlayingClosing();
    const dragging = nowPlayingDragging();
    const snapBack = !closing && !dragging && entered() && nowPlayingDragY() > 0;
    const offset = closing
      ? windowSize().height
      : dragging
        ? nowPlayingDragY()
        : entered()
          ? 0
          : windowSize().height;
    return {
      translate: [0, offset],
      transitionProperty: "transform",
      transitionDuration: closing ? 320 : dragging ? 0 : snapBack ? 260 : 420,
      transitionTimingFunction: closing ? "cubic-bezier(0.4, 0, 0.7, 1)" : EASE,
    };
  };

  /** 拖动封面下滑返回：超过窗口高度 16%（至少 110px）松手收起，否则回弹 */
  const closeDragThreshold = (): number => Math.max(110, Math.round(windowSize().height * 0.16));
  const dragStartY = signal(0);

  const onDragGrant = (e: GestureResponderEvent): boolean => {
    if (nowPlayingClosing() || reduceMotion()) return false;
    dragStartY.set(e.pageY);
    nowPlayingDragging.set(true);
    nowPlayingDragY.set(0);
    return true;
  };

  const onDragMove = (e: GestureResponderEvent): void => {
    if (!nowPlayingDragging()) return;
    nowPlayingDragY.set(Math.max(0, e.pageY - dragStartY()));
  };

  const onDragRelease = (): void => {
    if (!nowPlayingDragging()) return;
    nowPlayingDragging.set(false);
    const dy = nowPlayingDragY();
    nowPlayingDragY.set(0);
    if (dy > closeDragThreshold()) {
      requestCloseImmersive();
      return;
    }
    // 未到阈值：保留位移作为回弹起点，过渡结束后清零
    if (dy > 0) {
      nowPlayingDragY.set(dy);
      setTimeout(() => nowPlayingDragY.set(0), 280);
    }
  };

  const onDragTerminate = (): void => {
    if (!nowPlayingDragging()) return;
    nowPlayingDragging.set(false);
    nowPlayingDragY.set(0);
  };

  const ambientCover = (): string => (hasCurrentTrack() ? currentTrack().coverArt ?? "" : "");
  const likedNow = (): boolean => hasCurrentTrack() && isLiked(currentTrack().id);
  const coverSize = (): number => {
    const h = windowSize().height;
    return isDesktop() ? Math.min(420, Math.round(h * 0.52)) : Math.min(316, Math.round(h * 0.38));
  };
  const bodyGap = (): number => Math.min(88, Math.max(40, Math.round(windowSize().width * 0.06)));

  const discStyle = (): ImageStyle => {
    const size = coverSize();
    return {
      position: "absolute",
      left: size * 0.139,
      top: size * 0.019,
      width: size * 0.962,
      height: size * 0.962,
      borderRadius: 9999,
      backgroundImage: "repeating-radial-gradient(circle at 50% 50%, #0E0E12 0 2px, #1D1D24 2px 4px)",
      boxShadow: t().discShadow,
      animationName: isPlaying() ? "spin" : undefined,
      animationDuration: 26000,
      animationIterationCount: "infinite",
      animationTimingFunction: "linear",
    };
  };

  const discLabelStyle = (): ImageStyle => {
    const size = coverSize();
    const inset = size * 0.26;
    return {
      position: "absolute",
      left: inset,
      top: inset,
      right: inset,
      bottom: inset,
      borderRadius: 9999,
      alignItems: "center",
      justifyContent: "center",
      backgroundImage: `radial-gradient(circle at 50% 50%, #1A1A22 0 13%, ${t().accent} 13% 60%, #C94A1F 60% 100%)`,
      boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.16)",
    };
  };

  const onToggleLike = (): void => {
    if (hasCurrentTrack()) void toggleLike(currentTrack().id);
  };

  return (
    <View
      onLayout={markEntered}
      style={{ flex: 1, backgroundColor: t().bg1, position: "relative", overflow: "hidden", ...slideStyle() }}
    >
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
            else={<Art art="night" style={ambientArtStyle()} />}
          >
            {() => (
              <Image
                src={coverUrl(ambientCover(), 512)}
                onError={() => ambientFailed.set(ambientCover())}
                style={ambientArtStyle()}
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
              backgroundImage: t().ambientShadeArt,
            }}
          />
        </View>

        <Scroll style={{ flex: 1 }} scrollbar={false} contentStyle={{ flexGrow: 1 }}>
          <View
            style={{
              flex: 1,
              paddingTop: titleBarInset(),
              paddingBottom: isDesktop() ? 44 : Math.max(safeArea().bottom, 14),
            }}
          >
            <View
              sharedElement="now-head"
              sharedTransition={morphTransition(isDesktop() ? 380 : 360)}
              style={{
                height: isDesktop() ? 72 : 46,
                paddingLeft: isDesktop() ? 32 : 12,
                paddingRight: isDesktop() ? 32 : 12,
                flexShrink: 0,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <IconButton
                testID="np-close"
                icon="chev-down"
                label="收起播放页"
                iconSize={24}
                onPress={requestCloseImmersive}
              />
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
                  正在播放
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
                  {hasCurrentTrack() ? sourceLabel() : "暂无歌曲"}
                </Text>
              </View>
              <IconButton
                testID="np-more"
                icon="more"
                label="更多"
                iconSize={22}
                onPress={() => showToast("示例数据：更多操作暂未开放")}
              />
            </View>

            <If
              when={hasCurrentTrack()}
              else={
                <EmptyState
                  testID="np-empty"
                  icon="disc"
                  title="还没有播放中的歌曲"
                  message="去音乐库挑一首喜欢的歌，或从首页心情歌单开始播放。"
                  actionLabel="返回首页"
                  onAction={goHome}
                />
              }
            >
              <View
                style={
                  isDesktop()
                    ? {
                        flex: 1,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: bodyGap(),
                        paddingLeft: 64,
                        paddingRight: 64,
                      }
                    : {
                        flex: 1,
                        flexDirection: "column",
                        alignItems: isWideMobile() ? "center" : undefined,
                      }
                }
              >
                {/* 封面 + 黑胶 */}
                <View
                  style={{
                    marginTop: isDesktop() ? 0 : compactLayout() ? 10 : 26,
                    flexShrink: 0,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <View
                    testID="np-cover-drag"
                    onStartShouldSetResponder={() => !nowPlayingClosing() && !reduceMotion()}
                    onResponderGrant={onDragGrant}
                    onResponderMove={onDragMove}
                    onResponderRelease={onDragRelease}
                    onResponderTerminate={onDragTerminate}
                    style={{ position: "relative", width: coverSize(), height: coverSize() }}
                  >
                    <View
                      sharedElement={isDesktop() ? "now-disc" : undefined}
                      sharedTransition={morphTransition(580)}
                      style={discStyle()}
                    >
                      <View style={discLabelStyle()}>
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
                      size={coverSize()}
                      radius={28}
                      sharedElement="now-cover"
                      sharedTransition={morphTransition(isDesktop() ? 580 : 560)}
                      style={{ zIndex: 2, boxShadow: t().coverShadowNp }}
                    >
                      <View
                        style={{
                          position: "absolute",
                          left: 12,
                          top: 12,
                          zIndex: 2,
                          height: 24,
                          paddingLeft: 10,
                          paddingRight: 10,
                          borderRadius: 999,
                          flexDirection: "row",
                          alignItems: "center",
                          backgroundColor: "rgba(8, 8, 12, 0.48)",
                          borderWidth: 1,
                          borderColor: "rgba(245, 239, 228, 0.2)",
                          backdropFilter: "blur(12px)",
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            letterSpacing: 0.8,
                            lineHeight: 14,
                            color: ON_COVER,
                          }}
                        >
                          {formatLabel(currentTrack())}
                        </Text>
                      </View>
                    </Cover>
                  </View>
                </View>

                {/* 信息 / 波形 / 控制 / 工具 */}
                <View
                  style={
                    isDesktop()
                      ? { width: 480, flexShrink: 1, minWidth: 0 }
                      : { flex: 1, width: "100%", maxWidth: isWideMobile() ? 560 : undefined, minWidth: 0 }
                  }
                >
                  <View
                    style={{
                      marginTop: isDesktop() ? 0 : compactLayout() ? 14 : 28,
                      paddingLeft: isDesktop() ? 0 : 26,
                      paddingRight: isDesktop() ? 0 : 26,
                      flexShrink: 0,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: isDesktop() ? 16 : 12,
                    }}
                  >
                    <View
                      sharedElement="now-info"
                      sharedTransition={morphTransition(isDesktop() ? 520 : 500)}
                      style={{ flex: 1, minWidth: 0 }}
                    >
                      <Text
                        style={{ numberOfLines: 1,
                          fontFamily: FONT_SERIF,
                          fontWeight: 800,
                          fontSize: isDesktop() ? 38 : 27,
                          letterSpacing: isDesktop() ? 1.52 : 1.08,
                          lineHeight: isDesktop() ? 48 : 34,
                          color: t().text,
                        }}
                      >
                        {currentTrack().title}
                      </Text>
                      <Text
                        style={{ numberOfLines: 1,
                          marginTop: isDesktop() ? 8 : 6,
                          fontSize: isDesktop() ? 14.5 : 13.5,
                          letterSpacing: 0.27,
                          lineHeight: 19,
                          color: t().text2,
                        }}
                      >
                        {`${currentTrack().artist} · 专辑《${currentTrack().album}》`}
                      </Text>
                    </View>
                    <IconButton
                      testID="np-like"
                      icon={likedNow() ? "heart-fill" : "heart"}
                      label={likedNow() ? "取消喜欢" : "喜欢"}
                      variant="round44"
                      iconSize={20}
                      active={likedNow()}
                      onPress={onToggleLike}
                    />
                  </View>

                  <View
                    style={{
                      marginTop: isDesktop() ? 26 : compactLayout() ? 14 : 26,
                      paddingLeft: isDesktop() ? 0 : 26,
                      paddingRight: isDesktop() ? 0 : 26,
                      flexShrink: 0,
                    }}
                  >
                    <WaveBar
                      testID="np-wave"
                      sharedElement="now-wave"
                      sharedTransition={morphTransition(isDesktop() ? 480 : 460)}
                      progress={progress()}
                      bars={54}
                      seed={3}
                      label="播放进度"
                      onSeek={seekRatio}
                    />
                    <View
                      style={{
                        marginTop: 9,
                        flexDirection: "row",
                        alignItems: "baseline",
                        justifyContent: "space-between",
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: FONT_LATIN,
                          fontSize: isDesktop() ? 19 : 17,
                          letterSpacing: 0.51,
                          lineHeight: isDesktop() ? 20 : 18,
                          color: t().text,
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {formatTime(position())}
                      </Text>
                      <Text
                        style={{
                          fontFamily: FONT_LATIN,
                          fontSize: isDesktop() ? 19 : 17,
                          letterSpacing: 0.51,
                          lineHeight: isDesktop() ? 20 : 18,
                          color: t().text3,
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {`-${formatTime(remaining())}`}
                      </Text>
                    </View>
                  </View>

                  <View
                    sharedElement="now-controls"
                    sharedTransition={morphTransition(isDesktop() ? 480 : 460)}
                    style={{
                      marginTop: isDesktop() ? 18 : compactLayout() ? 8 : 20,
                      paddingLeft: isDesktop() ? 8 : 26,
                      paddingRight: isDesktop() ? 8 : 26,
                      flexShrink: 0,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <CtrlButton
                      testID="np-shuffle"
                      icon="shuffle"
                      size={21}
                      label="随机播放"
                      active={shuffle()}
                      onPress={toggleShuffle}
                    />
                    <CtrlButton testID="np-prev" icon="prev" size={30} label="上一首" onPress={prev} />
                    <View
                      testID="np-play"
                      role="button"
                      accessibilityLabel={isPlaying() ? "暂停" : "播放"}
                      accessibilityState={{ pressed: isPlaying() }}
                      onPress={togglePlay}
                      activeStyle={{ opacity: 0.9, scale: 0.95 }}
                      style={{
                        width: 72,
                        height: 72,
                        flexShrink: 0,
                        borderRadius: 36,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: t().accent,
                        boxShadow: t().playBigShadow,
                      }}
                    >
                      <Icon name={isPlaying() ? "pause" : "play"} size={28} color={t().accentInk} />
                    </View>
                    <CtrlButton testID="np-next" icon="next" size={30} label="下一首" onPress={next} />
                    <CtrlButton
                      testID="np-repeat"
                      icon="repeat"
                      size={21}
                      label={repeatLabel()}
                      active={repeat() === "one"}
                      onPress={cycleRepeat}
                    />
                  </View>

                  {/* 音量：移动端贴近底部工具栏，桌面端位于播放控制与工具栏之间 */}
                  <View
                    style={{
                      marginTop: isDesktop() ? 20 : "auto",
                      paddingTop: isDesktop() ? 0 : compactLayout() ? 10 : 18,
                      paddingLeft: isDesktop() ? 8 : 26,
                      paddingRight: isDesktop() ? 8 : 26,
                      flexShrink: 0,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <Icon name="volume" size={17} color={t().text3} />
                    <VolumeSlider testID="np-volume" style={{ flex: 1, height: 32 }} />
                    <Text
                      style={{
                        width: 34,
                        textAlign: "right",
                        fontFamily: FONT_LATIN,
                        fontSize: 12,
                        letterSpacing: 0.36,
                        lineHeight: 16,
                        color: t().text3,
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {`${Math.round(volume() * 100)}%`}
                    </Text>
                  </View>

                  <View
                    style={{
                      marginTop: isDesktop() ? 24 : compactLayout() ? 6 : 12,
                      paddingLeft: isDesktop() ? 8 : 30,
                      paddingRight: isDesktop() ? 8 : 30,
                      flexShrink: 0,
                      flexDirection: "row",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                    }}
                  >
                    <UtilButton testID="np-lyrics" icon="lyrics" label="歌词" onPress={openLyrics} />
                    <UtilButton
                      icon="timer"
                      label="定时"
                      onPress={() => showToast("示例数据：定时关闭暂未开放")}
                    />
                    <UtilButton
                      icon="share"
                      label="分享"
                      onPress={() => showToast("分享文案已复制（示例）")}
                    />
                    <UtilButton
                      testID="np-queue"
                      icon="queue"
                      label="队列"
                      active={queueSheetOpen()}
                      onPress={() => queueSheetOpen.set(true)}
                    />
                  </View>
                </View>
              </View>
            </If>
          </View>
        </Scroll>
      </View>
  );
}
