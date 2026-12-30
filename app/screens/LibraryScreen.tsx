import type { ScrollRef } from "nsh";
import { colorScheme, computed, effect, safeArea, Scroll, signal, Text, View } from "nsh";
import { NavPage } from "nsh/base";
import type { Artist, Track } from "../api/types";
import { AlbumCard, AlbumGrid } from "../components/AlbumCard";
import { Cover } from "../components/Cover";
import { Dock } from "../components/Dock";
import { eyebrowStyle } from "../components/forms";
import { Icon } from "../components/Icon";
import { TrackRow } from "../components/TrackRow";
import { Chip, emptyNoteStyle, EmptyState, IconButton } from "../components/ui";
import { kick } from "../lib/async";
import { openPlaylist } from "../nav";
import { library, loadLibrary } from "../state/catalog";
import { isDesktop, isWideMobile, mobileGutter, topPadding } from "../state/layout";
import { playTracks } from "../state/player";
import { showToast } from "../state/ui";
import { FONT_LATIN, FONT_SERIF, t, toggleThemePreference } from "../theme";

type LibTab = "all" | "songs" | "albums" | "artists" | "playlists";
type SortMode = "recent" | "title" | "duration";

const TABS: { id: LibTab; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "songs", label: "歌曲" },
  { id: "albums", label: "专辑" },
  { id: "artists", label: "歌手" },
  { id: "playlists", label: "歌单" },
];

const SORT_MODES: { id: SortMode; label: string }[] = [
  { id: "recent", label: "按最近添加" },
  { id: "title", label: "按歌名" },
  { id: "duration", label: "按时长" },
];

function plainTitle(title: string): string {
  return title.replace(/\n/g, " ");
}

function rowLine(left: number) {
  return {
    position: "absolute" as const,
    left,
    right: 0,
    top: 0,
    height: 1,
    backgroundColor: t().line,
    pointerEvents: "none" as const,
  };
}

/** 音乐库：全部 / 歌曲 / 专辑 / 歌手 / 歌单 */
export function LibraryScreen() {
  const tab = signal<LibTab>("all");
  const sortMode = signal<SortMode>("recent");
  const artistFilter = signal<{ id: string; name: string } | null>(null);
  const scroller = signal<ScrollRef | undefined>(undefined);

  const songs = (): Track[] => library().songs;
  const albums = () => library().albums;
  const artists = () => library().artists;
  const playlists = () => library().playlists;
  const stats = () => library().stats;
  const loading = (): boolean => library().loading;
  const error = (): string => library().error;

  const sortLabel = (): string => SORT_MODES.find((m) => m.id === sortMode())?.label ?? "";

  const visibleTracks = computed<Track[]>(() => {
    const filter = artistFilter();
    const base = filter
      ? songs().filter((tr) => (tr.artistId ? tr.artistId === filter.id : tr.artist === filter.name))
      : songs().slice();
    if (sortMode() === "title") return base.sort((a, b) => a.title.localeCompare(b.title, "zh-Hans-CN"));
    if (sortMode() === "duration") return base.sort((a, b) => a.duration - b.duration);
    return base;
  });

  const listTitle = (): string => {
    const filter = artistFilter();
    return filter ? `${filter.name} 的歌曲` : "全部歌曲";
  };

  const statValue = (value: number | undefined): number | string => {
    if (loading() && value === undefined) return "…";
    return value ?? 0;
  };

  const artistSongCount = (artist: Artist): number =>
    songs().filter((tr) => tr.artistId === artist.id || tr.artist === artist.name).length;

  const cycleSort = (): void => {
    const i = SORT_MODES.findIndex((m) => m.id === sortMode());
    sortMode.set(SORT_MODES[(i + 1) % SORT_MODES.length].id);
  };

  const retry = (): void => {
    void loadLibrary(true).catch(() => {});
  };

  const setTab = (id: LibTab): void => {
    tab.set(id);
    if (id !== "songs") artistFilter.set(null);
  };

  const onPlay = (track: Track): void => {
    const list = visibleTracks();
    const idx = list.findIndex((tr) => tr.id === track.id);
    const filter = artistFilter();
    const label = filter ? `来自音乐库 · ${filter.name}` : "来自音乐库";
    playTracks(list, Math.max(0, idx), label);
  };

  const pickArtist = (artist: Artist): void => {
    tab.set("songs");
    artistFilter.set({ id: artist.id, name: artist.name });
  };

  effect(() => {
    tab();
    scroller()?.scrollTo({ y: 0, animated: false });
  });

  kick(() => {
    if (!library().loaded) return loadLibrary().catch(() => {});
    return undefined;
  });

  const showList = (): boolean => !error() && !(loading() && songs().length === 0);
  /** 宽窗口（桌面端与宽屏移动端）：歌手 / 歌单列表排成两列 */
  const wideList = (): boolean => isDesktop() || isWideMobile();

  return (
    <NavPage headerVisible={false} style={{ flex: 1, backgroundColor: t().bg1 }}>
      <View style={{ flex: 1, backgroundColor: t().bg1, backgroundImage: t().glow }}>
        <Scroll
          ref={scroller}
          style={{ flex: 1 }}
          scrollbar={false}
          contentStyle={{
            paddingHorizontal: isDesktop() ? 36 : mobileGutter(),
            paddingTop: topPadding(isDesktop() || isWideMobile() ? 28 : Math.max(safeArea().top, 10) + 4),
            paddingBottom: isDesktop() || isWideMobile() ? 40 : 26,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={eyebrowStyle()}>LIBRARY</Text>
              <Text
                style={{
                  marginTop: 5,
                  fontFamily: FONT_SERIF,
                  fontWeight: 800,
                  fontSize: isDesktop() ? 30 : 29,
                  letterSpacing: 0.58,
                  lineHeight: 36,
                  color: t().text,
                }}
              >
                音乐库
              </Text>
            </View>
            <View style={{ flexDirection: "row", gap: 8, paddingBottom: 3 }}>
              <IconButton
                testID="lib-sort"
                icon="sort"
                label={`排序：${sortLabel()}`}
                variant="round40"
                iconSize={19}
                onPress={cycleSort}
              />
              <IconButton
                testID="lib-add"
                icon="plus"
                label="添加"
                variant="round40"
                iconSize={19}
                onPress={() => showToast("暂不支持新建歌单")}
              />
              <IconButton
                testID="lib-theme"
                icon={colorScheme() === "dark" ? "sun" : "moon"}
                label={colorScheme() === "dark" ? "切换到浅色主题" : "切换到深色主题"}
                variant="round40"
                iconSize={19}
                onPress={toggleThemePreference}
              />
            </View>
          </View>

          <Text
            style={{
              marginTop: isDesktop() ? 10 : 8,
              fontSize: isDesktop() ? 13.5 : 12.5,
              letterSpacing: 0.25,
              color: t().text3,
            }}
          >
            {`${statValue(stats()?.songs)} 首歌曲 · ${statValue(stats()?.albums)} 张专辑 · ${statValue(stats()?.playlists)} 个歌单`}
          </Text>

          <If when={!!error()}>
            <EmptyState title="加载失败" message={error()} actionLabel="重试" onAction={retry} />
          </If>
          <If when={!error() && loading() && songs().length === 0}>
            <Text style={emptyNoteStyle()}>正在加载音乐库…</Text>
          </If>

          <If when={showList()}>
            <If when={wideList()}>
              <View style={{ marginTop: 18, flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <Each of={TABS} key={(item) => item.id}>
                  {(item) => (
                    <Chip
                      testID={`lib-tab-${item().id}`}
                      label={item().label}
                      solid
                      active={tab() === item().id}
                      onPress={() => setTab(item().id)}
                    />
                  )}
                </Each>
              </View>
            </If>
            <If when={!wideList()}>
              <Scroll
                horizontal
                scrollbar={false}
                style={{ marginTop: 16, marginRight: -20 }}
                contentStyle={{ flexDirection: "row", gap: 8, paddingRight: 20 }}
              >
                <Each of={TABS} key={(item) => item.id}>
                  {(item) => (
                    <Chip
                      testID={`lib-tab-${item().id}`}
                      label={item().label}
                      solid
                      active={tab() === item().id}
                      onPress={() => setTab(item().id)}
                    />
                  )}
                </Each>
              </Scroll>
            </If>

            {/* 歌曲 */}
            <If when={tab() === "all" || tab() === "songs"}>
              <View
                style={{
                  marginTop: 20,
                  flexDirection: "row",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6, flex: 1, minWidth: 0 }}>
                  <Text
                    style={{ numberOfLines: 1, flexShrink: 1, fontSize: 13.5, fontWeight: 600, letterSpacing: 0.27, color: t().text }}
                  >
                    {listTitle()}
                  </Text>
                  <Text style={{ fontFamily: FONT_LATIN, fontSize: 15, color: t().text3 }}>
                    {visibleTracks().length}
                  </Text>
                </View>
                <If
                  when={!!artistFilter()}
                  else={
                    <View
                      testID="lib-sort-inline"
                      role="button"
                      accessibilityLabel={`排序方式：${sortLabel()}`}
                      onPress={cycleSort}
                      activeStyle={{ opacity: 0.6 }}
                      style={{ flexDirection: "row", alignItems: "center", gap: 1 }}
                    >
                      <Text style={{ fontSize: 11.5, color: t().text3 }}>{sortLabel()}</Text>
                      <Icon name="chev-down" size={13} color={t().text3} />
                    </View>
                  }
                >
                  <View
                    testID="lib-clear-filter"
                    role="button"
                    onPress={() => artistFilter.set(null)}
                    activeStyle={{ opacity: 0.6 }}
                    style={{ paddingVertical: 2 }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: 600, color: t().accent }}>清除筛选</Text>
                  </View>
                </If>
              </View>
              <If when={visibleTracks().length > 0} else={<Text style={emptyNoteStyle()}>这里还没有歌曲</Text>}>
                <View style={{ marginTop: 4 }}>
                  <Each of={visibleTracks()} key={(tr) => tr.id}>
                    {(tr, i) => <TrackRow track={tr()} divider={i() > 0} onPlay={onPlay} />}
                  </Each>
                </View>
              </If>
            </If>

            {/* 专辑 */}
            <If when={tab() === "albums"}>
              <AlbumGrid style={{ marginTop: 14 }}>
                <Each of={albums()} key={(a) => a.id}>
                  {(a) => <AlbumCard album={a()} />}
                </Each>
              </AlbumGrid>
            </If>

            {/* 歌手 */}
            <If when={tab() === "artists"}>
              <View
                style={{
                  marginTop: 12,
                  display: wideList() ? "grid" : "flex",
                  gridTemplateColumns: wideList() ? "repeat(2, minmax(0, 1fr))" : undefined,
                  columnGap: wideList() ? 24 : 0,
                  rowGap: wideList() ? 4 : 0,
                }}
              >
                <Each of={artists()} key={(ar) => ar.id}>
                  {(ar, i) => (
                    <View
                      testID={`artist-${ar().id}`}
                      role="button"
                      accessibilityLabel={ar().name}
                      onPress={() => pickArtist(ar())}
                      activeStyle={{ opacity: 0.8 }}
                      hoverStyle={wideList() ? { backgroundColor: t().hover } : undefined}
                      style={{
                        position: "relative",
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                        paddingVertical: 8,
                        paddingHorizontal: wideList() ? 10 : 0,
                        marginHorizontal: wideList() ? -10 : 0,
                        borderRadius: wideList() ? 14 : 0,
                      }}
                    >
                      <If when={i() > 0 && !wideList()}>
                        <View style={rowLine(60)} />
                      </If>
                      <Cover src={ar().imageUrl} coverArt={ar().coverArt} art="night" size={48} radius={24} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text
                          style={{ numberOfLines: 1, fontSize: 14.5, fontWeight: 600, letterSpacing: 0.15, lineHeight: 19, color: t().text }}
                        >
                          {ar().name}
                        </Text>
                        <Text style={{ numberOfLines: 1, marginTop: 3, fontSize: 12, lineHeight: 16, color: t().text3 }}>
                          {`${artistSongCount(ar())} 首歌 · ${ar().albumCount} 张专辑`}
                        </Text>
                      </View>
                      <Icon name="chev-right" size={16} color={t().text4} />
                    </View>
                  )}
                </Each>
              </View>
            </If>

            {/* 歌单 */}
            <If when={tab() === "playlists"}>
              <View
                style={{
                  marginTop: 12,
                  display: wideList() ? "grid" : "flex",
                  gridTemplateColumns: wideList() ? "repeat(2, minmax(0, 1fr))" : undefined,
                  columnGap: wideList() ? 24 : 0,
                  rowGap: wideList() ? 4 : 0,
                }}
              >
                <Each of={playlists()} key={(pl) => pl.id}>
                  {(pl, i) => (
                    <View
                      testID={`playlist-${pl().id}`}
                      role="button"
                      accessibilityLabel={plainTitle(pl().title)}
                      onPress={() => openPlaylist(pl().id)}
                      activeStyle={{ opacity: 0.8 }}
                      hoverStyle={wideList() ? { backgroundColor: t().hover } : undefined}
                      style={{
                        position: "relative",
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                        paddingVertical: 8,
                        paddingHorizontal: wideList() ? 10 : 0,
                        marginHorizontal: wideList() ? -10 : 0,
                        borderRadius: wideList() ? 14 : 0,
                      }}
                    >
                      <If when={i() > 0 && !wideList()}>
                        <View style={rowLine(68)} />
                      </If>
                      <Cover coverArt={pl().coverArt} art="night" size={56} radius={16} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text
                          style={{ numberOfLines: 1, fontSize: 14.5, fontWeight: 600, letterSpacing: 0.15, lineHeight: 19, color: t().text }}
                        >
                          {plainTitle(pl().title)}
                        </Text>
                        <Text style={{ numberOfLines: 1, marginTop: 3, fontSize: 12, lineHeight: 16, color: t().text3 }}>
                          {`${pl().songCount} 首 · ${pl().owner || "Navidrome"}`}
                        </Text>
                      </View>
                      <Icon name="chev-right" size={16} color={t().text4} />
                    </View>
                  )}
                </Each>
              </View>
            </If>
          </If>
        </Scroll>

        <Dock active="library" />
      </View>
    </NavPage>
  );
}
