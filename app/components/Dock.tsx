import { safeArea, View } from "nsh";
import type { TabName } from "../nav";
import { MiniPlayer } from "./MiniPlayer";
import { TabBar } from "./TabBar";

/** 底部停靠区：迷你播放器 + 页签栏 */
export function Dock(props: { active?: TabName }) {
  return (
    <View
      style={{
        flexShrink: 0,
        paddingHorizontal: 14,
        paddingBottom: Math.max(safeArea().bottom, 12),
      }}
    >
      <MiniPlayer />
      <TabBar active={props.active} />
    </View>
  );
}
