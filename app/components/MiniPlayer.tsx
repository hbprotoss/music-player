import { Text, View } from "nsh";
import { openNowPlaying } from "../nav";
import {
  currentTrack,
  hasCurrentTrack,
  isPlaying,
  next,
  progress,
  togglePlay,
} from "../state/player";
import { t } from "../theme";
import { Cover } from "./Cover";
import { Icon } from "./Icon";

/** 迷你播放条：点击打开正在播放页；右侧按钮可切换为「下一首」或「播放队列」 */
export function MiniPlayer(props: { secondary?: "next" | "queue" }) {
  const secondary = (): "next" | "queue" => props.secondary ?? "next";

  const onSecondary = (): void => {
    if (secondary() === "queue") openNowPlaying(true);
    else next();
  };

  return (
    <If when={hasCurrentTrack()}>
      <View
        testID="mini-player"
        style={{
          position: "relative",
          height: 62,
          borderRadius: 20,
          overflow: "hidden",
          flexDirection: "row",
          alignItems: "center",
          gap: 2,
          paddingLeft: 8,
          paddingRight: 6,
          backgroundColor: t().miniBg,
          borderWidth: 1,
          borderColor: t().line2,
          boxShadow: t().miniShadow,
          backdropFilter: "blur(22px) saturate(1.3)",
        }}
      >
        <View
          style={{
            position: "absolute",
            left: 16,
            right: 16,
            bottom: 0,
            height: 2,
            borderRadius: 2,
            backgroundColor: t().progressTrack,
            pointerEvents: "none",
          }}
        >
          <View
            style={{
              height: "100%",
              width: `${Math.round(progress() * 10000) / 100}%`,
              borderRadius: 2,
              backgroundColor: t().accent,
            }}
          />
        </View>

        <View
          testID="mini-open"
          role="button"
          accessibilityLabel="打开正在播放"
          onPress={() => openNowPlaying(false)}
          activeStyle={{ opacity: 0.8 }}
          style={{
            flex: 1,
            minWidth: 0,
            height: "100%",
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
          }}
        >
          <Cover coverArt={currentTrack().coverArt} art="night" size={46} radius={13} />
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
              {currentTrack().title}
            </Text>
            <Text
              style={{ numberOfLines: 1, marginTop: 2, fontSize: 11.5, lineHeight: 15, color: t().text3 }}
            >
              {`${currentTrack().artist} · ${currentTrack().album}`}
            </Text>
          </View>
        </View>

        <View
          testID="mini-toggle"
          role="button"
          accessibilityLabel={isPlaying() ? "暂停" : "播放"}
          onPress={() => togglePlay()}
          activeStyle={{ opacity: 0.6 }}
          style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18 }}
        >
          <Icon name={isPlaying() ? "pause" : "play"} size={20} color={t().text} />
        </View>
        <View
          testID={secondary() === "queue" ? "mini-queue" : "mini-next"}
          role="button"
          accessibilityLabel={secondary() === "queue" ? "播放队列" : "下一首"}
          onPress={onSecondary}
          activeStyle={{ opacity: 0.6 }}
          style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18 }}
        >
          <Icon name={secondary() === "queue" ? "queue" : "next"} size={19} color={t().text2} />
        </View>
      </View>
    </If>
  );
}
