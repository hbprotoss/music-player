import type { ImageStyle } from "nsh";
import { Image, platform, safeArea, Scroll, signal, Text, View } from "nsh";
import { NavPage } from "nsh/base";
import { ApiError, coverUrl } from "../api/client";
import type { Album, LibraryStats, Mood } from "../api/types";
import { AlbumCard, AlbumGrid } from "../components/AlbumCard";
import { Art, Cover } from "../components/Cover";
import { Dock } from "../components/Dock";
import { eyebrowStyle } from "../components/forms";
import { Icon, type IconName } from "../components/Icon";
import { Chip, emptyNoteStyle, EmptyState, PrimaryButton, SectionTitle } from "../components/ui";
import { kick } from "../lib/async";
import { isAvatarId, type ArtId } from "../lib/avatars";
import { dateLabel, formatTime, formatTotalDuration, greetingFor } from "../lib/format";
import { openAlbum, openLibrary, openPlaylist, openProfile, switchTab } from "../nav";
import { loadAlbumDetail, loadDiscover, loadMood, loadMoods, loadStats } from "../state/catalog";
import { isDesktop } from "../state/layout";
import {
  currentTrack,
  hasCurrentTrack,
  isCollectionLiked,
  isPlaying,
  playTracks,
  progress,
  remaining,
  sourceId,
  sourceKind,
  sourceLabel,
  toggleCollectionLike,
  togglePlay,
} from "../state/player";
import { user } from "../state/session";
import { showToast } from "../state/ui";
import { FONT_LATIN, FONT_SERIF, ON_COVER, t } from "../theme";

function heroArtStyle(): ImageStyle {
  return {
    position: "absolute",
    left: 0,
    top: 0,
    width: "100%",
    height: "100%",
    objectFit: "cover",
  };
}

/** 编辑精选大卡上的玻璃图标按钮（奶油白图标，叠在封面暗部） */
function HeroIconButton(props: {
  testID: string;
  icon: IconName;
  label: string;
  active?: boolean;
  onPress: () => void;
}) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: Boolean(props.active) }}
      onPress={props.onPress}
      activeStyle={{ opacity: 0.8, scale: 0.94 }}
      hoverStyle={{ backgroundColor: "rgba(12, 12, 18, 0.62)" }}
      style={{
        width: 44,
        height: 44,
        flexShrink: 0,
        borderRadius: 22,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: props.active ? t().accentSoft : "rgba(12, 12, 18, 0.4)",
        borderWidth: 1,
        borderColor: props.active ? t().accentBorderSoft : "rgba(245, 239, 228, 0.26)",
        backdropFilter: "blur(14px)",
      }}
    >
      <Icon name={props.icon} size={18} color={props.active ? t().accent : ON_COVER} />
    </View>
  );
}

/** 首页：问候 + 心情筛选 + 继续聆听 + 为你精选（桌面端：编辑精选大卡 + 正在流行 + 四列网格） */
export function HomeScreen() {
  const now = new Date();
  const dateText = dateLabel(now);
  const hello = (): string => `${greetingFor(now)}，${user()?.displayName ?? ""}`;
  const avatarArt = (): ArtId => {
    const art = user()?.avatar;
    return isAvatarId(art) ? art : "night";
  };

  const moods = signal<Mood[]>([]);
  const moodId = signal("foryou");
  const featured = signal<Album[]>([]);
  const stats = signal<LibraryStats | null>(null);
  const desktopTrend = signal<Album[]>([]);
  const heroFailed = signal("");
  const loading = signal(true);
  const error = signal("");

  const continuePercent = (): number => Math.round(progress() * 100);
  const continueMeta = (): string => `已听 ${continuePercent()}% · 剩余 ${formatTime(remaining())}`;
  const shortcutLabel = (): string => (platform.os === "macos" || platform.os === "ios" ? "⌘ K" : "Ctrl K");

  const heroAlbum = (): Album | null => featured()[0] ?? null;
  const heroCover = (): string => heroAlbum()?.coverArt ?? "";
  const heroLiked = (): boolean => {
    const a = heroAlbum();
    return a ? isCollectionLiked(`album:${a.id}`) : false;
  };
  const heroMetaLine = (): string => {
    const a = heroAlbum();
    if (!a) return "";
    return [a.artist, a.year ? String(a.year) : "", a.genre || ""].filter(Boolean).join(" · ");
  };
  const heroCountLabel = (): string => {
    const a = heroAlbum();
    return a ? `${a.songCount} 首 · ${formatTotalDuration(a.duration)}` : "";
  };
  const trendAlbums = (): Album[] => {
    const list = desktopTrend().length ? desktopTrend() : featured();
    return list.slice(4).concat(list.slice(0, 4)).slice(0, 4);
  };
  const desktopAlbums = (): Album[] => featured().slice(0, 8);

  const selectMood = async (id: string): Promise<void> => {
    moodId.set(id);
    error.set("");
    try {
      const albums = await loadMood(id);
      if (moodId() !== id) return;
      featured.set(albums);
    } catch (e) {
      if (moodId() !== id) return;
      featured.set([]);
      const message = e instanceof ApiError ? e.message : "无法加载精选专辑";
      error.set(message);
      showToast(message);
    }
  };

  const loadHome = async (): Promise<void> => {
    loading.set(true);
    error.set("");
    try {
      const [ms, s] = await Promise.all([loadMoods(true), loadStats(true)]);
      moods.set(ms);
      stats.set(s);
      if (!ms.some((m) => m.id === moodId())) moodId.set(ms[0]?.id ?? "foryou");
      if (isDesktop()) {
        void loadDiscover(true)
          .then((d) => {
            desktopTrend.set(d.frequent.length ? d.frequent : d.newest);
          })
          .catch(() => {});
      }
      await selectMood(moodId());
    } catch (e) {
      error.set(e instanceof ApiError ? e.message : "无法加载首页");
    } finally {
      loading.set(false);
    }
  };
  kick(loadHome);

  const openSource = (): void => {
    if (!hasCurrentTrack()) return;
    const kind = sourceKind();
    const id = sourceId();
    if (kind && id) {
      if (kind === "playlist") openPlaylist(id);
      else openAlbum(id);
      return;
    }
    togglePlay();
  };

  const playAlbum = async (album: Album | null, random = false): Promise<void> => {
    if (!album) return;
    try {
      const { songs } = await loadAlbumDetail(album.id);
      if (!songs.length) {
        showToast("这张专辑里还没有歌曲");
        return;
      }
      const start = random ? Math.floor(Math.random() * songs.length) : 0;
      playTracks(songs, start, `来自专辑《${album.title}》`, { kind: "album", id: album.id }, random);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : "无法播放这张专辑");
    }
  };

  const toggleHeroLike = async (): Promise<void> => {
    const album = heroAlbum();
    if (!album) return;
    const ok = await toggleCollectionLike(`album:${album.id}`);
    if (ok) showToast(isCollectionLiked(`album:${album.id}`) ? "已收藏" : "已取消收藏");
  };

  return (
    <NavPage headerVisible={false} style={{ flex: 1, backgroundColor: t().bg1 }}>
      <View style={{ flex: 1, backgroundColor: t().bg1, backgroundImage: t().glow }}>
        {/* ---------- 桌面端首页 ---------- */}
        <If when={isDesktop()}>
          <Scroll
            style={{ flex: 1 }}
            scrollbar={false}
            contentStyle={{ paddingHorizontal: 36, paddingTop: 28, paddingBottom: 36 }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 24 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={eyebrowStyle()}>{dateText}</Text>
                <Text
                  style={{
                    numberOfLines: 1,
                    marginTop: 5,
                    fontFamily: FONT_SERIF,
                    fontWeight: 800,
                    fontSize: 30,
                    letterSpacing: 0.9,
                    lineHeight: 36,
                    color: t().text,
                  }}
                >
                  {hello()}
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View
                  testID="home-search"
                  role="button"
                  accessibilityLabel="搜索歌曲、歌手、歌单"
                  onPress={() => switchTab("search")}
                  activeStyle={{ opacity: 0.85 }}
                  hoverStyle={{ borderColor: t().line2, backgroundColor: t().hover }}
                  style={{
                    width: 276,
                    height: 44,
                    paddingLeft: 15,
                    paddingRight: 10,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 9,
                    borderRadius: 999,
                    backgroundColor: t().isLight ? "rgba(255, 255, 255, 0.75)" : "rgba(245, 239, 228, 0.055)",
                    borderWidth: 1,
                    borderColor: t().line,
                  }}
                >
                  <Icon name="search" size={18} color={t().text3} />
                  <Text
                    style={{
                      numberOfLines: 1,
                      flex: 1,
                      fontSize: 13,
                      letterSpacing: 0.26,
                      lineHeight: 18,
                      color: t().text3,
                    }}
                  >
                    搜索歌曲、歌手、歌单
                  </Text>
                  <View
                    style={{
                      paddingTop: 3,
                      paddingBottom: 3,
                      paddingLeft: 7,
                      paddingRight: 7,
                      borderRadius: 6,
                      backgroundColor: t().isLight ? "rgba(21, 33, 30, 0.05)" : "rgba(245, 239, 228, 0.07)",
                      borderWidth: 1,
                      borderColor: t().line,
                    }}
                  >
                    <Text style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: 0.42, lineHeight: 14, color: t().text3 }}>
                      {shortcutLabel()}
                    </Text>
                  </View>
                </View>
                <View
                  testID="home-profile"
                  role="button"
                  accessibilityLabel="个人资料"
                  onPress={openProfile}
                  activeStyle={{ opacity: 0.7 }}
                  style={{ width: 38, height: 38, borderRadius: 19, overflow: "hidden", flexShrink: 0 }}
                >
                  <Cover art={avatarArt()} size={38} radius={19} />
                </View>
              </View>
            </View>

            <If when={loading()}>
              <Text style={emptyNoteStyle()}>正在加载…</Text>
            </If>

            <If when={!loading() && !!error()}>
              <EmptyState
                testID="home-error"
                title="加载失败"
                message={error()}
                actionLabel="重试"
                onAction={() => {
                  void loadHome();
                }}
              />
            </If>

            <If when={!loading() && !error()}>
              <If when={moods().length > 0}>
                <View style={{ marginTop: 16, flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Each of={moods()} key={(m) => m.id}>
                    {(m) => (
                      <Chip
                        testID={`mood-${m().id}`}
                        label={m().label}
                        active={moodId() === m().id}
                        onPress={() => {
                          void selectMood(m().id);
                        }}
                      />
                    )}
                  </Each>
                </View>
              </If>

              {/* 继续聆听 */}
              <If when={hasCurrentTrack()}>
                <View
                  style={{
                    position: "relative",
                    marginTop: 18,
                    width: "100%",
                    maxWidth: 640,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 14,
                    paddingTop: 12,
                    paddingBottom: 12,
                    paddingLeft: 16,
                    paddingRight: 16,
                    borderRadius: 20,
                    overflow: "hidden",
                    backgroundColor: t().surface,
                    backgroundImage: t().cardGrad,
                    borderWidth: 1,
                    borderColor: t().line,
                  }}
                >
                  <View
                    testID="continue-open"
                    role="button"
                    accessibilityLabel={`打开 ${currentTrack().title}`}
                    onPress={openSource}
                    activeStyle={{ opacity: 0.85 }}
                    style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, zIndex: 1 }}
                  />
                  <Cover coverArt={currentTrack().coverArt} art="night" size={56} radius={14} />
                  <View style={{ flex: 1, minWidth: 0, pointerEvents: "none" }}>
                    <Text style={{ numberOfLines: 1, fontSize: 9.5, lineHeight: 13, letterSpacing: 0.2, color: t().text3 }}>
                      继续聆听
                    </Text>
                    <Text
                      style={{
                        numberOfLines: 1,
                        marginTop: 2,
                        fontFamily: FONT_SERIF,
                        fontWeight: 600,
                        fontSize: 15.5,
                        letterSpacing: 0.46,
                        lineHeight: 20,
                        color: t().text,
                      }}
                    >
                      {currentTrack().title}
                    </Text>
                    <Text style={{ numberOfLines: 1, marginTop: 2, fontSize: 11.5, lineHeight: 15, color: t().text3 }}>
                      {sourceLabel() || currentTrack().artist}
                    </Text>
                  </View>
                  <View
                    style={{
                      flexShrink: 0,
                      width: 120,
                      height: 4,
                      borderRadius: 99,
                      backgroundColor: t().progressTrack,
                      overflow: "hidden",
                    }}
                  >
                    <View
                      style={{
                        height: "100%",
                        width: `${continuePercent()}%`,
                        borderRadius: 99,
                        backgroundColor: t().accent,
                      }}
                    />
                  </View>
                  <Text style={{ numberOfLines: 1, flexShrink: 0, fontSize: 11, lineHeight: 15, color: t().text3 }}>
                    {continueMeta()}
                  </Text>
                  <View
                    testID="continue-play"
                    role="button"
                    accessibilityLabel={isPlaying() ? `暂停 ${currentTrack().title}` : `播放 ${currentTrack().title}`}
                    onPress={() => togglePlay()}
                    activeStyle={{ opacity: 0.8 }}
                    style={{
                      zIndex: 2,
                      width: 34,
                      height: 34,
                      flexShrink: 0,
                      borderRadius: 17,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: t().accent,
                    }}
                  >
                    <Icon name={isPlaying() ? "pause" : "play"} size={13} color={t().accentInk} />
                  </View>
                </View>
              </If>

              {/* 编辑精选大卡 + 正在流行 */}
              <If when={!!heroAlbum()}>
                <View
                  style={{
                    marginTop: 22,
                    display: "grid",
                    gridTemplateColumns: "1.52fr 1fr",
                    columnGap: 18,
                    rowGap: 18,
                    minHeight: 260,
                  }}
                >
                  <View
                    testID="hero-card"
                    style={{
                      position: "relative",
                      overflow: "hidden",
                      borderRadius: 28,
                      minHeight: 260,
                      paddingTop: 26,
                      paddingBottom: 26,
                      paddingLeft: 30,
                      paddingRight: 30,
                      flexDirection: "column",
                      justifyContent: "flex-end",
                      backgroundColor: "#3B1140",
                      boxShadow: "0 28px 52px -26px rgba(0, 0, 0, 0.75), inset 0 0 0 1px rgba(245, 239, 228, 0.1)",
                    }}
                  >
                    <View
                      style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        right: 0,
                        bottom: 0,
                        overflow: "hidden",
                      }}
                    >
                      <If
                        when={!!heroCover() && heroFailed() !== heroCover()}
                        else={<Art art="dusk" style={heroArtStyle()} />}
                      >
                        {() => (
                          <Image
                            src={coverUrl(heroCover(), 512)}
                            onError={() => heroFailed.set(heroCover())}
                            style={heroArtStyle()}
                          />
                        )}
                      </If>
                    </View>
                    <View
                      style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        right: 0,
                        bottom: 0,
                        backgroundImage:
                          "linear-gradient(90deg, rgba(17, 7, 21, 0.84) 0%, rgba(17, 7, 21, 0.56) 40%, rgba(17, 7, 21, 0.04) 80%), linear-gradient(0deg, rgba(17, 7, 21, 0.6) 0%, transparent 52%)",
                      }}
                    />
                    <View style={{ position: "relative", zIndex: 1, maxWidth: 420 }}>
                      <Text
                        style={{
                          fontSize: 10.5,
                          fontWeight: 700,
                          letterSpacing: 1.7,
                          lineHeight: 14,
                          color: "rgba(245, 239, 228, 0.8)",
                        }}
                      >
                        本周编辑精选 · EDITOR'S PICK
                      </Text>
                      <Text
                        style={{
                          numberOfLines: 2,
                          marginTop: 8,
                          fontFamily: FONT_SERIF,
                          fontWeight: 900,
                          fontSize: 44,
                          letterSpacing: 3.08,
                          lineHeight: 48,
                          color: ON_COVER,
                          textShadow: "0 6px 26px rgba(0, 0, 0, 0.4)",
                        }}
                      >
                        {heroAlbum()?.title ?? ""}
                      </Text>
                      <Text
                        style={{
                          marginTop: 10,
                          maxWidth: 360,
                          fontSize: 13.5,
                          lineHeight: 23,
                          color: "rgba(245, 239, 228, 0.84)",
                        }}
                      >
                        {heroMetaLine()}
                      </Text>
                      <View style={{ marginTop: 18, flexDirection: "row", alignItems: "center", gap: 10 }}>
                        <PrimaryButton
                          testID="hero-play"
                          label="立即播放"
                          icon="play"
                          iconSize={16}
                          onPress={() => {
                            void playAlbum(heroAlbum());
                          }}
                          style={{ height: 46, paddingHorizontal: 22 }}
                        />
                        <HeroIconButton
                          testID="hero-shuffle"
                          icon="shuffle"
                          label="随机播放"
                          onPress={() => {
                            void playAlbum(heroAlbum(), true);
                          }}
                        />
                        <HeroIconButton
                          testID="hero-like"
                          icon={heroLiked() ? "heart-fill" : "heart"}
                          label={heroLiked() ? "取消收藏" : "收藏"}
                          active={heroLiked()}
                          onPress={() => {
                            void toggleHeroLike();
                          }}
                        />
                      </View>
                    </View>
                    <View
                      style={{
                        position: "absolute",
                        right: 22,
                        top: 20,
                        zIndex: 1,
                        paddingTop: 6,
                        paddingBottom: 6,
                        paddingLeft: 12,
                        paddingRight: 12,
                        borderRadius: 999,
                        backgroundColor: "rgba(12, 8, 16, 0.4)",
                        borderWidth: 1,
                        borderColor: "rgba(245, 239, 228, 0.22)",
                        backdropFilter: "blur(12px)",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          letterSpacing: 0.46,
                          lineHeight: 16,
                          color: "rgba(245, 239, 228, 0.88)",
                        }}
                      >
                        {heroCountLabel()}
                      </Text>
                    </View>
                  </View>

                  {/* 正在流行 */}
                  <View
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      minWidth: 0,
                      paddingTop: 20,
                      paddingBottom: 14,
                      paddingLeft: 22,
                      paddingRight: 22,
                      borderRadius: 28,
                      backgroundColor: t().isLight ? "rgba(255, 255, 255, 0.72)" : t().surface,
                      borderWidth: 1,
                      borderColor: t().line,
                      boxShadow: t().isLight ? "0 18px 34px -28px rgba(21, 33, 30, 0.3)" : undefined,
                    }}
                  >
                    <View
                      style={{
                        flexShrink: 0,
                        flexDirection: "row",
                        alignItems: "baseline",
                        justifyContent: "space-between",
                        gap: 10,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
                        <Text
                          style={{
                            fontFamily: FONT_SERIF,
                            fontWeight: 700,
                            fontSize: 19,
                            letterSpacing: 0.57,
                            lineHeight: 25,
                            color: t().text,
                          }}
                        >
                          正在流行
                        </Text>
                        <Text
                          style={{
                            fontFamily: FONT_SERIF,
                            fontStyle: "italic",
                            fontSize: 15,
                            letterSpacing: 0.15,
                            lineHeight: 21,
                            color: t().text3,
                          }}
                        >
                          Trending
                        </Text>
                      </View>
                      <View
                        role="button"
                        accessibilityLabel="查看全部专辑"
                        onPress={openLibrary}
                        activeStyle={{ opacity: 0.6 }}
                        style={{ flexDirection: "row", alignItems: "center", gap: 3 }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: 500, letterSpacing: 0.24, color: t().text3 }}>
                          查看全部
                        </Text>
                        <Icon name="arrow-right" size={14} color={t().text3} />
                      </View>
                    </View>
                    <If
                      when={trendAlbums().length > 0}
                      else={<Text style={emptyNoteStyle()}>还没有可推荐的专辑</Text>}
                    >
                      <View
                        style={{
                          flex: 1,
                          marginTop: 8,
                          flexDirection: "column",
                          justifyContent: "space-between",
                        }}
                      >
                        <Each of={trendAlbums()} key={(a) => a.id}>
                          {(a, i) => (
                            <View
                              testID={`trend-${a().id}`}
                              role="button"
                              accessibilityLabel={a().title}
                              onPress={() => openAlbum(a().id)}
                              activeStyle={{ opacity: 0.85 }}
                              hoverStyle={{ backgroundColor: t().hover }}
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 11,
                                height: 47,
                                paddingLeft: 4,
                                paddingRight: 4,
                                borderRadius: 12,
                              }}
                            >
                              <Text
                                style={{
                                  width: 26,
                                  flexShrink: 0,
                                  fontFamily: FONT_LATIN,
                                  fontStyle: "italic",
                                  fontSize: 21,
                                  lineHeight: 24,
                                  color: t().accent,
                                }}
                              >
                                {String(i() + 1).padStart(2, "0")}
                              </Text>
                              <Cover coverArt={a().coverArt} art="night" size={42} radius={11} />
                              <View style={{ flex: 1, minWidth: 0 }}>
                                <Text
                                  style={{
                                    numberOfLines: 1,
                                    fontSize: 14,
                                    fontWeight: 600,
                                    letterSpacing: 0.14,
                                    lineHeight: 18,
                                    color: t().text,
                                  }}
                                >
                                  {a().title}
                                </Text>
                                <Text
                                  style={{
                                    numberOfLines: 1,
                                    marginTop: 2,
                                    fontSize: 11.5,
                                    lineHeight: 15,
                                    color: t().text3,
                                  }}
                                >
                                  {`${a().artist}${a().year ? ` · ${a().year}` : ""}`}
                                </Text>
                              </View>
                              <Text
                                style={{
                                  flexShrink: 0,
                                  fontSize: 11.5,
                                  fontWeight: 600,
                                  letterSpacing: 0.23,
                                  color: t().accent,
                                  fontVariant: ["tabular-nums"],
                                }}
                              >
                                {`${a().songCount} 首`}
                              </Text>
                            </View>
                          )}
                        </Each>
                      </View>
                    </If>
                  </View>
                </View>
              </If>

              {/* 为你精选 */}
              <View style={{ marginTop: 26 }}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <SectionTitle title="为你精选" en="For you" />
                  <View
                    role="button"
                    accessibilityLabel="全部专辑"
                    onPress={openLibrary}
                    activeStyle={{ opacity: 0.6 }}
                    style={{ flexDirection: "row", alignItems: "center", gap: 3 }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: 500, letterSpacing: 0.24, color: t().text3 }}>
                      {`全部 ${stats()?.albums ?? 0}`}
                    </Text>
                    <Icon name="arrow-right" size={14} color={t().text3} />
                  </View>
                </View>
                <If
                  when={desktopAlbums().length > 0}
                  else={<Text style={emptyNoteStyle()}>这个心情下还没有专辑</Text>}
                >
                  <AlbumGrid>
                    <Each of={desktopAlbums()} key={(a) => a.id}>
                      {(a) => <AlbumCard album={a()} />}
                    </Each>
                  </AlbumGrid>
                </If>
              </View>
            </If>
          </Scroll>
        </If>

        {/* ---------- 手机端首页 ---------- */}
        <If when={!isDesktop()}>
          <Scroll
            style={{ flex: 1 }}
            scrollbar={false}
            contentStyle={{
              paddingHorizontal: 20,
              paddingTop: Math.max(safeArea().top, 10) + 4,
              paddingBottom: 26,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={eyebrowStyle()}>{dateText}</Text>
                <Text
                  style={{ numberOfLines: 1,
                    marginTop: 6,
                    fontFamily: FONT_SERIF,
                    fontWeight: 800,
                    fontSize: 27,
                    letterSpacing: 0.81,
                    lineHeight: 34,
                    color: t().text,
                  }}
                >
                  {hello()}
                </Text>
              </View>
              <View
                testID="home-profile"
                role="button"
                accessibilityLabel="个人资料"
                onPress={openProfile}
                activeStyle={{ opacity: 0.7 }}
                style={{ width: 42, height: 42, borderRadius: 21, overflow: "hidden", flexShrink: 0 }}
              >
                <Cover art={avatarArt()} size={42} radius={21} />
              </View>
            </View>

            <If when={loading()}>
              <Text style={emptyNoteStyle()}>正在加载…</Text>
            </If>

            <If when={!loading() && !!error()}>
              <EmptyState
                testID="home-error"
                title="加载失败"
                message={error()}
                actionLabel="重试"
                onAction={() => {
                  void loadHome();
                }}
              />
            </If>

            <If when={!loading() && !error()}>
              <If when={moods().length > 0}>
                <Scroll
                  horizontal
                  scrollbar={false}
                  style={{ marginTop: 16, marginRight: -20 }}
                  contentStyle={{ flexDirection: "row", gap: 8, paddingRight: 20 }}
                >
                  <Each of={moods()} key={(m) => m.id}>
                    {(m) => (
                      <Chip
                        testID={`mood-${m().id}`}
                        label={m().label}
                        active={moodId() === m().id}
                        onPress={() => {
                          void selectMood(m().id);
                        }}
                      />
                    )}
                  </Each>
                </Scroll>
              </If>

              <If when={hasCurrentTrack()}>
                <View style={{ marginTop: 22 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                    <SectionTitle title="继续聆听" en="Keep on" />
                    <View
                      role="button"
                      accessibilityLabel="全部歌曲"
                      onPress={openLibrary}
                      activeStyle={{ opacity: 0.6 }}
                      style={{ flexDirection: "row", alignItems: "center", gap: 3 }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: 500, letterSpacing: 0.24, color: t().text3 }}>
                        全部
                      </Text>
                      <Icon name="arrow-right" size={14} color={t().text3} />
                    </View>
                  </View>
                  <Scroll
                    horizontal
                    scrollbar={false}
                    style={{ marginTop: 12, marginRight: -20 }}
                    contentStyle={{ flexDirection: "row", gap: 10, paddingRight: 20 }}
                  >
                    <View
                      style={{
                        position: "relative",
                        width: 292,
                        height: 104,
                        flexShrink: 0,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 10,
                        padding: 12,
                        borderRadius: 22,
                        overflow: "hidden",
                        backgroundColor: t().surface,
                        backgroundImage: t().cardGrad,
                        borderWidth: 1,
                        borderColor: t().line,
                      }}
                    >
                      <View
                        testID="continue-open"
                        role="button"
                        accessibilityLabel={`打开 ${currentTrack().title}`}
                        onPress={openSource}
                        activeStyle={{ opacity: 0.85 }}
                        style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, zIndex: 1 }}
                      />
                      <Cover coverArt={currentTrack().coverArt} art="night" size={64} radius={16} />
                      <View style={{ flex: 1, minWidth: 0, pointerEvents: "none" }}>
                        <If when={!!sourceLabel()}>
                          <Text
                            style={{ numberOfLines: 1, fontSize: 10, lineHeight: 13, letterSpacing: 0.2, color: t().text3 }}
                          >
                            {sourceLabel()}
                          </Text>
                        </If>
                        <Text
                          style={{ numberOfLines: 1,
                            marginTop: 3,
                            fontFamily: FONT_SERIF,
                            fontWeight: 600,
                            fontSize: 15.5,
                            letterSpacing: 0.46,
                            lineHeight: 20,
                            color: t().text,
                          }}
                        >
                          {currentTrack().title}
                        </Text>
                        <View
                          style={{
                            marginTop: 9,
                            height: 3,
                            borderRadius: 99,
                            backgroundColor: t().progressTrack,
                            overflow: "hidden",
                          }}
                        >
                          <View
                            style={{
                              height: "100%",
                              width: `${continuePercent()}%`,
                              borderRadius: 99,
                              backgroundColor: t().accent,
                            }}
                          />
                        </View>
                        <Text
                          style={{ numberOfLines: 1, marginTop: 6, fontSize: 10, lineHeight: 13, letterSpacing: 0.2, color: t().text3 }}
                        >
                          {continueMeta()}
                        </Text>
                      </View>
                      <View
                        testID="continue-play"
                        role="button"
                        accessibilityLabel={
                          isPlaying() ? `暂停 ${currentTrack().title}` : `播放 ${currentTrack().title}`
                        }
                        onPress={() => togglePlay()}
                        activeStyle={{ opacity: 0.8 }}
                        style={{
                          zIndex: 2,
                          width: 34,
                          height: 34,
                          flexShrink: 0,
                          borderRadius: 17,
                          alignItems: "center",
                          justifyContent: "center",
                          backgroundColor: t().accent,
                        }}
                      >
                        <Icon name={isPlaying() ? "pause" : "play"} size={13} color={t().accentInk} />
                      </View>
                    </View>
                  </Scroll>
                </View>
              </If>

              <View style={{ marginTop: 22 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <SectionTitle title="为你精选" en="For you" />
                  <View
                    role="button"
                    accessibilityLabel="全部专辑"
                    onPress={openLibrary}
                    activeStyle={{ opacity: 0.6 }}
                    style={{ flexDirection: "row", alignItems: "center", gap: 3 }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: 500, letterSpacing: 0.24, color: t().text3 }}>
                      {`全部 ${stats()?.albums ?? 0}`}
                    </Text>
                    <Icon name="arrow-right" size={14} color={t().text3} />
                  </View>
                </View>
                <If when={featured().length > 0} else={<Text style={emptyNoteStyle()}>这个心情下还没有专辑</Text>}>
                  <AlbumGrid>
                    <Each of={featured()} key={(a) => a.id}>
                      {(a) => <AlbumCard album={a()} />}
                    </Each>
                  </AlbumGrid>
                </If>
              </View>
            </If>
          </Scroll>
        </If>

        <Dock active="home" />
      </View>
    </NavPage>
  );
}
