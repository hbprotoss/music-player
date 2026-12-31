import { Text, View } from "nsh";
import type { Track } from "../api/types";
import { formatTime } from "../lib/format";
import { isDesktop } from "../state/layout";
import { currentTrack, isLiked, isPlaying, toggleLike } from "../state/player";
import { t } from "../theme";
import { Cover } from "./Cover";
import { EqBars } from "./EqBars";
import { Highlight } from "./Highlight";
import { Icon } from "./Icon";

/** 歌曲列表行（封面 / 标题·歌手·专辑 / 时长 / 喜欢） */
export function TrackRow(props: {
  track: Track;
  /** 提供时替代默认的「歌手 · 专辑」副标题 */
  subtitle?: string;
  query?: string;
  likeButton?: boolean;
  divider?: boolean;
  onPlay: (track: Track) => void;
}) {
  const isCurrent = (): boolean => currentTrack().id === props.track.id;
  const playing = (): boolean => isCurrent() && isPlaying();
  const liked = (): boolean => isLiked(props.track.id);

  return (
    <View
      testID={`track-${props.track.id}`}
      role="button"
      accessibilityLabel={`播放 ${props.track.title} - ${props.track.artist}`}
      onPress={() => props.onPlay(props.track)}
      activeStyle={{ opacity: 0.75 }}
      hoverStyle={isDesktop() ? { backgroundColor: t().hover } : undefined}
      style={{
        position: "relative",
        flexDirection: "row",
        alignItems: "center",
        gap: isDesktop() ? 14 : 12,
        paddingVertical: isDesktop() ? 8 : 6,
        paddingHorizontal: isDesktop() ? 12 : 0,
        marginHorizontal: isDesktop() ? -12 : 0,
        borderRadius: isDesktop() ? 14 : 0,
      }}
    >
      <If when={props.divider && !isDesktop()}>
        <View
          style={{
            position: "absolute",
            left: 58,
            right: 0,
            top: 0,
            height: 1,
            backgroundColor: t().line,
            pointerEvents: "none",
          }}
        />
      </If>
      <Cover coverArt={props.track.coverArt} art="night" size={46} radius={13} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
          <Text
            style={{ numberOfLines: 1,
              flexShrink: 1,
              fontSize: 14.5,
              fontWeight: 600,
              letterSpacing: 0.15,
              lineHeight: 19,
              color: isCurrent() ? t().accent : t().text,
            }}
          >
            <Highlight text={props.track.title} query={props.query} />
          </Text>
          <If when={playing()}>
            <EqBars size="xs" />
          </If>
        </View>
        <Text
          style={{ numberOfLines: 1,
            marginTop: 3,
            fontSize: 12,
            lineHeight: 16,
            color: t().text3,
          }}
        >
          <Highlight
            text={props.subtitle ?? `${props.track.artist} · ${props.track.album}`}
            query={props.query}
          />
        </Text>
      </View>
      <View style={{ flexShrink: 0, flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Text
          style={{
            fontSize: 12.5,
            lineHeight: 17,
            color: isCurrent() ? t().accent : t().text3,
            fontVariant: ["tabular-nums"],
          }}
        >
          {formatTime(props.track.duration)}
        </Text>
        <If
          when={props.likeButton}
          else={
            <View style={{ width: 26, height: 28, alignItems: "center", justifyContent: "center" }}>
              <Icon name="more" size={17} color={t().text4} />
            </View>
          }
        >
          <View
            testID={`track-like-${props.track.id}`}
            role="button"
            accessibilityLabel={liked() ? "取消喜欢" : "喜欢"}
            accessibilityState={{ pressed: liked() }}
            onPress={() => {
              void toggleLike(props.track.id);
            }}
            activeStyle={{ opacity: 0.6 }}
            style={{ width: 26, height: 28, alignItems: "center", justifyContent: "center" }}
          >
            <Icon
              name={liked() ? "heart-fill" : "heart"}
              size={17}
              color={liked() ? t().accent : t().text4}
            />
          </View>
        </If>
      </View>
    </View>
  );
}
