import type { ViewStyle } from "nsh";
import { effect, keymap, lifecycle, mount, reduceMotion, safeArea, Text, View, windowSize } from "nsh";
import { createNavStack, Dialog, NavStack } from "nsh/base";
import { Window } from "nsh/desktop";
import { DesktopPlayer } from "./components/DesktopPlayer";
import { DesktopSidebar } from "./components/DesktopSidebar";
import { Icon } from "./components/Icon";
import { AppTitleBar } from "./components/WindowTitleBar";
import { QueueSheet } from "./components/QueueSheet";
import { kick } from "./lib/async";
import {
  HOME_ROUTE,
  immersiveScrim,
  nav,
  nowPlayingClosing,
  nowPlayingDragY,
  nowPlayingDragging,
  requestCloseImmersive,
  switchTab,
  topRoute,
  type Route,
} from "./nav";
import { ArtistScreen } from "./screens/ArtistScreen";
import { CollectionScreen } from "./screens/CollectionScreen";
import { FavoritesScreen } from "./screens/FavoritesScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { LibraryScreen } from "./screens/LibraryScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { LyricsScreen } from "./screens/LyricsScreen";
import { NowPlayingScreen } from "./screens/NowPlayingScreen";
import { ProfileScreen } from "./screens/ProfileScreen";
import { SearchScreen } from "./screens/SearchScreen";
import { isDesktop, showTitleBar } from "./state/layout";
import { hasCurrentTrack, persistForBackground } from "./state/player";
import { authReady, bootstrapApp, user } from "./state/session";
import { requestSearchFocus, toastMessage } from "./state/ui";
import { EASE, FONT_SANS, FONT_SERIF, t } from "./theme";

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

/** 轻提示距窗口底部的高度：手机在停靠区上方，桌面在播放条上方 */
function toastBottom(): number {
  if (isDesktop()) {
    if (!authReady() || !user()) return 28;
    return isImmersive() ? 28 : 108;
  }
  return Math.max(safeArea().bottom, 14) + 122;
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
            maxWidth: "86%",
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
    case "favorites":
      return <FavoritesScreen />;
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

/** 主界面栈：过滤掉叠加层路由（正在播放 / 歌词），让底层页面在动画过程中保持可见 */
const baseNav = createNavStack<Route>([HOME_ROUTE]);

function syncBaseNav(): void {
  const base = nav.routes().filter((r) => r.name !== "now-playing" && r.name !== "lyrics");
  const next = base.length > 0 ? base : [HOME_ROUTE];
  const cur = baseNav.routes();
  if (next.length === cur.length && next.every((r, i) => r === cur[i])) return;
  baseNav.setRoutes(next);
}

function MainShell() {
  return <NavStack state={baseNav} style={{ flex: 1 }}>{(route) => renderRoute(route)}</NavStack>;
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

/** 沉浸叠加层：正在播放 / 歌词整窗覆盖在主界面之上，底层页面与侧栏 / 播放条保持可见 */
function ImmersiveLayer() {
  // 叠加层出现后下一帧点亮遮罩：底层主界面变暗，页面自底部上滑覆盖其上
  effect(() => {
    if (!isImmersive()) {
      immersiveScrim.set(false);
      return;
    }
    if (reduceMotion()) {
      immersiveScrim.set(true);
      return;
    }
    const id = requestAnimationFrame(() => immersiveScrim.set(true));
    return () => cancelAnimationFrame(id);
  });

  const scrimStyle = (): ViewStyle => {
    const base: ViewStyle = {
      position: "absolute",
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      backgroundColor: t().backdrop,
      pointerEvents: "none",
    };
    if (reduceMotion()) return base;
    const dragging = nowPlayingDragging();
    const progress = dragging
      ? Math.max(0, 1 - nowPlayingDragY() / windowSize().height)
      : immersiveScrim()
        ? 1
        : 0;
    return {
      ...base,
      opacity: progress,
      transitionProperty: "opacity",
      transitionDuration: dragging ? 0 : nowPlayingClosing() ? 320 : 420,
      transitionTimingFunction: EASE,
    };
  };

  return (
    <If when={isImmersive()}>
      <Dialog
        animation="none"
        closeOnEscape={false}
        onCancel={requestCloseImmersive}
        style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}
      >
        <View style={{ flex: 1 }}>
          <View testID="immersive-scrim" style={scrimStyle()} />
          <If when={topRoute()?.name === "now-playing"}>
            <NowPlayingScreen />
          </If>
          <If when={topRoute()?.name === "lyrics"}>
            <LyricsScreen />
          </If>
          <If when={showTitleBar()}>
            <AppTitleBar />
          </If>
          <Toast />
        </View>
      </Dialog>
    </If>
  );
}

function App() {
  kick(bootstrapApp);

  effect(() => {
    if (lifecycle() !== "active") persistForBackground();
  });

  effect(syncBaseNav);

  // 桌面端快捷键：Mod + K 打开搜索并聚焦输入框
  keymap.bind("mod+k", () => {
    if (!isDesktop() || !authReady() || !user()) return;
    if (topRoute()?.name !== "search") switchTab("search");
    requestSearchFocus();
  });

  const standalone = (): boolean => !authReady() || !user();
  // 沉浸页是整窗叠加层：桌面端保留侧栏与播放条在底层，避免进出沉浸页时整页重排
  const showChrome = (): boolean => isDesktop() && !standalone();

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
              <If when={showTitleBar() && !isImmersive()}>
                <AppTitleBar />
              </If>
            </View>
            <If when={showChrome()}>
              <DesktopPlayer />
            </If>
          </View>
        </View>
      </If>

      {/* 手机端（< 1024px）：移动端布局铺满窗口，宽度增加时留白与网格列数随之放宽 */}
      <If when={!isDesktop()}>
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
          <If when={showTitleBar() && !isImmersive()}>
            <AppTitleBar />
          </If>
        </View>
      </If>

      <ImmersiveLayer />
      <If when={hasCurrentTrack()}>
        <QueueSheet />
      </If>
      <If when={!isImmersive()}>
        <Toast />
      </If>
    </View>
  );
}

mount(() => (
  <Window id="main" restoreBounds titleBar={{ style: "hidden", controls: "app", height: 28 }}>
    <App />
  </Window>
));
