import type { JSX, StyleProp, ViewStyle } from "nsh";
import { Text, View } from "nsh";
import type { Album } from "../api/types";
import { openAlbum } from "../nav";
import { FONT_SERIF, t } from "../theme";
import { Cover } from "./Cover";
import { Highlight } from "./Highlight";

/** 专辑卡片（网格单元）：封面 + 标题 + 歌手 · 年份 */
export function AlbumCard(props: { album: Album; query?: string; testID?: string; onPress?: () => void }) {
  return (
    <View
      testID={props.testID ?? `album-${props.album.id}`}
      role="button"
      accessibilityLabel={props.album.title}
      onPress={() => {
        if (props.onPress) props.onPress();
        else openAlbum(props.album.id);
      }}
      activeStyle={{ opacity: 0.85 }}
      style={{ flexDirection: "column", minWidth: 0 }}
    >
      <Cover coverArt={props.album.coverArt} art="night" fluid style={{ boxShadow: t().cardShadow }} />
      <Text
        style={{ numberOfLines: 1,
          marginTop: 10,
          fontFamily: FONT_SERIF,
          fontSize: 15.5,
          fontWeight: 600,
          letterSpacing: 0.31,
          lineHeight: 21,
          color: t().text,
        }}
      >
        <Highlight text={props.album.title} query={props.query} />
      </Text>
      <Text
        style={{ numberOfLines: 1,
          marginTop: 3,
          fontSize: 12,
          letterSpacing: 0.12,
          lineHeight: 16,
          color: t().text3,
        }}
      >
        <Highlight
          text={`${props.album.artist}${props.album.year ? ` · ${props.album.year}` : ""}`}
          query={props.query}
        />
      </Text>
    </View>
  );
}

/** 两列专辑网格 */
export function AlbumGrid(props: { children?: JSX.Element; style?: StyleProp<ViewStyle> }) {
  return (
    <View
      style={[
        {
          display: "grid",
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          columnGap: 14,
          rowGap: 16,
          marginTop: 12,
        },
        props.style,
      ]}
    >
      {props.children}
    </View>
  );
}
