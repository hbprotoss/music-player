import { safeArea, Scroll, signal, Text, View } from "nsh";
import { NavPage } from "nsh/base";
import { ApiError } from "../api/client";
import type { Album, LibraryStats, Mood } from "../api/types";
import { AlbumCard, AlbumGrid } from "../components/AlbumCard";
import { Cover } from "../components/Cover";
import { Dock } from "../components/Dock";
import { eyebrowStyle } from "../components/forms";
import { Icon } from "../components/Icon";
import { Chip, emptyNoteStyle, EmptyState, SectionTitle } from "../components/ui";
import { kick } from "../lib/async";
import { isAvatarId, type ArtId } from "../lib/avatars";
import { dateLabel, formatTime, greetingFor } from "../lib/format";
import { openAlbum, openLibrary, openPlaylist, openProfile } from "../nav";
import { loadMood, loadMoods, loadStats } from "../state/catalog";
import {
  currentTrack,
  hasCurrentTrack,
  isPlaying,
  progress,
  remaining,
  sourceId,
  sourceKind,
  sourceLabel,
  togglePlay,
} from "../state/player";
import { user } from "../state/session";
import { showToast } from "../state/ui";
import { FONT_SERIF, t } from "../theme";

/** 首页：问候 + 心情筛选 + 继续聆听 + 为你精选 */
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
  const loading = signal(true);
  const error = signal("");

  const continuePercent = (): number => Math.round(progress() * 100);
  const continueMeta = (): string => `已听 ${continuePercent()}% · 剩余 ${formatTime(remaining())}`;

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

  return (
    <NavPage headerVisible={false} style={{ flex: 1, backgroundColor: t().bg1 }}>
      <View style={{ flex: 1, backgroundColor: t().bg1, backgroundImage: t().glow }}>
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

        <Dock active="home" />
      </View>
    </NavPage>
  );
}
