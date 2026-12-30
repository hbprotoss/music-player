/* ==========================================================================
   拾音 SHIYIN · 应用内标题栏（原生桌面端）
   隐藏系统标题栏，在内容顶部悬浮一层透明拖拽区：右侧为最小化 · 最大化(还原) · 关闭。
   按钮通过 desktop={{ windowControl }} 声明为系统窗口按钮，由平台执行；
   无底色、无分隔线，直接叠在页面背景上，与主界面融为一体。
   ========================================================================== */
import { signal, View } from "nsh";
import { TitleBar } from "nsh/base";
import { windowState } from "nsh/desktop";
import { TITLE_BAR_HEIGHT } from "../state/layout";
import { t } from "../theme";
import { Icon, type IconName } from "./Icon";

const BUTTON_SIZE = 24;

function WindowButton(props: {
  control: "minimize" | "maximize" | "close";
  icon: () => IconName;
  label: string;
}) {
  const hovered = signal(false);
  const isClose = (): boolean => props.control === "close";

  const iconColor = (): string => {
    if (hovered()) return isClose() ? t().danger : t().text;
    return t().text2;
  };

  return (
    <View
      testID={`window-${props.control}`}
      role="button"
      accessibilityLabel={props.label}
      desktop={{ windowControl: props.control }}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      activeStyle={{ opacity: 0.7 }}
      style={{
        width: BUTTON_SIZE,
        height: BUTTON_SIZE,
        flexShrink: 0,
        borderRadius: 999,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: hovered() ? (isClose() ? t().dangerSoft : t().hover) : "transparent",
      }}
    >
      <Icon name={props.icon()} size={13} color={iconColor()} />
    </View>
  );
}

/** 悬浮在内容顶部的窗口控制区（仅在 showTitleBar() 为真时挂载） */
export function AppTitleBar() {
  const maximized = (): boolean => windowState()?.mode === "maximized";
  return (
    <TitleBar
      testID="app-titlebar"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height: TITLE_BAR_HEIGHT,
        zIndex: 40,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "flex-end",
        gap: 4,
        paddingRight: 12,
      }}
    >
      <WindowButton control="minimize" icon={() => "minimize"} label="最小化" />
      <WindowButton
        control="maximize"
        icon={() => (maximized() ? "restore" : "maximize")}
        label={maximized() ? "还原" : "最大化"}
      />
      <WindowButton control="close" icon={() => "close"} label="关闭" />
    </TitleBar>
  );
}
