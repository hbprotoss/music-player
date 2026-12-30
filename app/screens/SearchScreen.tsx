import type { InputRef } from "nsh";
import { effect, safeArea, Scroll, signal, Text, View, cleanup } from "nsh";
import { Input, NavPage } from "nsh/base";
import { ApiError, isAbortError } from "../api/client";
import type { Album, SearchResult, Track } from "../api/types";
import { AlbumCard, AlbumGrid } from "../components/AlbumCard";
import { Cover } from "../components/Cover";
import { Dock } from "../components/Dock";
import { eyebrowStyle } from "../components/forms";
import { Highlight } from "../components/Highlight";
import { Icon } from "../components/Icon";
import { TrackRow } from "../components/TrackRow";
import { Chip, emptyNoteStyle, SectionTitle } from "../components/ui";
import { kick } from "../lib/async";
import { goHome, openArtist, openPlaylist } from "../nav";
import { loadDiscover, searchLibrary } from "../state/catalog";
import { isDesktop, isWideMobile, mobileGutter, topPadding } from "../state/layout";
import { playTracks } from "../state/player";
import {
  addRecentSearch,
  clearRecentSearches,
  recentSearches,
  searchFocusTick,
} from "../state/ui";
import { FONT_SERIF, t } from "../theme";

function plainTitle(title: string): string {
  return title.replace(/\n/g, " ");
}

function noteTextStyle() {
  return {
    fontSize: 11.5,
    letterSpacing: 0.23,
    color: t().text3,
    flexShrink: 0,
  };
}

/* ---------- 搜索结果 ---------- */
function SearchResults(props: {
  result: SearchResult;
  genres: string[];
  onSearch: (term: string) => void;
  onPlay: (track: Track) => void;
}) {
  /** 宽窗口（桌面端与宽屏移动端）：歌手 / 歌单结果排成两列 */
  const wideList = (): boolean => isDesktop() || isWideMobile();
  return (
    <If
      when={props.result.total > 0}
      else={
        <View style={{ paddingTop: 44, paddingBottom: 20, alignItems: "center" }}>
          <View style={{ marginBottom: 14 }}>
            <Icon name="search" size={30} color={t().text4} />
          </View>
          <Text
            style={{
              fontFamily: FONT_SERIF,
              fontWeight: 700,
              fontSize: 17,
              letterSpacing: 0.34,
              color: t().text,
              textAlign: "center",
            }}
          >
            {`没有找到「${props.result.query}」`}
          </Text>
          <Text style={{ marginTop: 8, fontSize: 12.5, lineHeight: 22, color: t().text3, textAlign: "center" }}>
            换个关键词试试，或者从下面的曲风开始探索。
          </Text>
          <If when={props.genres.length > 0}>
            <View
              style={{
                marginTop: 12,
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 8,
                justifyContent: "center",
              }}
            >
              <Each of={props.genres.slice(0, 4)} key="index">
                {(g) => <Chip label={g()} onPress={() => props.onSearch(g())} />}
              </Each>
            </View>
          </If>
        </View>
      }
    >
      {/* 歌曲 */}
      <If when={props.result.tracks.length > 0}>
        <View style={{ marginTop: isDesktop() ? 28 : 24 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <SectionTitle title="歌曲" en="Tracks" small />
            <Text style={noteTextStyle()}>{`${props.result.tracks.length} 首`}</Text>
          </View>
          <View style={{ marginTop: 6 }}>
            <Each of={props.result.tracks} key={(tr) => tr.id}>
              {(tr, i) => (
                <TrackRow track={tr()} query={props.result.query} divider={i() > 0} onPlay={props.onPlay} />
              )}
            </Each>
          </View>
        </View>
      </If>

      {/* 歌手 */}
      <If when={props.result.artists.length > 0}>
        <View style={{ marginTop: wideList() ? 28 : 24 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <SectionTitle title="歌手" en="Artists" small />
            <Text style={noteTextStyle()}>{`${props.result.artists.length} 位`}</Text>
          </View>
          <View
            style={{
              marginTop: 8,
              display: wideList() ? "grid" : "flex",
              gridTemplateColumns: wideList() ? "repeat(2, minmax(0, 1fr))" : undefined,
              columnGap: wideList() ? 24 : 0,
              rowGap: wideList() ? 4 : 0,
            }}
          >
            <Each of={props.result.artists} key={(ar) => ar.id}>
              {(ar, i) => (
                <View
                  testID={`search-artist-${ar().id}`}
                  role="button"
                  accessibilityLabel={ar().name}
                  onPress={() => openArtist(ar().id)}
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
                    <View
                      style={{
                        position: "absolute",
                        left: 60,
                        right: 0,
                        top: 0,
                        height: 1,
                        backgroundColor: t().line,
                        pointerEvents: "none",
                      }}
                    />
                  </If>
                  <Cover src={ar().imageUrl} coverArt={ar().coverArt} art="night" size={48} radius={24} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={{ numberOfLines: 1, fontSize: 14.5, fontWeight: 600, letterSpacing: 0.15, lineHeight: 19, color: t().text }}
                    >
                      <Highlight text={ar().name} query={props.result.query} />
                    </Text>
                    <Text style={{ numberOfLines: 1, marginTop: 3, fontSize: 12, lineHeight: 16, color: t().text3 }}>
                      {`${ar().albumCount} 张专辑`}
                    </Text>
                  </View>
                  <Icon name="chev-right" size={16} color={t().text4} />
                </View>
              )}
            </Each>
          </View>
        </View>
      </If>

      {/* 专辑 */}
      <If when={props.result.albums.length > 0}>
        <View style={{ marginTop: wideList() ? 28 : 24 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <SectionTitle title="专辑" en="Albums" small />
            <Text style={noteTextStyle()}>{`${props.result.albums.length} 张`}</Text>
          </View>
          <AlbumGrid>
            <Each of={props.result.albums} key={(a) => a.id}>
              {(a) => <AlbumCard album={a()} query={props.result.query} />}
            </Each>
          </AlbumGrid>
        </View>
      </If>

      {/* 歌单 */}
      <If when={props.result.playlists.length > 0}>
        <View style={{ marginTop: wideList() ? 28 : 24 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <SectionTitle title="歌单" en="Playlists" small />
            <Text style={noteTextStyle()}>{`${props.result.playlists.length} 个`}</Text>
          </View>
          <View
            style={{
              marginTop: 8,
              display: wideList() ? "grid" : "flex",
              gridTemplateColumns: wideList() ? "repeat(2, minmax(0, 1fr))" : undefined,
              columnGap: wideList() ? 24 : 0,
              rowGap: wideList() ? 4 : 0,
            }}
          >
            <Each of={props.result.playlists} key={(pl) => pl.id}>
              {(pl, i) => (
                <View
                  testID={`search-playlist-${pl().id}`}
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
                    <View
                      style={{
                        position: "absolute",
                        left: 68,
                        right: 0,
                        top: 0,
                        height: 1,
                        backgroundColor: t().line,
                        pointerEvents: "none",
                      }}
                    />
                  </If>
                  <Cover coverArt={pl().coverArt} art="night" size={56} radius={16} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={{ numberOfLines: 1, fontSize: 14.5, fontWeight: 600, letterSpacing: 0.15, lineHeight: 19, color: t().text }}
                    >
                      <Highlight text={plainTitle(pl().title)} query={props.result.query} />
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
        </View>
      </If>
    </If>
  );
}

/* ---------- 搜索页 ---------- */
export function SearchScreen() {
  const query = signal("");
  const focused = signal(false);
  const results = signal<SearchResult | null>(null);
  const searching = signal(false);
  const error = signal("");
  const genres = signal<string[]>([]);
  const visibleAlbums = signal<Album[]>([]);
  const inputRef = signal<InputRef | undefined>(undefined);

  const hasQuery = (): boolean => query().trim().length > 0;

  let timer: number | undefined;
  let controller: AbortController | null = null;

  const cancelPending = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (controller) {
      controller.abort();
      controller = null;
    }
  };
  cleanup(cancelPending);

  const runSearch = (term: string): void => {
    cancelPending();
    if (!term) {
      results.set(null);
      searching.set(false);
      error.set("");
      return;
    }
    searching.set(true);
    error.set("");
    timer = setTimeout(async () => {
      timer = undefined;
      const ctrl = new AbortController();
      controller = ctrl;
      try {
        const res = await searchLibrary(term, "all", ctrl.signal);
        if (controller !== ctrl) return;
        results.set(res);
        error.set("");
      } catch (e) {
        if (controller !== ctrl) return;
        if (isAbortError(e)) return;
        error.set(e instanceof ApiError ? e.message : "搜索失败，请稍后重试");
        results.set(null);
      } finally {
        if (controller === ctrl) {
          searching.set(false);
          controller = null;
        }
      }
    }, 250);
  };

  const setQuery = (value: string): void => {
    query.set(value);
    runSearch(value.trim());
  };

  const applySearch = (term: string): void => {
    setQuery(term);
    addRecentSearch(term);
    inputRef()?.blur();
  };

  const onSubmit = (): void => {
    const q = query().trim();
    if (!q) return;
    query.set(q);
    runSearch(q);
    addRecentSearch(q);
    inputRef()?.blur();
  };

  const clearQuery = (): void => {
    setQuery("");
    inputRef()?.focus();
  };

  const onCancel = (): void => {
    if (query()) {
      setQuery("");
      inputRef()?.blur();
    } else {
      goHome();
    }
  };

  const playTrack = (track: Track): void => {
    const current = results();
    if (!current) return;
    const idx = current.tracks.findIndex((tr) => tr.id === track.id);
    addRecentSearch(current.query);
    playTracks(current.tracks, Math.max(0, idx), `来自搜索 · ${current.query}`);
  };

  kick(async () => {
    try {
      const discover = await loadDiscover(true);
      genres.set(discover.genres);
      const albums = discover.random.length ? discover.random : discover.starred;
      visibleAlbums.set(albums.slice(0, 6));
    } catch {
      genres.set([]);
      visibleAlbums.set([]);
    }
  });

  // 桌面端：进入搜索页 / Mod+K 时聚焦输入框
  effect(() => {
    searchFocusTick();
    if (isDesktop() && inputRef()) inputRef()?.focus();
  });

  return (
    <NavPage headerVisible={false} style={{ flex: 1, backgroundColor: t().bg1 }}>
      <View style={{ flex: 1, backgroundColor: t().bg1, backgroundImage: t().glow }}>
        <Scroll
          style={{ flex: 1 }}
          scrollbar={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentStyle={{
            paddingHorizontal: isDesktop() ? 36 : mobileGutter(),
            paddingTop: topPadding(isDesktop() || isWideMobile() ? 28 : Math.max(safeArea().top, 10) + 4),
            paddingBottom: isDesktop() || isWideMobile() ? 40 : 26,
          }}
        >
          <View>
            <Text style={eyebrowStyle()}>SEARCH</Text>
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
              找点好听的
            </Text>
          </View>

          <View
            style={{
              marginTop: isDesktop() || isWideMobile() ? 22 : 18,
              maxWidth: isDesktop() ? 760 : isWideMobile() ? 680 : undefined,
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
            }}
          >
            <View
              style={{
                flex: 1,
                minWidth: 0,
                height: isDesktop() ? 56 : 50,
                paddingLeft: isDesktop() ? 20 : 15,
                paddingRight: 8,
                flexDirection: "row",
                alignItems: "center",
                gap: 9,
                borderRadius: isDesktop() ? 999 : 18,
                backgroundColor: t().bg2,
                borderWidth: 1.5,
                borderColor: focused() ? t().accentBorder : t().line2,
                boxShadow: t().fieldShadow,
              }}
            >
              <Icon name="search" size={20} color={focused() ? t().accent : t().text3} />
              <Input
                testID="search-input"
                ref={inputRef}
                value={query()}
                onChange={({ value }) => setQuery(value)}
                onFocus={() => focused.set(true)}
                onBlur={() => focused.set(false)}
                onSubmit={onSubmit}
                placeholder="搜歌曲、歌手、专辑或歌单"
                returnKeyType="search"
                autoCapitalize="none"
                autoCorrect={false}
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: isDesktop() ? 52 : 46,
                  paddingHorizontal: 0,
                  backgroundColor: "transparent",
                  color: t().text,
                  fontSize: 15.5,
                  fontWeight: 500,
                  letterSpacing: 0.6,
                  placeholderColor: t().text3,
                  caretColor: t().accent,
                  selectionColor: t().accent,
                }}
              />
              <If when={!!query()}>
                <View
                  testID="search-clear"
                  role="button"
                  accessibilityLabel="清空搜索内容"
                  onPress={clearQuery}
                  activeStyle={{ opacity: 0.6 }}
                  style={{
                    width: 30,
                    height: 30,
                    flexShrink: 0,
                    borderRadius: 15,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: t().bg4,
                  }}
                >
                  <Icon name="close" size={12} color={t().text2} />
                </View>
              </If>
            </View>
            <If when={!isDesktop()}>
              <View
                testID="search-cancel"
                role="button"
                accessibilityLabel="取消"
                onPress={onCancel}
                activeStyle={{ opacity: 0.6 }}
                style={{ paddingVertical: 8, paddingHorizontal: 2 }}
              >
                <Text style={{ fontSize: 14, letterSpacing: 0.28, color: t().text2 }}>取消</Text>
              </View>
            </If>
          </View>

          {/* 输入为空：历史 + 曲风 + 猜你想听 */}
          <If when={!hasQuery()}>
            <View style={{ marginTop: isDesktop() ? 28 : 24 }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <SectionTitle title="历史搜索" en="Recent" small />
                <If when={recentSearches().length > 0}>
                  <View
                    testID="search-clear-history"
                    role="button"
                    accessibilityLabel="清空历史搜索"
                    onPress={clearRecentSearches}
                    activeStyle={{ opacity: 0.6 }}
                    style={{ padding: 4 }}
                  >
                    <Icon name="trash" size={16} color={t().text3} />
                  </View>
                </If>
              </View>
              <If
                when={recentSearches().length > 0}
                else={<Text style={emptyNoteStyle()}>还没有搜索记录，试试下面的曲风吧</Text>}
              >
                <View style={{ marginTop: 12, flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Each of={recentSearches()} key="index">
                    {(r) => <Chip label={r()} testID={`recent-${r()}`} onPress={() => applySearch(r())} />}
                  </Each>
                </View>
              </If>
            </View>

            <View style={{ marginTop: isDesktop() ? 28 : 24 }}>
              <SectionTitle title="曲风" en="Genres" small />
              <If when={genres().length > 0} else={<Text style={emptyNoteStyle()}>暂无曲风</Text>}>
                <View style={{ marginTop: 12, flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Each of={genres()} key="index">
                    {(g) => <Chip label={g()} onPress={() => applySearch(g())} />}
                  </Each>
                </View>
              </If>
            </View>

            <View style={{ marginTop: isDesktop() ? 28 : 24 }}>
              <SectionTitle title="猜你想听" en="For you" small />
              <If
                when={visibleAlbums().length > 0}
                else={<Text style={emptyNoteStyle()}>暂无推荐专辑</Text>}
              >
                <AlbumGrid>
                  <Each of={visibleAlbums()} key={(a) => a.id}>
                    {(a) => <AlbumCard album={a()} />}
                  </Each>
                </AlbumGrid>
              </If>
            </View>
          </If>

          {/* 有输入：搜索结果 */}
          <If when={hasQuery()}>
            <If when={searching()}>
              <View style={{ paddingTop: 44, paddingBottom: 20, alignItems: "center" }}>
                <Text style={{ fontFamily: FONT_SERIF, fontWeight: 700, fontSize: 17, color: t().text }}>
                  正在搜索…
                </Text>
              </View>
            </If>
            <If when={!searching() && !!error()}>
              <View style={{ paddingTop: 44, paddingBottom: 20, alignItems: "center" }}>
                <View style={{ marginBottom: 14 }}>
                  <Icon name="search" size={30} color={t().text4} />
                </View>
                <Text
                  style={{
                    fontFamily: FONT_SERIF,
                    fontWeight: 700,
                    fontSize: 17,
                    letterSpacing: 0.34,
                    color: t().text,
                    textAlign: "center",
                  }}
                >
                  {error()}
                </Text>
              </View>
            </If>
            <If when={!searching() && !error() ? results() : null}>
              {(r) => (
                <SearchResults
                  result={r()}
                  genres={genres()}
                  onSearch={applySearch}
                  onPlay={playTrack}
                />
              )}
            </If>
          </If>
        </Scroll>

        <Dock active="search" />
      </View>
    </NavPage>
  );
}
