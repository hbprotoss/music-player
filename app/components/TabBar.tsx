import { Text, View } from "nsh";
import type { TabName } from "../nav";
import { switchTab } from "../nav";
import { EASE, t } from "../theme";
import { Icon, type IconName } from "./Icon";

const TABS: { id: TabName; label: string; icon: IconName }[] = [
  { id: "home", label: "首页", icon: "home" },
  { id: "library", label: "音乐库", icon: "disc" },
  { id: "favorites", label: "我的收藏", icon: "heart" },
  { id: "search", label: "搜索", icon: "search" },
];

/** 底部四页签导航 */
export function TabBar(props: { active?: TabName }) {
  return (
    <View
      accessibilityLabel="主导航"
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-around",
        height: 54,
        marginTop: 2,
        paddingHorizontal: 16,
      }}
    >
      <Each of={TABS} key={(tab) => tab.id}>
        {(tab) => {
          const active = (): boolean => props.active === tab().id;
          return (
            <View
              testID={`tab-${tab().id}`}
              role="tab"
              accessibilityLabel={tab().label}
              accessibilityState={{ selected: active() }}
              onPress={() => switchTab(tab().id)}
              activeStyle={{ opacity: 0.7 }}
              style={{ alignItems: "center", gap: 3, minWidth: 64 }}
            >
              <View
                style={{
                  width: 48,
                  height: 28,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 999,
                  backgroundColor: active() ? t().accentSoft : "transparent",
                  transitionProperty: "backgroundColor",
                  transitionDuration: 200,
                  transitionTimingFunction: EASE,
                }}
              >
                <Icon name={tab().icon} size={21} color={active() ? t().accent : t().text2} />
              </View>
              <Text
                style={{
                  fontSize: 10.5,
                  fontWeight: 600,
                  letterSpacing: 0.5,
                  lineHeight: 13,
                  color: active() ? t().accent : t().text3,
                }}
              >
                {tab().label}
              </Text>
            </View>
          );
        }}
      </Each>
    </View>
  );
}
