import { safeArea, Scroll, signal, Text, View } from "nsh";
import { NavPage } from "nsh/base";
import { ApiError } from "../api/client";
import type { ArtistDetail } from "../api/types";
import { AlbumCard, AlbumGrid } from "../components/AlbumCard";
import { Cover } from "../components/Cover";
import { Dock } from "../components/Dock";
import { TrackRow } from "../components/TrackRow";
import { EmptyState, IconButton, SectionTitle } from "../components/ui";
import { kick } from "../lib/async";
import { back, goSearch, openNowPlaying } from "../nav";
import { loadArtistDetail } from "../state/catalog";
import { isDesktop, isWideMobile, mobileGutter, topPadding } from "../state/layout";
import { playTracks } from "../state/player";
import { FONT_SERIF, t } from "../theme";

/** 歌手详情页：头像、专辑网格、热门歌曲 */
export function ArtistScreen(props: { id: string }) {
  const loading = signal(true);
  const error = signal("");
  const notFound = signal(false);
  const detail = signal<ArtistDetail | null>(null);
  let requestId = 0;

  const load = async (): Promise<void> => {
    const currentRequest = ++requestId;
    loading.set(true);
    error.set("");
    notFound.set(false);
    detail.set(null);
    try {
      const next = await loadArtistDetail(props.id);
      if (currentRequest !== requestId) return;
      detail.set(next);
    } catch (e) {
      if (currentRequest !== requestId) return;
      if (e instanceof ApiError && (e.status === 404 || e.code === "not_found")) {
        notFound.set(true);
      } else {
        error.set(e instanceof ApiError ? e.message : "无法加载歌手信息");
      }
    } finally {
      if (currentRequest === requestId) loading.set(false);
    }
  };
  kick(load);

  const playSong = (index: number): void => {
    const data = detail();
    if (!data || !data.songs[index]) return;
    playTracks(data.songs, index, `来自歌手 · ${data.artist.name}`);
    if (!isDesktop()) openNowPlaying(false);
  };

  const noSongs = (): boolean => {
    const data = detail();
    return !!data && data.albums.length === 0 && data.songs.length === 0;
  };

  return (
    <NavPage headerVisible={false} style={{ flex: 1, backgroundColor: t().bg1 }}>
      <View style={{ flex: 1, backgroundColor: t().bg1, overflow: "hidden" }}>
        <If when={loading()}>
          <EmptyState title="正在加载…" />
        </If>

        <If when={!loading() && !!error()}>
          <EmptyState
            title="加载失败"
            message={error()}
            actionLabel="重试"
            onAction={() => {
              void load();
            }}
          />
        </If>

        <If when={!loading() && !error() && notFound()}>
          <EmptyState
            icon="search"
            title="没有找到这位歌手"
            message="也许链接已经失效了，去搜索页找找别的音乐吧。"
            actionLabel="去搜索"
            onAction={goSearch}
          />
        </If>

        <If when={!loading() && !error() && !notFound() ? detail() : null}>
          {(data) => (
            <>
              <Scroll
                style={{ flex: 1 }}
                scrollbar={false}
                contentStyle={{
                  paddingHorizontal: isDesktop() ? 36 : isWideMobile() ? mobileGutter() : 0,
                  paddingTop: topPadding(isDesktop() || isWideMobile() ? 28 : Math.max(safeArea().top, 10) + 4),
                  paddingBottom: isDesktop() || isWideMobile() ? 40 : 26,
                }}
              >
                <View
                  style={{
                    height: 44,
                    paddingHorizontal: isDesktop() || isWideMobile() ? 0 : 10,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <IconButton testID="artist-back" icon="chev-left" label="返回" iconSize={24} onPress={back} />
                </View>

                <View
                  style={{
                    paddingHorizontal: isDesktop() || isWideMobile() ? 0 : 22,
                    paddingTop: isDesktop() ? 8 : 0,
                    flexDirection: isDesktop() ? "row" : "column",
                    alignItems: isDesktop() ? "center" : "center",
                    gap: isDesktop() ? 24 : 0,
                  }}
                >
                  <Cover
                    src={data().artist.imageUrl || undefined}
                    coverArt={data().artist.coverArt}
                    art="night"
                    size={isDesktop() ? 144 : 96}
                    radius={isDesktop() ? 72 : 48}
                    style={{ boxShadow: t().coverShadowPl }}
                  />
                  <View style={{ alignItems: isDesktop() ? "flex-start" : "center", minWidth: 0 }}>
                    <Text
                      style={{
                        marginTop: isDesktop() ? 0 : 14,
                        fontSize: isDesktop() ? 10.5 : 9.5,
                        fontWeight: 700,
                        letterSpacing: 1.9,
                        lineHeight: 13,
                        color: t().accent,
                      }}
                    >
                      ARTIST · 歌手
                    </Text>
                    <Text
                      style={{ numberOfLines: 2,
                        marginTop: 5,
                        fontFamily: FONT_SERIF,
                        fontWeight: 800,
                        fontSize: isDesktop() ? 38 : 26,
                        letterSpacing: 1.04,
                        lineHeight: isDesktop() ? 46 : 33,
                        color: t().text,
                        textAlign: isDesktop() ? "left" : "center",
                      }}
                    >
                      {data().artist.name}
                    </Text>
                    <Text
                      style={{
                        marginTop: 6,
                        fontSize: isDesktop() ? 13.5 : 12,
                        lineHeight: 18,
                        letterSpacing: 0.24,
                        color: t().text3,
                        textAlign: isDesktop() ? "left" : "center",
                      }}
                    >
                      {`${data().artist.albumCount} 张专辑 · ${data().songs.length} 首歌曲`}
                    </Text>
                  </View>
                </View>

                <If when={noSongs()}>
                  <Text
                    style={{
                      marginTop: 28,
                      paddingHorizontal: isDesktop() || isWideMobile() ? 0 : 28,
                      textAlign: "center",
                      fontSize: 12.5,
                      lineHeight: 20,
                      color: t().text3,
                    }}
                  >
                    这位歌手还没有可播放的作品。
                  </Text>
                </If>

                <If when={data().albums.length > 0}>
                  <View style={{ marginTop: isDesktop() ? 30 : 26, paddingHorizontal: isDesktop() || isWideMobile() ? 0 : 22 }}>
                    <SectionTitle title="专辑" en="Albums" />
                  </View>
                  <View style={{ paddingHorizontal: isDesktop() || isWideMobile() ? 0 : 22 }}>
                    <AlbumGrid>
                      <Each of={data().albums} key={(album) => album.id}>
                        {(album) => <AlbumCard album={album()} />}
                      </Each>
                    </AlbumGrid>
                  </View>
                </If>

                <If when={data().songs.length > 0}>
                  <View style={{ marginTop: isDesktop() ? 30 : 26, paddingHorizontal: isDesktop() || isWideMobile() ? 0 : 22 }}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "baseline",
                        justifyContent: "space-between",
                        gap: 10,
                      }}
                    >
                      <SectionTitle title="歌曲" en="Songs" />
                      <Text style={{ fontSize: 11.5, color: t().text3, letterSpacing: 0.23 }}>
                        {`共 ${data().songs.length} 首`}
                      </Text>
                    </View>
                    <View style={{ marginTop: 12 }}>
                      <Each of={data().songs} key={(song, idx) => `${idx}-${song.id}`}>
                        {(song, idx) => (
                          <TrackRow
                            track={song()}
                            likeButton
                            divider={idx() > 0}
                            onPlay={() => playSong(idx())}
                          />
                        )}
                      </Each>
                    </View>
                  </View>
                </If>
              </Scroll>
              <Dock />
            </>
          )}
        </If>
      </View>
    </NavPage>
  );
}
