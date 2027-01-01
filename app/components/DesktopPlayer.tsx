/* ==========================================================================
   拾音 SHIYIN · 桌面端底部三段式播放条（≥ 1024px，对应 Web 版 DesktopPlayer）
   左：当前曲目 / 喜欢；中：播放控制 + 波形进度；右：歌词、队列、设备与音量。
   ========================================================================== */
import type { TextStyle, ViewStyle } from "nsh";
import { effect, Text, View } from "nsh";
import { formatTime, timeLabelWidth } from "../lib/format";
import { openLyrics, openNowPlaying, topRoute } from "../nav";
import { DESKTOP_PLAYER_HEIGHT, isNarrowDesktop } from "../state/layout";
import {
  currentTrack,
  cycleRepeat,
  duration,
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
  toggleLike,
  togglePlay,
  toggleShuffle,
} from "../state/player";
import { queueSheetOpen, showToast } from "../state/ui";
import { FONT_LATIN, t } from "../theme";
import { Cover } from "./Cover";
import { Icon, type IconName } from "./Icon";
import { VolumeSlider } from "./VolumeSlider";
import { WaveBar } from "./WaveBar";

function barStyle(): ViewStyle {
  const p = t();
  return {
    height: DESKTOP_PLAYER_HEIGHT,
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 20,
    paddingHorizontal: 28,
    backgroundColor: p.bg0,
    borderTopWidth: 1,
    borderTopColor: p.line,
  };
}

const TIME_FONT_SIZE = 14;

/** 时间标签：固定槽宽（按当前曲目总时长预留），进度文字变化时不会挤压中间的进度条 */
function timeStyle(align: "left" | "right"): TextStyle {
  return {
    width: timeLabelWidth(hasCurrentTrack() ? duration() : 0, TIME_FONT_SIZE),
    flexShrink: 0,
    textAlign: align,
    fontFamily: FONT_LATIN,
    fontSize: TIME_FONT_SIZE,
    letterSpacing: 0.42,
    lineHeight: 18,
    color: t().text3,
    fontVariant: ["tabular-nums"],
  };
}

function repeatLabel(): string {
  if (repeat() === "one") return "单曲循环";
  if (repeat() === "off") return "不循环";
  return "列表循环";
}

/** 播放条上的控制按钮（play 为中间的大播放键） */
function BarCtrl(props: {
  testID: string;
  icon: IconName;
  size: number;
  label: string;
  active?: boolean;
  disabled?: boolean;
  play?: boolean;
  onPress: () => void;
}) {
  const box = (): number => (props.play ? 40 : 34);
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: Boolean(props.active ?? (props.play ? isPlaying() : false)), disabled: Boolean(props.disabled) }}
      disabled={props.disabled}
      onPress={props.onPress}
      activeStyle={{ opacity: 0.75, scale: 0.92 }}
      hoverStyle={props.disabled ? undefined : { backgroundColor: props.play ? undefined : t().hover }}
      style={{
        width: box(),
        height: box(),
        flexShrink: 0,
        borderRadius: 999,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: props.play ? t().accent : "transparent",
        boxShadow: props.play ? t().playMidShadow : undefined,
        opacity: props.disabled ? 0.38 : 1,
      }}
    >
      <Icon
        name={props.icon}
        size={props.size}
        color={props.play ? t().accentInk : props.active ? t().accent : t().text2}
      />
    </View>
  );
}

/** 桌面端底部播放条 */
export function DesktopPlayer(props: { hidden?: boolean }) {
  const liked = (): boolean => hasCurrentTrack() && isLiked(currentTrack().id);

  // 进入沉浸页（正在播放 / 歌词）时收起播放条上的右侧队列抽屉
  effect(() => {
    if (props.hidden && queueSheetOpen()) queueSheetOpen.set(false);
  });

  const onLike = (): void => {
    if (hasCurrentTrack()) void toggleLike(currentTrack().id);
  };

  const onLyrics = (): void => {
    if (hasCurrentTrack()) openLyrics();
  };

  const onQueue = (): void => {
    if (!hasCurrentTrack()) return;
    queueSheetOpen.set(!queueSheetOpen());
  };

  return (
    <>
      <If when={!props.hidden}>
        <View testID="desktop-player" accessibilityLabel="播放控制" style={barStyle()}>
          {/* 左：当前曲目 */}
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 }}>
            <If
              when={hasCurrentTrack()}
              else={
                <Text style={{ fontSize: 12.5, letterSpacing: 0.25, lineHeight: 18, color: t().text3 }}>
                  选一首歌，开始今天的聆听
                </Text>
              }
            >
              <View
                testID="dp-open"
                role="button"
                accessibilityLabel="打开正在播放"
                onPress={() => openNowPlaying(false)}
                activeStyle={{ opacity: 0.85 }}
                style={{ width: 52, height: 52, flexShrink: 0, borderRadius: 14, overflow: "hidden" }}
              >
                <Cover coverArt={currentTrack().coverArt} art="night" size={52} radius={14} />
              </View>
              <View
                testID="dp-info"
                role="button"
                accessibilityLabel={`打开正在播放 ${currentTrack().title}`}
                onPress={() => openNowPlaying(false)}
                activeStyle={{ opacity: 0.8 }}
                style={{ flexShrink: 1, minWidth: 0 }}
              >
                <Text
                  style={{
                    numberOfLines: 1,
                    fontSize: 14,
                    fontWeight: 600,
                    lineHeight: 18,
                    color: t().text,
                  }}
                >
                  {currentTrack().title}
                </Text>
                <Text
                  style={{
                    numberOfLines: 1,
                    marginTop: 2,
                    fontSize: 11.5,
                    lineHeight: 15,
                    color: t().text3,
                  }}
                >
                  {`${currentTrack().artist} · ${currentTrack().album}`}
                </Text>
              </View>
              <View
                testID="dp-like"
                role="button"
                accessibilityLabel={liked() ? "取消喜欢" : "喜欢"}
                accessibilityState={{ pressed: liked() }}
                onPress={onLike}
                activeStyle={{ opacity: 0.6 }}
                hoverStyle={{ backgroundColor: t().hover }}
                style={{
                  width: 34,
                  height: 34,
                  flexShrink: 0,
                  marginLeft: 2,
                  borderRadius: 999,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: liked() ? t().accentSoft : "transparent",
                }}
              >
                <Icon name={liked() ? "heart-fill" : "heart"} size={17} color={liked() ? t().accent : t().text2} />
              </View>
            </If>
          </View>

          {/* 中：播放控制 + 波形进度 */}
          <View style={{ flex: 2, minWidth: 0, alignItems: "center", gap: 5 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <BarCtrl
                testID="dp-shuffle"
                icon="shuffle"
                size={17}
                label="随机播放"
                active={shuffle()}
                disabled={!hasCurrentTrack()}
                onPress={toggleShuffle}
              />
              <BarCtrl
                testID="dp-prev"
                icon="prev"
                size={21}
                label="上一首"
                disabled={!hasCurrentTrack()}
                onPress={prev}
              />
              <BarCtrl
                testID="dp-play"
                icon={isPlaying() ? "pause" : "play"}
                size={20}
                label={isPlaying() ? "暂停" : "播放"}
                disabled={!hasCurrentTrack()}
                play
                onPress={togglePlay}
              />
              <BarCtrl
                testID="dp-next"
                icon="next"
                size={21}
                label="下一首"
                disabled={!hasCurrentTrack()}
                onPress={next}
              />
              <BarCtrl
                testID="dp-repeat"
                icon="repeat"
                size={17}
                label={repeatLabel()}
                active={repeat() !== "list"}
                disabled={!hasCurrentTrack()}
                onPress={cycleRepeat}
              />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, width: "100%" }}>
              <Text testID="dp-time-cur" style={timeStyle("right")}>
                {formatTime(hasCurrentTrack() ? position() : 0)}
              </Text>
              <View style={{ flex: 1, minWidth: 0 }}>
                <WaveBar
                  testID="dp-wave"
                  progress={hasCurrentTrack() ? progress() : 0}
                  bars={64}
                  seed={5}
                  label="播放进度"
                  interactive={hasCurrentTrack()}
                  onSeek={seekRatio}
                  style={{ height: 18 }}
                />
              </View>
              <Text testID="dp-time-rem" style={timeStyle("left")}>
                {formatTime(hasCurrentTrack() ? remaining() : 0)}
              </Text>
            </View>
          </View>

          {/* 右：歌词 / 队列 / 设备 / 音量 */}
          <View
            style={{
              flex: 1,
              minWidth: 0,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: 6,
            }}
          >
            <View
              testID="dp-lyrics"
              role="button"
              accessibilityLabel="歌词"
              accessibilityState={{ disabled: !hasCurrentTrack() }}
              disabled={!hasCurrentTrack()}
              onPress={onLyrics}
              activeStyle={{ opacity: 0.7 }}
              hoverStyle={hasCurrentTrack() ? { backgroundColor: t().hover } : undefined}
              style={{
                width: 36,
                height: 36,
                flexShrink: 0,
                borderRadius: 999,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: topRoute()?.name === "lyrics" ? t().accentSoft : t().surface,
                opacity: hasCurrentTrack() ? 1 : 0.38,
              }}
            >
              <Icon
                name="lyrics"
                size={18}
                color={topRoute()?.name === "lyrics" ? t().accent : t().text}
              />
            </View>
            <View
              testID="dp-queue"
              role="button"
              accessibilityLabel="播放队列"
              accessibilityState={{ pressed: queueSheetOpen(), disabled: !hasCurrentTrack() }}
              disabled={!hasCurrentTrack()}
              onPress={onQueue}
              activeStyle={{ opacity: 0.7 }}
              hoverStyle={hasCurrentTrack() ? { backgroundColor: t().hover } : undefined}
              style={{
                width: 36,
                height: 36,
                flexShrink: 0,
                borderRadius: 999,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: queueSheetOpen() ? t().accentSoft : t().surface,
                opacity: hasCurrentTrack() ? 1 : 0.38,
              }}
            >
              <Icon name="queue" size={18} color={queueSheetOpen() ? t().accent : t().text} />
            </View>
            <View
              testID="dp-device"
              role="button"
              accessibilityLabel="播放设备"
              onPress={() => showToast("播放设备切换暂未开放")}
              activeStyle={{ opacity: 0.7 }}
              hoverStyle={{ backgroundColor: t().hover }}
              style={{
                width: 36,
                height: 36,
                flexShrink: 0,
                borderRadius: 999,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: t().surface,
              }}
            >
              <Icon name="headphones" size={18} color={t().text} />
            </View>
            <If when={!isNarrowDesktop()}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginLeft: 8 }}>
                <Icon name="volume" size={17} color={t().text3} />
                <VolumeSlider testID="dp-volume" style={{ width: 96, height: 14, marginLeft: 8 }} />
              </View>
            </If>
          </View>
        </View>
      </If>
    </>
  );
}
