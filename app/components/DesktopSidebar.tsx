/* ==========================================================================
   拾音 SHIYIN · 桌面端侧栏（≥ 1024px，对应 Web 版 DesktopSidebar）
   品牌标 / 主导航 / 我的歌单 / 账号与主题切换；桌面端不显示底部页签栏。
   ========================================================================== */
import type { ViewStyle } from "nsh";
import { colorScheme, effect, Scroll, signal, Text, View } from "nsh";
import { TitleBar, Tooltip } from "nsh/base";
import { isAvatarId, type ArtId } from "../lib/avatars";
import { kick } from "../lib/async";
import { openLibrary, openPlaylist, openProfile, switchTab, topRoute, type TabName } from "../nav";
import { library, loadLibrary } from "../state/catalog";
import { hasCurrentTrack, isPlaying, sourceId, sourceKind } from "../state/player";
import { user } from "../state/session";
import {
  beginSidebarDrag,
  cancelSidebarDrag,
  finishSidebarDrag,
  previewSidebarCollapsedDrag,
  previewSidebarDrag,
  sidebarCollapsed,
  sidebarDragging,
  sidebarEffectiveCollapsed,
  sidebarEffectiveWidth,
  sidebarWidth,
  toggleSidebarCollapsed,
} from "../state/sidebar";
import { EASE, FONT_SERIF, t, toggleThemePreference } from "../theme";
import { Cover } from "./Cover";
import { EqBars } from "./EqBars";
import { Icon, type IconName } from "./Icon";

const NAV_ITEMS: { id: TabName; label: string; icon: IconName }[] = [
  { id: "home", label: "首页", icon: "home" },
  { id: "library", label: "音乐库", icon: "disc" },
  { id: "favorites", label: "我的收藏", icon: "heart" },
  { id: "search", label: "搜索", icon: "search" },
];

function sidebarStyle(): ViewStyle {
  const p = t();
  return {
    width: sidebarEffectiveWidth(),
    flexShrink: 0,
    alignSelf: "stretch",
    minHeight: 0,
    position: "relative",
    overflow: "hidden",
    paddingTop: 0,
    paddingBottom: 18,
    paddingHorizontal: sidebarEffectiveCollapsed() ? 8 : 16,
    backgroundColor: p.bg0,
    borderRightWidth: 1,
    borderRightColor: p.line,
  };
}

function plistEmptyStyle() {
  return {
    paddingVertical: 10,
    paddingHorizontal: 14,
    fontSize: 12,
    lineHeight: 17,
    color: t().text3,
  };
}

function plainTitle(title: string): string {
  return title.replace(/\n/g, " ");
}

function tooltipOf(label: string) {
  return (
    <Tooltip
      style={{
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        backgroundColor: t().surface,
        borderWidth: 1,
        borderColor: t().line,
      }}
    >
      <Text style={{ fontSize: 12, lineHeight: 16, color: t().text }}>{label}</Text>
    </Tooltip>
  );
}

/** 桌面端左侧栏 */
export function DesktopSidebar(props: { hidden?: boolean }) {
  kick(() => {
    if (!library().loaded && !library().loading) return loadLibrary().catch(() => {});
    return undefined;
  });

  const playlists = () => library().playlists.slice(0, 8);
  const route = () => topRoute();

  const avatarArt = (): ArtId => {
    const art = user()?.avatar;
    return isAvatarId(art) ? art : "night";
  };
  const userLabel = (): string => user()?.displayName || user()?.username || "";
  const roleLabel = (): string => (user()?.role === "admin" ? "管理员" : "成员");

  const isActive = (id: TabName): boolean => {
    const r = route();
    if (!r) return false;
    if (id === "home") return r.name === "home";
    if (id === "library") return r.name === "library" || r.name === "playlist" || r.name === "album";
    if (id === "favorites") return r.name === "favorites";
    return r.name === "search";
  };

  const isPlayingPlaylist = (id: string): boolean =>
    sourceKind() === "playlist" && sourceId() === id && hasCurrentTrack();

  const isCurrentPlaylist = (id: string): boolean => {
    const r = route();
    return r?.name === "playlist" && r.id === id;
  };

  const dragStartX = signal(0);
  const dragStartWidth = signal(sidebarWidth());
  const dragStartCollapsed = signal(false);
  // 拖拽中侧栏被卸载（缩到移动端宽度 / 退出登录）时清掉临时预览宽度；
  // 用不读任何信号的 effect，只在组件卸载时执行清理，不随重渲染触发
  effect(() => () => cancelSidebarDrag());

  return (
    <If when={!props.hidden}>
      <View testID="desktop-sidebar" accessibilityLabel="侧栏" style={sidebarStyle()}>
        {/* 侧栏顶部品牌区兼作窗口拖拽区 */}
        <TitleBar
          testID="sidebar-titlebar"
          style={{
            height: 60,
            flexShrink: 0,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: sidebarEffectiveCollapsed() ? "center" : undefined,
            paddingHorizontal: sidebarEffectiveCollapsed() ? 0 : 6,
          }}
        >
          <View
            testID="title-brand"
            role="button"
            accessibilityLabel="拾音首页"
            onPress={() => switchTab("home")}
            activeStyle={{ opacity: 0.8 }}
            style={{ flexDirection: "row", alignItems: "center", gap: 11 }}
          >
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 12,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: t().accent,
                boxShadow: t().logoShadow,
              }}
            >
              <Icon name="logo-bars" size={26} color={t().accentInk} />
            </View>
            <If when={!sidebarEffectiveCollapsed()}>
              <View>
                <Text
                  style={{
                    fontFamily: FONT_SERIF,
                    fontWeight: 800,
                    fontSize: 20,
                    letterSpacing: 2,
                    lineHeight: 22,
                    color: t().text,
                  }}
                >
                  拾音
                </Text>
                <Text
                  style={{
                    marginTop: 4,
                    fontSize: 8.5,
                    fontWeight: 700,
                    letterSpacing: 2.72,
                    lineHeight: 10,
                    color: t().text3,
                  }}
                >
                  SHIYIN
                </Text>
              </View>
            </If>
          </View>
          <If when={!sidebarEffectiveCollapsed()}>
            <View
              testID="side-collapse"
              role="button"
              accessibilityLabel="收起侧栏"
              tooltip={tooltipOf("收起侧栏")}
              onPress={toggleSidebarCollapsed}
              activeStyle={{ opacity: 0.7 }}
              hoverStyle={{ backgroundColor: t().hover }}
              style={{
                marginLeft: "auto",
                width: 30,
                height: 30,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 10,
              }}
            >
              <Icon name="chev-left" size={16} color={t().text3} />
            </View>
          </If>
        </TitleBar>
        <If when={sidebarEffectiveCollapsed()}>
          <View
            testID="side-collapse"
            role="button"
            accessibilityLabel="展开侧栏"
            tooltip={tooltipOf("展开侧栏")}
            onPress={toggleSidebarCollapsed}
            activeStyle={{ opacity: 0.7 }}
            hoverStyle={{ backgroundColor: t().hover }}
            style={{
              alignSelf: "center",
              marginTop: 4,
              width: 30,
              height: 30,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 10,
            }}
          >
            <Icon name="chev-right" size={16} color={t().text3} />
          </View>
        </If>

        <View accessibilityLabel="主导航" style={{ marginTop: 16, gap: 4 }}>
          <Each of={NAV_ITEMS} key={(item) => item.id}>
            {(item) => {
              const active = (): boolean => isActive(item().id);
              return (
                <View
                  testID={`side-nav-${item().id}`}
                  role="button"
                  accessibilityLabel={item().label}
                  tooltip={sidebarEffectiveCollapsed() ? tooltipOf(item().label) : undefined}
                  accessibilityState={{ selected: active() }}
                  onPress={() => switchTab(item().id)}
                  activeStyle={{ opacity: 0.85 }}
                  hoverStyle={{ backgroundColor: active() ? t().accentSoft : t().hover }}
                  style={{
                    position: "relative",
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: sidebarEffectiveCollapsed() ? "center" : undefined,
                    gap: sidebarEffectiveCollapsed() ? 0 : 12,
                    height: 44,
                    paddingHorizontal: sidebarEffectiveCollapsed() ? 0 : 14,
                    borderRadius: 14,
                    backgroundColor: active() ? t().accentSoft : "transparent",
                    transitionProperty: "background-color",
                    transitionDuration: 200,
                    transitionTimingFunction: EASE,
                  }}
                >
                  <Icon name={item().icon} size={20} color={active() ? t().accent : t().text3} />
                  <If when={!sidebarEffectiveCollapsed()}>
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: 600,
                        letterSpacing: 0.56,
                        lineHeight: 19,
                        color: active() ? t().text : t().text2,
                      }}
                    >
                      {item().label}
                    </Text>
                  </If>
                  <If when={active()}>
                    <View
                      style={{
                        position: "absolute",
                        left: 0,
                        top: 13,
                        bottom: 13,
                        width: 3,
                        borderRadius: 3,
                        backgroundColor: t().accent,
                        pointerEvents: "none",
                      }}
                    />
                  </If>
                </View>
              );
            }}
          </Each>
        </View>

        <If when={!sidebarEffectiveCollapsed()}>
          <View
            style={{
              marginTop: 30,
              paddingLeft: 14,
              paddingRight: 4,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: 700, letterSpacing: 1.98, lineHeight: 14, color: t().text3 }}>
              我的歌单
            </Text>
            <View
              testID="side-all-playlists"
              role="button"
              accessibilityLabel="查看全部歌单"
              onPress={openLibrary}
              activeStyle={{ opacity: 0.6 }}
              hoverStyle={{ backgroundColor: t().hover }}
              style={{
                width: 26,
                height: 26,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 8,
              }}
            >
              <Icon name="arrow-right" size={15} color={t().text3} />
            </View>
          </View>

          <View style={{ marginTop: 10, flex: 1, minHeight: 0 }}>
            <If when={library().loading && playlists().length === 0}>
              <Text style={plistEmptyStyle()}>正在加载歌单…</Text>
            </If>
            <If when={!library().loading && playlists().length === 0}>
              <Text style={plistEmptyStyle()}>还没有歌单</Text>
            </If>
            <Scroll scrollbar={false} style={{ flex: 1, minHeight: 0 }}>
              <Each of={playlists()} key={(p) => p.id}>
                {(p) => (
                  <View
                    testID={`side-playlist-${p().id}`}
                    role="button"
                    accessibilityLabel={plainTitle(p().title)}
                    accessibilityState={{ selected: isCurrentPlaylist(p().id) }}
                    onPress={() => openPlaylist(p().id)}
                    activeStyle={{ opacity: 0.85 }}
                    hoverStyle={{ backgroundColor: t().hover }}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 11,
                      marginBottom: 3,
                      paddingVertical: 7,
                      paddingHorizontal: 8,
                      borderRadius: 14,
                      backgroundColor:
                        isPlayingPlaylist(p().id) || isCurrentPlaylist(p().id) ? t().surface : "transparent",
                    }}
                  >
                    <Cover coverArt={p().coverArt} art="night" size={40} radius={10} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        style={{
                          numberOfLines: 1,
                          fontSize: 13.5,
                          fontWeight: 600,
                          letterSpacing: 0.14,
                          lineHeight: 18,
                          color: isPlayingPlaylist(p().id) || isCurrentPlaylist(p().id) ? t().text : t().text2,
                        }}
                      >
                        {plainTitle(p().title)}
                      </Text>
                      <View style={{ marginTop: 2, flexDirection: "row", alignItems: "center", gap: 5 }}>
                        <If when={isPlayingPlaylist(p().id) && isPlaying()}>
                          <EqBars size="xs" />
                        </If>
                        <Text style={{ fontSize: 11, lineHeight: 14, color: t().text3 }}>{`${p().songCount} 首`}</Text>
                      </View>
                    </View>
                  </View>
                )}
              </Each>
            </Scroll>
          </View>
        </If>

        <View
          style={{
            marginTop: "auto",
            flexDirection: sidebarEffectiveCollapsed() ? "column" : "row",
            alignItems: "center",
            gap: 6,
            paddingTop: 8,
            paddingBottom: 8,
            paddingLeft: sidebarEffectiveCollapsed() ? 0 : 10,
            paddingRight: sidebarEffectiveCollapsed() ? 0 : 8,
            borderRadius: 18,
            backgroundColor: t().surface,
            borderWidth: 1,
            borderColor: t().line,
          }}
        >
          <View
            testID="side-profile"
            role="button"
            accessibilityLabel="账号资料"
            tooltip={sidebarEffectiveCollapsed() ? tooltipOf(userLabel()) : undefined}
            onPress={openProfile}
            activeStyle={{ opacity: 0.8 }}
            style={{
              flex: sidebarEffectiveCollapsed() ? undefined : 1,
              alignSelf: sidebarEffectiveCollapsed() ? "stretch" : undefined,
              minWidth: 0,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: sidebarEffectiveCollapsed() ? "center" : undefined,
              gap: 10,
            }}
          >
            <Cover art={avatarArt()} size={36} radius={18} />
            <If when={!sidebarEffectiveCollapsed()}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  style={{
                    numberOfLines: 1,
                    fontSize: 13.5,
                    fontWeight: 600,
                    lineHeight: 18,
                    color: t().text,
                  }}
                >
                  {userLabel()}
                </Text>
                <Text style={{ marginTop: 2, fontSize: 11, lineHeight: 14, color: t().text3 }}>{roleLabel()}</Text>
              </View>
            </If>
          </View>
          <View
            testID="side-theme"
            role="button"
            accessibilityLabel={colorScheme() === "dark" ? "切换到浅色主题" : "切换到深色主题"}
            onPress={toggleThemePreference}
            activeStyle={{ opacity: 0.7 }}
            hoverStyle={{ backgroundColor: t().hover }}
            style={{
              width: 30,
              height: 30,
              flexShrink: 0,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 10,
            }}
          >
            <Icon name={colorScheme() === "dark" ? "sun" : "moon"} size={17} color={t().text3} />
          </View>
        </View>

        {/* 右缘拖拽条：拖动调整侧栏宽度，双击折叠 / 展开 */}
        <View
          testID="sidebar-resize"
          accessibilityLabel="调整侧栏宽度"
          role="adjustable"
          onStartShouldSetResponder={() => true}
          onResponderGrant={(e) => {
            dragStartX.set(e.pageX);
            dragStartWidth.set(sidebarWidth());
            dragStartCollapsed.set(sidebarCollapsed());
            beginSidebarDrag();
            return true;
          }}
          onResponderMove={(e) => {
            if (!sidebarDragging()) return;
            const dx = e.pageX - dragStartX();
            if (dragStartCollapsed()) previewSidebarCollapsedDrag(dragStartWidth(), dx);
            else previewSidebarDrag(dragStartWidth() + dx);
          }}
          onResponderRelease={(e) => {
            if (!sidebarDragging()) return;
            finishSidebarDrag(dragStartWidth(), e.pageX - dragStartX(), dragStartCollapsed());
          }}
          onResponderTerminate={() => {
            if (sidebarDragging()) cancelSidebarDrag();
          }}
          onPress={(e) => {
            if (e.clickCount === 2) toggleSidebarCollapsed();
          }}
          hoverStyle={{ backgroundColor: t().accent }}
          style={{
            position: "absolute",
            right: 0,
            top: 0,
            bottom: 0,
            width: 6,
            cursor: "col-resize",
            backgroundColor: "transparent",
          }}
        />
      </View>
    </If>
  );
}
