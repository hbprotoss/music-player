import { effect, keymap, lifecycle, mount, safeArea, Text, View, windowSize } from "nsh";
import { NavStack } from "nsh/base";
import { Window } from "nsh/desktop";
import { DesktopPlayer } from "./components/DesktopPlayer";
import { DesktopSidebar } from "./components/DesktopSidebar";
import { Icon } from "./components/Icon";
import { kick } from "./lib/async";
import { nav, switchTab, topRoute, type Route } from "./nav";
import { ArtistScreen } from "./screens/ArtistScreen";
import { CollectionScreen } from "./screens/CollectionScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { LibraryScreen } from "./screens/LibraryScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { LyricsScreen } from "./screens/LyricsScreen";
import { NowPlayingScreen } from "./screens/NowPlayingScreen";
import { ProfileScreen } from "./screens/ProfileScreen";
import { SearchScreen } from "./screens/SearchScreen";
import { isDesktop, isPhoneFrame } from "./state/layout";
import { persistForBackground } from "./state/player";
import { authReady, bootstrapApp, user } from "./state/session";
import { requestSearchFocus, toastMessage } from "./state/ui";
import { FONT_SANS, FONT_SERIF, t } from "./theme";

/** 启动页：校验会话、读取本地缓存时显示 */
function BootScreen() {
  return (
    <View
      testID="boot-screen"
      style={{
        flex: 1,
        backgroundColor: t().bg1,
        backgroundImage: t().glow,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View
        style={{
          width: 84,
          height: 84,
          borderRadius: 26,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: t().accent,
          boxShadow: t().logoXlShadow,
        }}
      >
        <Icon name="logo-bars" size={56} color={t().accentInk} />
      </View>
      <Text
        style={{
          marginTop: 20,
          paddingLeft: 6,
          fontFamily: FONT_SERIF,
          fontWeight: 900,
          fontSize: 34,
          letterSpacing: 6,
          lineHeight: 38,
          color: t().text,
        }}
      >
        拾音
      </Text>
      <Text
        style={{
          marginTop: 10,
          paddingLeft: 4,
          fontSize: 10,
          fontWeight: 700,
          letterSpacing: 4,
          lineHeight: 13,
          color: t().accent,
        }}
      >
        SHIYIN
      </Text>
    </View>
  );
}

/** 沉浸页（正在播放 / 歌词）：桌面端整窗覆盖，侧栏与播放条让出 */
function isImmersive(): boolean {
  const name = topRoute()?.name;
  return name === "now-playing" || name === "lyrics";
}

/** 手机外框尺寸：与 Web 版一致，406 宽、最高 860、视口高减 48 */
function phoneFrameHeight(): number {
  return Math.min(860, Math.max(240, windowSize().height - 48));
}

/** 外框在窗口中上下居中的留白 */
function phoneFrameInset(): number {
  return Math.max(0, Math.round((windowSize().height - phoneFrameHeight()) / 2));
}

/** 轻提示距窗口底部的高度：手机在停靠区上方，桌面在播放条上方 */
function toastBottom(): number {
  if (isDesktop()) {
    if (!authReady() || !user()) return 28;
    return isImmersive() ? 28 : 108;
  }
  const inset = isPhoneFrame() ? phoneFrameInset() + 8 : 0;
  return Math.max(safeArea().bottom, 14) + 122 + inset;
}

/** 全局轻提示 */
function Toast() {
  return (
    <If when={!!toastMessage()}>
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: toastBottom(),
          alignItems: "center",
          zIndex: 60,
          pointerEvents: "none",
        }}
      >
        <View
          style={{
            maxWidth: isPhoneFrame() ? 340 : "86%",
            paddingTop: 10,
            paddingBottom: 10,
            paddingLeft: 18,
            paddingRight: 18,
            borderRadius: 999,
            backgroundColor: t().toastBg,
            borderWidth: 1,
            borderColor: t().line2,
            boxShadow: t().toastShadow,
            backdropFilter: "blur(18px)",
          }}
        >
          <Text
            testID="toast"
            role="alert"
            style={{
              fontFamily: FONT_SANS,
              fontSize: 12.5,
              fontWeight: 600,
              letterSpacing: 0.25,
              lineHeight: 18,
              color: t().text,
              textAlign: "center",
            }}
          >
            {toastMessage()}
          </Text>
        </View>
      </View>
    </If>
  );
}

function renderRoute(route: Route) {
  switch (route.name) {
    case "home":
      return <HomeScreen />;
    case "library":
      return <LibraryScreen />;
    case "search":
      return <SearchScreen />;
    case "playlist":
      return <CollectionScreen kind="playlist" id={route.id} />;
    case "album":
      return <CollectionScreen kind="album" id={route.id} />;
    case "artist":
      return <ArtistScreen id={route.id} />;
    case "now-playing":
      return <NowPlayingScreen />;
    case "lyrics":
      return <LyricsScreen />;
    case "profile":
      return <ProfileScreen />;
  }
  return null;
}

function MainShell() {
  return <NavStack state={nav} style={{ flex: 1 }}>{(route) => renderRoute(route)}</NavStack>;
}

/** 启动页 / 登录页 / 主界面：按会话状态切换 */
function AuthGate() {
  return (
    <If when={authReady()} else={<BootScreen />}>
      <If when={!!user()} else={<LoginScreen />}>
        <MainShell />
      </If>
    </If>
  );
}

/** 宽屏手机外框（760–1023px）：与 Web 版一致的机身、圆角与侧键，避免移动端视图两侧留黑边 */
function PhoneFrame() {
  const bezel = (): string =>
    t().isLight
      ? "linear-gradient(150deg, #FFFFFF 0%, #E6ECE9 34%, #C8D3CF 100%)"
      : "linear-gradient(150deg, #36363F 0%, #101014 30%, #1A1A21 100%)";
  const keyColor = (): string => (t().isLight ? "#B5C2BD" : "#26262E");
  const sideKey = (side: "left" | "right", top: number, height: number) => ({
    position: "absolute" as const,
    [side]: -3,
    top,
    width: 3,
    height,
    borderTopLeftRadius: side === "left" ? 3 : 0,
    borderBottomLeftRadius: side === "left" ? 3 : 0,
    borderTopRightRadius: side === "right" ? 3 : 0,
    borderBottomRightRadius: side === "right" ? 3 : 0,
    backgroundColor: keyColor(),
  });

  return (
    <View style={{ flex: 1, width: "100%", alignItems: "center", justifyContent: "center" }}>
      <View
        testID="phone-frame"
        style={{
          position: "relative",
          width: 406,
          height: phoneFrameHeight(),
          padding: 8,
          borderRadius: 56,
          backgroundImage: bezel(),
          boxShadow: t().isLight
            ? "inset 0 0 0 1px rgba(255, 255, 255, 0.9), 0 0 0 1px rgba(21, 33, 30, 0.16), 0 60px 90px -46px rgba(21, 33, 30, 0.4), 0 22px 44px -26px rgba(21, 33, 30, 0.22)"
            : "inset 0 0 0 1px rgba(255, 255, 255, 0.1), 0 0 0 1px rgba(0, 0, 0, 0.7), 0 60px 100px -44px rgba(0, 0, 0, 0.95), 0 24px 48px -24px rgba(0, 0, 0, 0.7)",
        }}
      >
        <View style={sideKey("right", 118, 44)} />
        <View style={sideKey("right", 172, 86)} />
        <View style={sideKey("left", 104, 32)} />
        <View style={sideKey("left", 150, 62)} />
        <View
          style={{
            flex: 1,
            borderRadius: 48,
            overflow: "hidden",
            backgroundColor: t().bg1,
            position: "relative",
          }}
        >
          <AuthGate />
        </View>
      </View>
    </View>
  );
}

function App() {
  kick(bootstrapApp);

  effect(() => {
    if (lifecycle() !== "active") persistForBackground();
  });

  // 桌面端快捷键：Mod + K 打开搜索并聚焦输入框
  keymap.bind("mod+k", () => {
    if (!isDesktop() || !authReady() || !user()) return;
    if (topRoute()?.name !== "search") switchTab("search");
    requestSearchFocus();
  });

  const standalone = (): boolean => !authReady() || !user();
  const showChrome = (): boolean => isDesktop() && !standalone() && !isImmersive();

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: t().bg0,
        backgroundImage: t().glow,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {/* 桌面端（≥ 1024px）：左侧栏 + 内容区 + 底部播放条；登录 / 启动 / 沉浸页为独立全幅 */}
      <If when={isDesktop()}>
        <View style={{ flex: 1, width: "100%", flexDirection: "row", backgroundColor: t().bg0 }}>
          <If when={showChrome()}>
            <DesktopSidebar />
          </If>
          <View style={{ flex: 1, minWidth: 0, flexDirection: "column" }}>
            <View
              style={{
                flex: 1,
                minHeight: 0,
                backgroundColor: t().bg1,
                overflow: "hidden",
                position: "relative",
              }}
            >
              <AuthGate />
            </View>
            <If when={showChrome()}>
              <DesktopPlayer />
            </If>
          </View>
        </View>
      </If>

      {/* 手机端：< 760px 全屏铺满；760–1023px 收进居中的手机外框 */}
      <If when={!isDesktop()}>
        <If when={isPhoneFrame()}>
          <PhoneFrame />
        </If>
        <If when={!isPhoneFrame()}>
          <View
            style={{
              flex: 1,
              width: "100%",
              backgroundColor: t().bg1,
              overflow: "hidden",
              position: "relative",
            }}
          >
            <AuthGate />
          </View>
        </If>
      </If>

      <Toast />
    </View>
  );
}

mount(() => (
  <Window id="main">
    <App />
  </Window>
));
