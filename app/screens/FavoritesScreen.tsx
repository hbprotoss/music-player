import { computed, safeArea, Scroll, Text, View } from "nsh";
import { NavPage } from "nsh/base";
import type { Track } from "../api/types";
import { AlbumCard, AlbumGrid } from "../components/AlbumCard";
import { Dock } from "../components/Dock";
import { eyebrowStyle } from "../components/forms";
import { TrackRow } from "../components/TrackRow";
import { EmptyState, emptyNoteStyle, PrimaryButton, SectionTitle } from "../components/ui";
import { kick } from "../lib/async";
import { openLibrary } from "../nav";
import { library, loadLibrary } from "../state/catalog";
import { deriveFavorites, type FavoriteTrack, type FavoritesView } from "../state/favorites";
import { isDesktop, isWideMobile, mobileGutter, topPadding } from "../state/layout";
import { liked, likedCollections, playTracks } from "../state/player";
import { FONT_SERIF, t } from "../theme";

function favoriteSubtitle(f: FavoriteTrack): string | undefined {
  if (!f.fromAlbum) return undefined;
  return `来自专辑《${f.fromAlbum.title || f.track.album}》`;
}

/** 我的收藏：收藏的专辑与去重后的歌曲列表 */
export function FavoritesScreen() {
  const view = computed<FavoritesView>(() =>
    deriveFavorites(library().songs, library().albums, liked(), likedCollections()),
  );

  kick(() => {
    if (!library().loaded) return loadLibrary().catch(() => {});
    return undefined;
  });

  const retry = (): void => {
    void loadLibrary(true).catch(() => {});
  };

  const loading = (): boolean => library().loading && !library().loaded;
  const hasContent = (): boolean => view().albums.length > 0 || view().tracks.length > 0;
  const showEmpty = (): boolean => library().loaded && !library().error && !loading() && !hasContent();
  const showContent = (): boolean => !library().error && hasContent();

  const onPlay = (track: Track): void => {
    const list = view().tracks.map((f) => f.track);
    const idx = list.findIndex((tr) => tr.id === track.id);
    playTracks(list, Math.max(0, idx), "来自我的收藏");
  };

  const playAllSongs = (): void => {
    const list = view().tracks.map((f) => f.track);
    if (!list.length) return;
    playTracks(list, 0, "来自我的收藏");
  };

  return (
    <NavPage headerVisible={false} style={{ flex: 1, backgroundColor: t().bg1 }}>
      <View style={{ flex: 1, backgroundColor: t().bg1, backgroundImage: t().glow }}>
        <Scroll
          style={{ flex: 1 }}
          scrollbar={false}
          contentStyle={{
            paddingHorizontal: isDesktop() ? 36 : mobileGutter(),
            paddingTop: topPadding(isDesktop() || isWideMobile() ? 28 : Math.max(safeArea().top, 10) + 4),
            paddingBottom: isDesktop() || isWideMobile() ? 40 : 26,
          }}
        >
          <Text style={eyebrowStyle()}>FAVORITES</Text>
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
            我的收藏
          </Text>
          <Text
            style={{
              marginTop: isDesktop() ? 10 : 8,
              fontSize: isDesktop() ? 13.5 : 12.5,
              letterSpacing: 0.25,
              color: t().text3,
            }}
          >
            {`${view().albums.length} 张专辑 · ${view().tracks.length} 首歌曲`}
          </Text>

          <If when={!!library().error}>
            <EmptyState title="加载失败" message={library().error} actionLabel="重试" onAction={retry} />
          </If>
          <If when={!library().error && loading()}>
            <Text style={emptyNoteStyle()}>正在加载收藏…</Text>
          </If>
          <If when={showEmpty()}>
            <EmptyState
              testID="favorites-empty"
              title="还没有收藏"
              message="在歌曲上点喜欢，或收藏专辑，它们会出现在这里。"
              actionLabel="去音乐库"
              onAction={openLibrary}
            />
          </If>

          <If when={showContent()}>
            <If when={view().albums.length > 0}>
              <View style={{ marginTop: isDesktop() ? 26 : 22 }}>
                <SectionTitle title="收藏的专辑" en="Albums" />
              </View>
              <AlbumGrid>
                <Each of={view().albums} key={(a) => a.id}>
                  {(a) => <AlbumCard album={a()} testID={`fav-album-${a().id}`} />}
                </Each>
              </AlbumGrid>
            </If>

            <If when={view().tracks.length > 0}>
              <View
                style={{
                  marginTop: isDesktop() ? 30 : 26,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <SectionTitle title="歌曲" en="Songs" />
                <PrimaryButton
                  testID="favorites-play-all"
                  label="播放全部"
                  icon="play"
                  iconSize={14}
                  onPress={playAllSongs}
                  style={{ height: 36, paddingHorizontal: 16 }}
                />
              </View>
              <View style={{ marginTop: 4 }}>
                <Each of={view().tracks} key={(f) => f.track.id}>
                  {(f, i) => (
                    <TrackRow
                      track={f().track}
                      subtitle={favoriteSubtitle(f())}
                      likeButton
                      divider={i() > 0}
                      onPlay={onPlay}
                    />
                  )}
                </Each>
              </View>
            </If>
          </If>
        </Scroll>

        <Dock active="favorites" />
      </View>
    </NavPage>
  );
}
