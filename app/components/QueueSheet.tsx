import type { ViewStyle } from "nsh";
import { safeArea, Scroll, signal, Text, View } from "nsh";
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
import { queueSheetOpen } from "../state/ui";
import { isDesktop, isWideMobile } from "../state/layout";
import { FONT_LATIN, FONT_SERIF, t } from "../theme";
import { Cover } from "./Cover";
import { EqBars } from "./EqBars";
import { Icon } from "./Icon";

/** 宽窗口（桌面端与宽屏移动端）：贴右侧满高的抽屉，替代手机端底部弹层 */
function asDrawer(): boolean {
  return isDesktop() || isWideMobile();
}

function sheetStyle(): ViewStyle {
  const p = t();
  if (asDrawer()) {
    // 宽窗口：贴右侧满高抽屉（宽 404）
    return {
      position: "absolute",
      top: 0,
      bottom: 0,
      right: 0,
      width: 404,
      maxWidth: "92%",
      flexDirection: "column",
      borderTopLeftRadius: 24,
      borderBottomLeftRadius: 24,
      backgroundColor: p.bg3,
      backgroundImage: p.sheetBg,
      boxShadow: "-30px 0 80px rgba(0, 0, 0, 0.5)",
    };
  }
  return {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: "88%",
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    backgroundColor: p.bg3,
    backgroundImage: p.sheetBg,
    borderTopWidth: 1,
    borderTopColor: p.line2,
    boxShadow: p.sheetShadow,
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

/** 播放队列底部抽屉（正在播放页内弹出） */
export function QueueSheet() {
  const editing = signal(false);
  const close = (): void => {
    queueSheetOpen.set(false);
  };

  const pick = (idx: number): void => {
    jumpTo(idx);
    close();
  };

  return (
    <Dialog
      open={queueSheetOpen()}
      animation="slide"
      accessibilityLabel="播放队列"
      onOpenChange={(e) => {
        if (!e.open) {
          queueSheetOpen.set(false);
          editing.set(false);
        }
      }}
      backdropStyle={{ backgroundColor: t().backdrop }}
      style={sheetStyle()}
    >
      <View testID="queue-sheet" style={sheetBodyStyle()}>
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
    </Dialog>
  );
}
