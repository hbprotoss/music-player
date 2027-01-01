import type { Signal, ViewStyle } from "nsh";
import { cleanup, effect, keymap, platform, reduceMotion, safeArea, Scroll, signal, Text, untracked, View, windowSize } from "nsh";
import { Dialog } from "nsh/base";
import { formatTime } from "../lib/format";
import {
  autoPlaySimilar,
  currentTrack,
  isPlaying,
  jumpTo,
  removeAt,
  sourceLabel,
  togglePlay,
  toggleShuffle,
  upcoming,
  shuffle,
} from "../state/player";
import { isImmersive } from "../nav";
import { authReady, user } from "../state/session";
import { sidebarEffectiveWidth } from "../state/sidebar";
import { queueSheetOpen } from "../state/ui";
import { DESKTOP_PLAYER_HEIGHT, isDesktop, isWideMobile } from "../state/layout";
import { FONT_LATIN, FONT_SERIF, t } from "../theme";
import { Cover } from "./Cover";
import { EqBars } from "./EqBars";
import { Icon } from "./Icon";

/** 宽窗口（桌面端与宽屏移动端）：贴右侧满高的抽屉，替代手机端底部弹层 */
function asDrawer(): boolean {
  return isDesktop() || isWideMobile();
}

/** 底部播放控制条是否可见：桌面端主界面（非沉浸页）显示底部播放条，登录 / 启动页与沉浸页不显示 */
function playerBarVisible(): boolean {
  return isDesktop() && authReady() && !!user() && !isImmersive();
}

/** 弹层与遮罩需要让出的底部高度：播放条可见时停在播放条上方，不遮挡控制条 */
function bottomInset(): number {
  return playerBarVisible() ? DESKTOP_PLAYER_HEIGHT : 0;
}

/** 由应用自绘入场 / 退场动画的平台：Web 与桌面端（Web 的 Dialog 关闭时直接移除节点；Windows 等桌面端的原生退场是记录图像淡出，和入场的方向对不上）；手机原生端保留系统 Dialog 的 slide 动画 */
function ownMotion(): boolean {
  return platform.os !== "ios" && platform.os !== "android";
}

const SHEET_MS = 320;
const BACKDROP_MS = 200;
/** 与 Web 运行时 Dialog 的 slide 入场一致（自窗口底部上滑） */
const SHEET_EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/** 弹层入场 / 退场：自窗口底部上滑进入，收起时反向滑出并淡出 */
function sheetMotion(entered: boolean, closing: boolean): ViewStyle {
  if (!ownMotion() || reduceMotion()) return {};
  const away = closing || !entered;
  return {
    translate: [0, away ? Math.max(1, windowSize().height) : 0],
    opacity: away ? 0 : 1,
    transitionProperty: "transform, opacity",
    transitionDuration: SHEET_MS,
    transitionTimingFunction: SHEET_EASE,
  };
}

/** 遮罩随弹层淡入 / 淡出；播放条可见时只覆盖内容区，侧栏与底部播放条不被遮挡 */
function backdropStyle(entered: boolean, closing: boolean): ViewStyle {
  const inset = bottomInset();
  const base: ViewStyle = {
    backgroundColor: t().backdrop,
    ...(inset > 0
      ? {
          position: "absolute",
          left: sidebarEffectiveWidth(),
          right: 0,
          top: 0,
          bottom: inset,
        }
      : {}),
  };
  if (!ownMotion() || reduceMotion()) return base;
  const away = closing || !entered;
  return {
    ...base,
    opacity: away ? 0 : 1,
    transitionProperty: "opacity",
    transitionDuration: BACKDROP_MS,
    transitionTimingFunction: "ease",
  };
}

function sheetStyle(entered: boolean, closing: boolean): ViewStyle {
  const p = t();
  const motion = sheetMotion(entered, closing);
  const inset = bottomInset();
  if (asDrawer()) {
    // 宽窗口：贴右侧抽屉（宽 404）；播放条可见时停在播放条上方
    return {
      position: "absolute",
      top: 0,
      bottom: inset,
      right: 0,
      width: 404,
      maxWidth: "92%",
      flexDirection: "column",
      borderTopLeftRadius: 24,
      borderBottomLeftRadius: 24,
      backgroundColor: p.bg3,
      backgroundImage: p.sheetBg,
      boxShadow: "-30px 0 80px rgba(0, 0, 0, 0.5)",
      ...motion,
    };
  }
  return {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: inset,
    maxHeight: "88%",
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    backgroundColor: p.bg3,
    backgroundImage: p.sheetBg,
    borderTopWidth: 1,
    borderTopColor: p.line2,
    boxShadow: p.sheetShadow,
    ...motion,
  };
}

function sheetBodyStyle(): ViewStyle {
  if (asDrawer()) {
    return {
      flex: 1,
      minHeight: 0,
      width: "100%",
      paddingTop: 22,
      paddingBottom: 20,
      paddingLeft: 22,
      paddingRight: 22,
      borderLeftWidth: 1,
      borderLeftColor: t().line2,
    };
  }
  return {
    width: "100%",
    paddingHorizontal: 20,
    paddingBottom: Math.max(safeArea().bottom, 14),
  };
}

/** 队列抽屉内容：Dialog 弹层与桌面端页内浮层共用 */
function QueueSheetPanel(props: {
  editing: Signal<boolean>;
  onEnter: () => void;
  close: () => void;
  pick: (idx: number) => void;
}) {
  const editing = props.editing;
  const close = (): void => props.close();
  const pick = (idx: number): void => props.pick(idx);

  return (
    <View testID="queue-sheet" onLayout={props.onEnter} style={sheetBodyStyle()}>
      <If when={!asDrawer()}>
        <View
          style={{
            width: 38,
            height: 5,
            marginTop: 9,
            borderRadius: 99,
            backgroundColor: t().handle,
            alignSelf: "center",
          }}
        />
      </If>

      <View
        style={{
          marginTop: asDrawer() ? 0 : 12,
          flexDirection: "row",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={{
              fontFamily: FONT_SERIF,
              fontSize: 21,
              fontWeight: 700,
              letterSpacing: 0.84,
              lineHeight: 25,
              color: t().text,
            }}
          >
            播放队列
          </Text>
          <Text style={{ numberOfLines: 1, marginTop: 4, fontSize: 11.5, lineHeight: 15, color: t().text3 }}>
            {sourceLabel()}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <View
            testID="queue-edit"
            role="button"
            accessibilityLabel={editing() ? "完成编辑" : "编辑队列"}
            onPress={() => editing.set(!editing())}
            activeStyle={{ opacity: 0.6 }}
            style={{ paddingVertical: 8, paddingHorizontal: 8 }}
          >
            <Text style={{ fontSize: 13, fontWeight: 600, letterSpacing: 0.26, color: t().accent }}>
              {editing() ? "完成" : "编辑"}
            </Text>
          </View>
          <View
            testID="queue-close"
            role="button"
            accessibilityLabel="关闭播放队列"
            onPress={close}
            activeStyle={{ opacity: 0.6 }}
            style={{
              width: 36,
              height: 36,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 18,
              backgroundColor: asDrawer() ? t().surface : "transparent",
            }}
          >
            <Icon name="close" size={18} color={t().text} />
          </View>
        </View>
      </View>

      <View
        style={{
          marginTop: 14,
          padding: 10,
          flexDirection: "row",
          alignItems: "center",
          gap: 11,
          borderRadius: 18,
          backgroundColor: t().surface,
          borderWidth: 1,
          borderColor: t().line2,
        }}
      >
        <Cover coverArt={currentTrack().coverArt} art="night" size={46} radius={13} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={{ numberOfLines: 1,
              fontSize: 14.5,
              fontWeight: 600,
              letterSpacing: 0.15,
              lineHeight: 19,
              color: t().accent,
            }}
          >
            {currentTrack().title}
          </Text>
          <View style={{ marginTop: 4, flexDirection: "row", alignItems: "center", gap: 6 }}>
            <EqBars size="xs" />
            <Text style={{ numberOfLines: 1, flexShrink: 1, fontSize: 11.5, lineHeight: 15, color: t().text2 }}>
              {`${isPlaying() ? "正在播放" : "已暂停"} · ${currentTrack().artist}`}
            </Text>
          </View>
        </View>
        <View
          testID="queue-toggle"
          role="button"
          accessibilityLabel={isPlaying() ? "暂停" : "播放"}
          onPress={() => togglePlay()}
          activeStyle={{ opacity: 0.75 }}
          style={{
            width: 34,
            height: 34,
            flexShrink: 0,
            borderRadius: 17,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: t().accent,
          }}
        >
          <Icon name={isPlaying() ? "pause" : "play"} size={14} color={t().accentInk} />
        </View>
      </View>

      <View
        style={{
          marginTop: 16,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "baseline" }}>
          <Text style={{ fontSize: 12.5, fontWeight: 600, letterSpacing: 0.25, color: t().text2 }}>
            接下来播放
          </Text>
          <Text
            style={{
              marginLeft: 5,
              fontFamily: FONT_LATIN,
              fontSize: 14,
              fontWeight: 400,
              color: t().text3,
            }}
          >
            {`${upcoming().length} 首`}
          </Text>
        </View>
        <View
          testID="queue-shuffle"
          role="button"
          accessibilityLabel="随机播放"
          accessibilityState={{ pressed: shuffle() }}
          onPress={() => toggleShuffle()}
          activeStyle={{ opacity: 0.6 }}
          style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4, paddingLeft: 8 }}
        >
          <Icon name="shuffle" size={14} color={shuffle() ? t().accent : t().text3} />
          <Text style={{ fontSize: 11.5, fontWeight: 500, color: shuffle() ? t().accent : t().text3 }}>
            随机
          </Text>
        </View>
      </View>

      <If
        when={upcoming().length}
        else={
          <Text style={{ paddingTop: 18, paddingBottom: 10, textAlign: "center", fontSize: 12.5, color: t().text3 }}>
            队列里暂时没有别的歌了
          </Text>
        }
      >
        <Scroll
          scrollbar={false}
          style={asDrawer() ? { marginTop: 4, flex: 1, minHeight: 0 } : { marginTop: 4, maxHeight: 290, flexShrink: 1 }}
        >
          <Each of={upcoming()} key={(item) => `${item.index}-${item.track.id}`}>
            {(item, i) => (
              <View
                testID={`queue-item-${item().index}`}
                role="button"
                accessibilityLabel={`播放 ${item().track.title}`}
                onPress={() => pick(item().index)}
                activeStyle={{ opacity: 0.7 }}
                style={{ flexDirection: "row", alignItems: "center", gap: 10, height: 54 }}
              >
                <View style={{ marginRight: -2 }}>
                  <Icon name="drag" size={18} color={t().text4} />
                </View>
                <Cover coverArt={item().track.coverArt} art="night" size={40} radius={11} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    style={{ numberOfLines: 1,
                      fontSize: 14,
                      fontWeight: 600,
                      letterSpacing: 0.14,
                      lineHeight: 18,
                      color: t().text,
                    }}
                  >
                    {item().track.title}
                  </Text>
                  <Text style={{ numberOfLines: 1, marginTop: 2, fontSize: 11.5, lineHeight: 15, color: t().text3 }}>
                    {`${item().track.artist} · ${item().track.album}`}
                  </Text>
                </View>
                <If
                  when={editing()}
                  else={
                    <Text style={{ fontSize: 12, color: t().text3, fontVariant: ["tabular-nums"] }}>
                      {formatTime(item().track.duration)}
                    </Text>
                  }
                >
                  <View
                    testID={`queue-remove-${item().index}`}
                    role="button"
                    accessibilityLabel={`从队列移除 ${item().track.title}`}
                    onPress={() => removeAt(item().index)}
                    activeStyle={{ opacity: 0.6 }}
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 15,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: t().surface,
                    }}
                  >
                    <Icon name="close" size={14} color={t().text3} />
                  </View>
                </If>
              </View>
            )}
          </Each>
        </Scroll>
      </If>

      <View
        style={{
          marginTop: 6,
          paddingTop: 13,
          borderTopWidth: 1,
          borderTopColor: t().line,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 13, fontWeight: 600, letterSpacing: 0.13, lineHeight: 18, color: t().text }}>
            自动播放相似歌曲
          </Text>
          <Text style={{ marginTop: 2, fontSize: 11, lineHeight: 15, color: t().text3 }}>
            队列结束后，继续推荐同风格曲目
          </Text>
        </View>
        <View
          testID="queue-similar"
          role="switch"
          accessibilityLabel="自动播放相似歌曲"
          accessibilityState={{ checked: autoPlaySimilar() }}
          onPress={() => autoPlaySimilar.set(!autoPlaySimilar())}
          style={{
            position: "relative",
            width: 46,
            height: 27,
            flexShrink: 0,
            borderRadius: 999,
            backgroundColor: autoPlaySimilar() ? t().accent : t().switchOff,
            transitionProperty: "backgroundColor",
            transitionDuration: 200,
          }}
        >
          <View
            style={{
              position: "absolute",
              top: 3,
              left: autoPlaySimilar() ? 22 : 3,
              width: 21,
              height: 21,
              borderRadius: 11,
              backgroundColor: autoPlaySimilar() ? t().accentInk : t().switchKnob,
            }}
          />
        </View>
      </View>
    </View>
  );
}

/** 播放队列抽屉：桌面端底部播放条可见时为页内浮层（不遮挡、不拦截播放条），其余为 Dialog 弹层（手机底部弹层 / 宽窗口右侧抽屉） */
export function QueueSheet() {
  const editing = signal(false);
  // 自绘动画的平台：收起时先保持弹层并播放反向动画，播完再真正关闭（手机原生端由 Dialog 自带的 slide 动画负责）
  const visible = signal(false);
  const closing = signal(false);
  const entered = signal(false);
  let exitTimer: number | undefined;

  const cancelExit = (): void => {
    if (exitTimer !== undefined) {
      clearTimeout(exitTimer);
      exitTimer = undefined;
    }
  };

  effect(() => {
    const open = queueSheetOpen();
    untracked(() => {
      if (open) {
        cancelExit();
        closing.set(false);
        if (!visible()) {
          entered.set(false);
          visible.set(true);
        }
        return;
      }
      if (!visible()) return;
      if (!ownMotion() || reduceMotion()) {
        cancelExit();
        closing.set(false);
        entered.set(false);
        visible.set(false);
        editing.set(false);
        return;
      }
      if (closing()) return;
      closing.set(true);
      exitTimer = setTimeout(() => {
        exitTimer = undefined;
        closing.set(false);
        entered.set(false);
        visible.set(false);
        editing.set(false);
      }, SHEET_MS);
    });
  });

  cleanup(cancelExit);

  /** 入场动画等布局完成后再启动，先画出初始位移再过渡到终点 */
  const markEntered = (): void => {
    if (entered() || !ownMotion() || reduceMotion()) return;
    requestAnimationFrame(() => entered.set(true));
  };

  const close = (): void => {
    queueSheetOpen.set(false);
  };

  const pick = (idx: number): void => {
    jumpTo(idx);
    close();
  };

  // 页内浮层不是模态弹层：Esc 同样收起队列
  effect(() => {
    if (!playerBarVisible() || !visible()) return;
    return keymap.bind("escape", () => close());
  });

  return (
    <If
      when={playerBarVisible()}
      else={
        <Dialog
          open={visible()}
          animation={ownMotion() ? "none" : "slide"}
          closeOnBackdropPress={!ownMotion()}
          closeOnEscape={!ownMotion()}
          closeOnSwipe={!ownMotion()}
          accessibilityLabel="播放队列"
          onCancel={ownMotion() ? close : undefined}
          onOpenChange={(e) => {
            if (!e.open) {
              queueSheetOpen.set(false);
              editing.set(false);
            }
          }}
          backdropStyle={backdropStyle(entered(), closing())}
          backdropTestID="queue-backdrop"
          style={sheetStyle(entered(), closing())}
        >
          <QueueSheetPanel editing={editing} onEnter={markEntered} close={close} pick={pick} />
        </Dialog>
      }
    >
      <If when={visible()}>
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            zIndex: 50,
            pointerEvents: "box-none",
          }}
        >
          <View testID="queue-backdrop" onPress={close} style={backdropStyle(entered(), closing())} />
          <View
            role="dialog"
            accessibilityLabel="播放队列"
            style={sheetStyle(entered(), closing())}
          >
            <QueueSheetPanel editing={editing} onEnter={markEntered} close={close} pick={pick} />
          </View>
        </View>
      </If>
    </If>
  );
}
