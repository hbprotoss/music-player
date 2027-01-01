/* ==========================================================================
   拾音 SHIYIN · 我的收藏派生逻辑（纯函数：曲库快照 + 收藏状态 → 收藏页视图）
   ========================================================================== */
import type { Album, Track } from "../api/types";

export interface FavoriteTrack {
  track: Track;
  /** 仅因所在专辑被收藏而出现时记录来源专辑；单独喜欢的歌为 undefined */
  fromAlbum?: Album;
}

export interface FavoritesView {
  albums: Album[];
  tracks: FavoriteTrack[];
}

const ALBUM_PREFIX = "album:";

export function deriveFavorites(
  songs: Track[],
  albums: Album[],
  likedSongIds: string[],
  likedCollectionKeys: string[],
): FavoritesView {
  const likedAlbumIds = new Set(
    likedCollectionKeys.filter((key) => key.startsWith(ALBUM_PREFIX)).map((key) => key.slice(ALBUM_PREFIX.length)),
  );
  const favoriteAlbums = albums
    .filter((album) => likedAlbumIds.has(album.id))
    .sort((a, b) => a.title.localeCompare(b.title, "zh-Hans-CN"));

  const byId = new Map(songs.map((song) => [song.id, song]));
  const seen = new Set<string>();
  const tracks: FavoriteTrack[] = [];

  // 单独喜欢的歌按收藏顺序在前
  for (const id of likedSongIds) {
    const track = byId.get(id);
    if (!track || seen.has(id)) continue;
    seen.add(id);
    tracks.push({ track });
  }

  // 按专辑分组一次遍历，避免每张收藏专辑都全量扫描曲库
  const byAlbumId = new Map<string | undefined, Track[]>();
  for (const song of songs) {
    const group = byAlbumId.get(song.albumId);
    if (group) group.push(song);
    else byAlbumId.set(song.albumId, [song]);
  }

  // 收藏专辑带入的歌曲：按专辑顺序、碟号/曲目号升序，跳过已出现的歌
  for (const album of favoriteAlbums) {
    const albumSongs = (byAlbumId.get(album.id) ?? [])
      .slice()
      .sort((a, b) => (a.discNumber ?? 0) - (b.discNumber ?? 0) || (a.track ?? 0) - (b.track ?? 0));
    for (const track of albumSongs) {
      if (seen.has(track.id)) continue;
      seen.add(track.id);
      tracks.push({ track, fromAlbum: album });
    }
  }

  return { albums: favoriteAlbums, tracks };
}
