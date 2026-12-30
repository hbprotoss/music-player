import type { ImageStyle } from "nsh";
import { Image, safeArea, Scroll, signal, Text, View } from "nsh";
import { NavPage } from "nsh/base";
import { ApiError, coverUrl } from "../api/client";
import type { Track } from "../api/types";
import { Art, Cover } from "../components/Cover";
import { EqBars } from "../components/EqBars";
import { MiniAvatar } from "../components/ui";
import { MiniPlayer } from "../components/MiniPlayer";
import { IconButton, PrimaryButton, EmptyState } from "../components/ui";
import { kick } from "../lib/async";
import { formatTime, formatTotalDuration } from "../lib/format";
import { back, openLibrary, openNowPlaying } from "../nav";
import { loadAlbumDetail, loadPlaylistDetail } from "../state/catalog";
import { isDesktop, isWideMobile, topPadding } from "../state/layout";
import {
  currentTrack,
  isCollectionLiked,
  isPlaying,
  playTracks,
  toggleCollectionLike,
} from "../state/player";
import { showToast } from "../state/ui";
import { FONT_LATIN, FONT_SERIF, t } from "../theme";

interface CollectionVM {
  title: string;
  eyebrow: string;
  pill: string;
  coverArt?: string;
  curator: string;
  metaTop: string;
  metaBottom: string;
  tracks: Track[];
  label: string;
  likeKey: string;
}

function heroArtStyle(): ImageStyle {
  const p = t();
  return {
    position: "absolute",
    left: "-22%",
    top: -70,
    width: "144%",
    height: isDesktop() ? 520 : 470,
    opacity: p.isLight ? 0.6 : 0.82,
    filter: p.isLight ? "blur(46px) saturate(1.25) brightness(1.4)" : "blur(46px) saturate(1.3)",
  };
}

/** 歌单 / 专辑详情页 */
export function CollectionScreen(props: { kind: "playlist" | "album"; id: string }) {
  const loading = signal(true);
  const error = signal("");
  const vm = signal<CollectionVM | null>(null);
  const heroFailed = signal(false);
  let requestId = 0;

  const heroUrl = (): string => vm()?.coverArt ?? "";
  /** 宽窗口（桌面端与宽屏移动端）：曲目行带悬停与内边距，操作区左对齐 */
  const wide = (): boolean => isDesktop() || isWideMobile();

  const loadDetail = async (): Promise<void> => {
    const currentRequest = ++requestId;
    loading.set(true);
    error.set("");
    vm.set(null);
    heroFailed.set(false);
    try {
      let next: CollectionVM;
      if (props.kind === "playlist") {
        const { playlist, tracks } = await loadPlaylistDetail(props.id);
        const total = tracks.reduce((sum, tr) => sum + tr.duration, 0);
        const title = playlist.title;
        next = {
          title,
          eyebrow: playlist.comment?.trim() || "PLAYLIST · 歌单",
          pill: "歌单",
          coverArt: playlist.coverArt || tracks[0]?.coverArt,
          curator: playlist.owner || "Navidrome",
          metaTop: `${tracks.length} 首 · ${formatTotalDuration(total)}`,
          metaBottom: playlist.public ? "公开歌单" : "私人歌单",
          tracks,
          label: `来自歌单 · ${title.replace(/\n/g, " ")}`,
          likeKey: `playlist:${props.id}`,
        };
      } else {
        const { album, songs } = await loadAlbumDetail(props.id);
        const total = songs.reduce((sum, tr) => sum + tr.duration, 0);
        const title = album.title;
        next = {
          title,
          eyebrow: "ALBUM" + (album.year ? ` · ${album.year}` : ""),
          pill: "专辑",
          coverArt: album.coverArt || songs[0]?.coverArt,
          curator: album.artist,
          metaTop: `${songs.length} 首 · ${formatTotalDuration(total)}`,
          metaBottom: album.year ? `${album.year} 年发行` : album.genre || "专辑",
          tracks: songs,
          label: `来自专辑《${title}》`,
          likeKey: `album:${props.id}`,
        };
      }
      if (currentRequest !== requestId) return;
      vm.set(next);
    } catch (e) {
      if (currentRequest !== requestId) return;
      error.set(e instanceof ApiError ? e.message : `无法加载${props.kind === "playlist" ? "歌单" : "专辑"}`);
    } finally {
      if (currentRequest === requestId) loading.set(false);
    }
  };
  kick(loadDetail);

  const playAll = (): void => {
    const data = vm();
    if (!data || !data.tracks.length) return;
    playTracks(data.tracks, 0, data.label, { kind: props.kind, id: props.id });
    openNowPlaying(false);
  };

  const shuffleAll = (): void => {
    const data = vm();
    if (!data || !data.tracks.length) return;
    const start = Math.floor(Math.random() * data.tracks.length);
    playTracks(data.tracks, start, data.label, { kind: props.kind, id: props.id }, true);
    openNowPlaying(false);
  };

  const playAt = (index: number): void => {
    const data = vm();
    if (!data) return;
    playTracks(data.tracks, index, data.label, { kind: props.kind, id: props.id });
    openNowPlaying(false);
  };

  const onToggleLike = async (): Promise<void> => {
    const data = vm();
    if (!data) return;
    const key = data.likeKey;
    const ok = await toggleCollectionLike(key);
    if (!ok) return;
    if (vm()?.likeKey !== key) return;
    showToast(isCollectionLiked(key) ? "已收藏" : "已取消收藏");
  };

  return (
    <NavPage headerVisible={false} style={{ flex: 1, backgroundColor: t().bg1 }}>
      <View style={{ flex: 1, backgroundColor: t().bg1, position: "relative", overflow: "hidden" }}>
        <If when={!!vm()}>
          <View
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 0,
              height: isDesktop() ? 520 : 470,
              overflow: "hidden",
              pointerEvents: "none",
            }}
          >
            <If
              when={!!heroUrl() && !heroFailed()}
              else={<Art art="night" style={heroArtStyle()} />}
            >
              {() => (
                <Image src={coverUrl(heroUrl(), 512)} onError={() => heroFailed.set(true)} style={heroArtStyle()} />
              )}
            </If>
            <View
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: 0,
                bottom: 0,
                backgroundImage: t().ambientShadeHero,
              }}
            />
          </View>
        </If>

        <If when={loading()}>
          <EmptyState title="正在加载…" />
        </If>

        <If when={!loading() && !!error()}>
          <EmptyState
            title="加载失败"
            message={error()}
            actionLabel="重试"
            onAction={() => {
              void loadDetail();
            }}
          />
        </If>

        <If when={!loading() && !error() && !!vm()}>
          <Scroll
            style={{ flex: 1 }}
            scrollbar={false}
            contentStyle={{
              paddingTop: topPadding(isDesktop() ? 0 : Math.max(safeArea().top, 10) + 4),
              paddingBottom: isDesktop() ? 36 : 22,
            }}
          >
            <View
              style={{
                height: isDesktop() ? 60 : 44,
                paddingHorizontal: isDesktop() ? 30 : isWideMobile() ? 22 : 10,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <IconButton testID="collection-back" icon="chev-left" label="返回" iconSize={24} onPress={back} />
              <View style={{ flexDirection: "row", gap: 2 }}>
                <IconButton
                  icon="share"
                  label="分享"
                  iconSize={20}
                  onPress={() => showToast("分享文案已复制（示例）")}
                />
                <IconButton
                  icon="more"
                  label="更多"
                  iconSize={21}
                  onPress={() => showToast("更多操作暂未开放")}
                />
              </View>
            </View>

            <If when={vm()}>
              {(data) => (
                <View
                  style={{
                    marginTop: isDesktop() ? 8 : 4,
                    paddingHorizontal: isDesktop() ? 36 : isWideMobile() ? 32 : 22,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: isDesktop() ? 28 : 16,
                  }}
                >
                  <Cover
                    coverArt={data().coverArt}
                    art="night"
                    size={isDesktop() ? 200 : isWideMobile() ? 164 : 134}
                    radius={isDesktop() ? 28 : 24}
                    style={{ boxShadow: t().coverShadowPl }}
                  >
                    <View
                      style={{
                        position: "absolute",
                        left: 10,
                        bottom: 10,
                        height: 24,
                        paddingHorizontal: 10,
                        borderRadius: 999,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: "rgba(8, 8, 12, 0.5)",
                      }}
                    >
                      <Text style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 1.05, lineHeight: 14, color: "#F5EFE4" }}>
                        {data().pill}
                      </Text>
                    </View>
                  </Cover>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={{ numberOfLines: 2,
                        fontSize: isDesktop() ? 10.5 : 9.5,
                        fontWeight: 700,
                        letterSpacing: isDesktop() ? 1.68 : 0.95,
                        lineHeight: 13,
                        color: t().accent,
                        textTransform: "uppercase",
                      }}
                    >
                      {data().eyebrow}
                    </Text>
                    <Text
                      style={{ numberOfLines: 2,
                        marginTop: isDesktop() ? 8 : 6,
                        fontFamily: FONT_SERIF,
                        fontWeight: 800,
                        fontSize: isDesktop() ? 40 : isWideMobile() ? 32 : 25,
                        letterSpacing: isDesktop() ? 1.6 : 1,
                        lineHeight: isDesktop() ? 48 : isWideMobile() ? 39 : 32,
                        color: t().text,
                      }}
                    >
                      {data().title}
                    </Text>
                    <View style={{ marginTop: isDesktop() ? 14 : 9, flexDirection: "row", alignItems: "center", gap: 7 }}>
                      <MiniAvatar text={data().curator.slice(0, 1)} size={22} />
                      <Text
                        style={{ numberOfLines: 1,
                          flexShrink: 1,
                          fontSize: isDesktop() ? 13.5 : 12.5,
                          fontWeight: 600,
                          letterSpacing: 0.25,
                          color: t().text2,
                        }}
                      >
                        {data().curator}
                      </Text>
                    </View>
                    <Text
                      style={{
                        marginTop: isDesktop() ? 10 : 7,
                        fontSize: isDesktop() ? 12.5 : 11.5,
                        lineHeight: 18,
                        letterSpacing: 0.23,
                        color: t().text3,
                      }}
                    >
                      {`${data().metaTop}\n${data().metaBottom}`}
                    </Text>
                  </View>
                </View>
              )}
            </If>

            <If when={vm()}>
              {(data) => (
                <View
                  style={{
                    marginTop: isDesktop() ? 26 : 18,
                    paddingHorizontal: isDesktop() ? 36 : isWideMobile() ? 32 : 22,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: isDesktop() ? 12 : 10,
                  }}
                >
                  <PrimaryButton
                    testID="collection-play-all"
                    label="播放全部"
                    icon="play"
                    iconSize={18}
                    large
                    onPress={playAll}
                    style={wide() ? { flex: "none", paddingHorizontal: 28 } : { flex: 1 }}
                  />
                  <IconButton
                    testID="collection-shuffle"
                    icon="shuffle"
                    label="随机播放"
                    variant="round50"
                    iconSize={20}
                    onPress={shuffleAll}
                  />
                  <IconButton
                    testID="collection-like"
                    icon={isCollectionLiked(data().likeKey) ? "heart-fill" : "heart"}
                    label={isCollectionLiked(data().likeKey) ? "取消收藏" : "收藏"}
                    variant="round50"
                    iconSize={20}
                    active={isCollectionLiked(data().likeKey)}
                    onPress={() => {
                      void onToggleLike();
                    }}
                  />
                </View>
              )}
            </If>

            <If when={vm()}>
              {(data) => (
                <View
                  style={{
                    marginTop: isDesktop() ? 20 : 12,
                    paddingHorizontal: isDesktop() ? 36 : isWideMobile() ? 32 : 22,
                    paddingBottom: isDesktop() ? 36 : 0,
                  }}
                >
                  <Each of={data().tracks} key={(tr, idx) => `${idx}-${tr.id}`}>
                    {(tr, i) => {
                      const isCurrent = (): boolean => currentTrack().id === tr().id;
                      return (
                        <View
                          testID={`collection-track-${i()}`}
                          role="button"
                          accessibilityLabel={`播放 ${tr().title} - ${tr().artist}`}
                          onPress={() => playAt(i())}
                          activeStyle={{ opacity: 0.8 }}
                          hoverStyle={wide() ? { backgroundColor: t().hover } : undefined}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: isDesktop() ? 14 : 11,
                            height: wide() ? 64 : 59,
                            paddingHorizontal: wide() ? 12 : 0,
                            marginHorizontal: wide() ? -12 : 0,
                            borderRadius: wide() ? 14 : 0,
                          }}
                        >
                          <View
                            style={{
                              width: 20,
                              flexShrink: 0,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <If
                              when={isCurrent() && isPlaying()}
                              else={
                                <Text
                                  style={{
                                    fontFamily: FONT_LATIN,
                                    fontSize: isDesktop() ? 19 : 17,
                                    lineHeight: 20,
                                    color: t().text3,
                                  }}
                                >
                                  {i() + 1}
                                </Text>
                              }
                            >
                              <EqBars size="sm" />
                            </If>
                          </View>
                          <Cover coverArt={tr().coverArt} art="night" size={44} radius={12} />
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text
                              style={{ numberOfLines: 1,
                                fontSize: isDesktop() ? 15 : 14.5,
                                fontWeight: 600,
                                letterSpacing: 0.15,
                                lineHeight: 19,
                                color: isCurrent() ? t().accent : t().text,
                              }}
                            >
                              {tr().title}
                            </Text>
                            <Text
                              style={{
                                numberOfLines: 1,
                                marginTop: 2,
                                fontSize: isDesktop() ? 12.5 : 11.5,
                                lineHeight: 15,
                                color: t().text3,
                              }}
                            >
                              {`${tr().artist} · ${tr().album}`}
                            </Text>
                          </View>
                          <Text
                            style={{
                              fontSize: isDesktop() ? 13 : 12,
                              color: isCurrent() ? t().accent : t().text3,
                              fontVariant: ["tabular-nums"],
                            }}
                          >
                            {formatTime(tr().duration)}
                          </Text>
                        </View>
                      );
                    }}
                  </Each>
                </View>
              )}
            </If>
          </Scroll>

          <If when={!isDesktop()}>
            <View
              style={{
                flexShrink: 0,
                width: "100%",
                maxWidth: isWideMobile() ? 720 : undefined,
                alignSelf: "center",
                paddingHorizontal: 14,
                paddingTop: 4,
                paddingBottom: Math.max(safeArea().bottom, 14),
              }}
            >
              <MiniPlayer secondary="queue" />
            </View>
          </If>
        </If>

        <If when={!loading() && !error() && !vm()}>
          <EmptyState
            title={`没有找到这个${props.kind === "playlist" ? "歌单" : "专辑"}`}
            message="它可能已经被移除了，去音乐库看看别的吧。"
            actionLabel="去音乐库"
            onAction={openLibrary}
          />
        </If>
      </View>
    </NavPage>
  );
}
