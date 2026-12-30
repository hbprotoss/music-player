import type { JSX, StyleProp, ViewStyle } from "nsh";
import { signal, Text, View } from "nsh";
import type { Album } from "../api/types";
import { albumGridColumnCount, MAX_ALBUM_CARD_WIDTH } from "../lib/layout";
import { openAlbum } from "../nav";
import { albumColumns, isDesktop } from "../state/layout";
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
      <Cover
        coverArt={props.album.coverArt}
        art="night"
        fluid
        radius={isDesktop() ? 22 : 20}
        style={{ boxShadow: t().cardShadow }}
      />
      <Text
        style={{ numberOfLines: 1,
          marginTop: isDesktop() ? 11 : 10,
          fontFamily: FONT_SERIF,
          fontSize: isDesktop() ? 16 : 15.5,
          fontWeight: 600,
          letterSpacing: 0.31,
          lineHeight: isDesktop() ? 22 : 21,
          color: t().text,
        }}
      >
        <Highlight text={props.album.title} query={props.query} />
      </Text>
      <Text
        style={{ numberOfLines: 1,
          marginTop: 3,
          fontSize: isDesktop() ? 12.5 : 12,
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

/** 专辑网格：移动端两列起、桌面端四列起；封面不超过最大尺寸，窗口继续变宽时自动加列 */
export function AlbumGrid(props: { children?: JSX.Element; style?: StyleProp<ViewStyle> }) {
  const available = signal(0);
  const gap = (): number => (isDesktop() ? 18 : 14);
  const columns = (): number => albumGridColumnCount(available(), gap(), albumColumns());
  const gridMax = (): number => columns() * MAX_ALBUM_CARD_WIDTH + (columns() - 1) * gap();
  return (
    <View
      onLayout={(e) => available.set(e.bounds.size.width)}
      style={{ width: "100%", alignItems: "center" }}
    >
      <View
        style={[
          {
            display: "grid",
            width: "100%",
            maxWidth: gridMax(),
            gridTemplateColumns: `repeat(${columns()}, minmax(0, 1fr))`,
            columnGap: gap(),
            rowGap: isDesktop() ? 20 : 16,
            marginTop: isDesktop() ? 14 : 12,
          },
          props.style,
        ]}
      >
        {props.children}
      </View>
    </View>
  );
}
