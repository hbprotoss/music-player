import { effect, lifecycle, mount, safeArea, Text, View } from "nsh";
import { NavStack } from "nsh/base";
import { Window } from "nsh/desktop";
import { Icon } from "./components/Icon";
import { kick } from "./lib/async";
import { nav, type Route } from "./nav";
import { ArtistScreen } from "./screens/ArtistScreen";
import { CollectionScreen } from "./screens/CollectionScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { LibraryScreen } from "./screens/LibraryScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { LyricsScreen } from "./screens/LyricsScreen";
import { NowPlayingScreen } from "./screens/NowPlayingScreen";
import { ProfileScreen } from "./screens/ProfileScreen";
import { SearchScreen } from "./screens/SearchScreen";
import { persistForBackground } from "./state/player";
import { authReady, bootstrapApp, user } from "./state/session";
import { toastMessage } from "./state/ui";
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

/** 全局轻提示：浮在底部停靠区上方 */
function Toast() {
  return (
    <If when={!!toastMessage()}>
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: Math.max(safeArea().bottom, 14) + 122,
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

function App() {
  kick(bootstrapApp);

  effect(() => {
    if (lifecycle() !== "active") persistForBackground();
  });

  return (
    <View style={{ flex: 1, backgroundColor: t().bg0, alignItems: "center" }}>
      <View
        style={{
          flex: 1,
          width: "100%",
          maxWidth: 480,
          backgroundColor: t().bg1,
          overflow: "hidden",
          position: "relative",
        }}
      >
        <If when={authReady()} else={<BootScreen />}>
          <If when={!!user()} else={<LoginScreen />}>
            <MainShell />
          </If>
        </If>
        <Toast />
      </View>
    </View>
  );
}

mount(() => (
  <Window id="main">
    <App />
  </Window>
));
