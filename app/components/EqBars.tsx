import { View } from "nsh";
import { t } from "../theme";

/** 正在播放的均衡器小柱（静态三段） */
export function EqBars(props: { size?: "xs" | "sm" }) {
  const height = (): number => (props.size === "sm" ? 13 : props.size === "xs" ? 10 : 12);
  const barWidth = (): number => (props.size === "xs" ? 2.2 : 2.6);
  const barHeights = (): number[] =>
    props.size === "sm" ? [8, 13, 10] : props.size === "xs" ? [5, 10, 6] : [6, 12, 8];
  return (
    <View
      accessibilityElementsHidden
      style={{
        flexDirection: "row",
        alignItems: "flex-end",
        gap: props.size === "xs" ? 1.8 : 2,
        height: height(),
        flexShrink: 0,
      }}
    >
      <Each of={barHeights()} key="index">
        {(h) => (
          <View
            style={{
              width: barWidth(),
              height: `${h()}%`,
              borderRadius: 99,
              backgroundColor: t().accent,
            }}
          />
        )}
      </Each>
    </View>
  );
}
