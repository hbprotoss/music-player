/* ==========================================================================
   拾音 SHIYIN · 应用内标题栏（原生桌面端）
   隐藏系统标题栏，自绘整窗顶栏：品牌 / 拖动区 / 最小化 · 最大化(还原) · 关闭。
   三个按钮通过 desktop={{ windowControl }} 声明为系统窗口按钮，由平台执行。
   ========================================================================== */
import { signal, Text, View } from "nsh";
import { TitleBar } from "nsh/base";
import { isAvailable, windowState } from "nsh/desktop";
import { switchTab } from "../nav";
import { isDesktop } from "../state/layout";
import { authReady, user } from "../state/session";
import { FONT_SERIF, t } from "../theme";
import { Icon, type IconName } from "./Icon";

export const TITLE_BAR_HEIGHT = 40;

const CLOSE_HOVER_BG = "#E5484D";

/** 是否显示应用内标题栏：仅原生桌面窗口，全屏时让位给系统 */
export function showTitleBar(): boolean {
  return isAvailable && windowState()?.mode !== "fullScreen";
}

function WindowButton(props: {
  control: "minimize" | "maximize" | "close";
  icon: () => IconName;
  label: string;
}) {
  const hovered = signal(false);
  const isClose = (): boolean => props.control === "close";

  return (
    <View
      testID={`window-${props.control}`}
      role="button"
      accessibilityLabel={props.label}
      desktop={{ windowControl: props.control }}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      activeStyle={{ opacity: 0.75 }}
      style={{
        width: 46,
        height: TITLE_BAR_HEIGHT,
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: hovered() ? (isClose() ? CLOSE_HOVER_BG : t().hover) : "transparent",
      }}
    >
      <Icon name={props.icon()} size={15} color={isClose() && hovered() ? "#FFFFFF" : t().text2} />
    </View>
  );
}

function Brand() {
  const canHome = (): boolean => authReady() && !!user();
  return (
    <View
      testID="title-brand"
      role="button"
      accessibilityLabel="拾音首页"
      onPress={() => {
        if (canHome()) switchTab("home");
      }}
      activeStyle={{ opacity: 0.8 }}
      style={{
        width: isDesktop() ? 252 : undefined,
        height: TITLE_BAR_HEIGHT,
        flexShrink: 0,
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingLeft: 16,
        paddingRight: 12,
      }}
    >
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 8,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: t().accent,
        }}
      >
        <Icon name="logo-bars" size={16} color={t().accentInk} />
      </View>
      <Text
        style={{
          fontFamily: FONT_SERIF,
          fontWeight: 800,
          fontSize: 15,
          letterSpacing: 1.6,
          lineHeight: 18,
          color: t().text,
        }}
      >
        拾音
      </Text>
    </View>
  );
}

/** 整窗顶部标题栏（仅在 showTitleBar() 为真时挂载） */
export function AppTitleBar() {
  return (
    <TitleBar
      testID="app-titlebar"
      style={{
        height: TITLE_BAR_HEIGHT,
        flexShrink: 0,
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: t().bg0,
        borderBottomWidth: 1,
        borderBottomColor: t().line,
      }}
    >
      <Brand />
      <View style={{ flex: 1, height: TITLE_BAR_HEIGHT }} />
      <WindowButton control="minimize" icon={() => "minimize"} label="最小化" />
      <WindowButton
        control="maximize"
        icon={() => (windowState()?.mode === "maximized" ? "restore" : "maximize")}
        label={windowState()?.mode === "maximized" ? "还原" : "最大化"}
      />
      <WindowButton control="close" icon={() => "close"} label="关闭" />
    </TitleBar>
  );
}
