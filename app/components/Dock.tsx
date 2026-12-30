import { safeArea, View } from "nsh";
import type { TabName } from "../nav";
import { isDesktop, isWideMobile } from "../state/layout";
import { MiniPlayer } from "./MiniPlayer";
import { TabBar } from "./TabBar";

/** 底部停靠区：迷你播放器 + 页签栏（桌面端由侧栏与底部播放条替代，不显示） */
export function Dock(props: { active?: TabName }) {
  return (
    <If when={!isDesktop()}>
      <View
        style={{
          flexShrink: 0,
          width: "100%",
          maxWidth: isWideMobile() ? 720 : undefined,
          alignSelf: "center",
          paddingHorizontal: 14,
          paddingBottom: Math.max(safeArea().bottom, 12),
        }}
      >
        <MiniPlayer />
        <TabBar active={props.active} />
      </View>
    </If>
  );
}
