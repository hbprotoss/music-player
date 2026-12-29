/* ==========================================================================
   拾音 SHIYIN · 曲库数据（单例缓存 + 加载函数）
   ========================================================================== */
import { signal } from "nsh";
import { ApiError } from "../api/client";
import {
  fetchAlbum,
  fetchAlbums,
  fetchArtist,
  fetchArtists,
  fetchDiscover,
  fetchMood,
  fetchMoods,
  fetchPlaylist,
  fetchPlaylists,
  fetchSongs,
  fetchStats,
  searchMusic,
} from "../api/music";
import type {
  Album,
  AlbumDetail,
  Artist,
  ArtistDetail,
  Discover,
  LibraryStats,
  Mood,
  Playlist,
  PlaylistDetail,
  SearchResult,
  SearchType,
  Track,
} from "../api/types";

const PAGE_SIZE = 500;
const MAX_PAGES = 100;

export interface LibraryState {
  loaded: boolean;
  loading: boolean;
  error: string;
  stats: LibraryStats | null;
  songs: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
}

function emptyLibrary(): LibraryState {
  return {
    loaded: false,
    loading: false,
    error: "",
    stats: null,
    songs: [],
    albums: [],
    artists: [],
    playlists: [],
  };
}

export const library = signal<LibraryState>(emptyLibrary());
export const moods = signal<Mood[]>([]);
export const discover = signal<Discover | null>(null);

let libraryPromise: Promise<void> | null = null;
let statsPromise: Promise<LibraryStats> | null = null;
let moodsPromise: Promise<Mood[]> | null = null;
let moodsLoaded = false;
let discoverPromise: Promise<Discover> | null = null;
let generation = 0;

/** 退出登录时清空缓存，并让仍在途的请求结果作废 */
export function resetCatalog(): void {
  generation += 1;
  libraryPromise = null;
  statsPromise = null;
  moodsPromise = null;
  discoverPromise = null;
  moodsLoaded = false;
  library.set(emptyLibrary());
  moods.set([]);
  discover.set(null);
}

async function loadAllSongs(): Promise<Track[]> {
  const all: Track[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetchSongs({ offset: all.length, limit: PAGE_SIZE });
    all.push(...res.songs);
    if (res.songs.length === 0) break;
    if (all.length >= res.total) break;
  }
  return all;
}

async function loadAllAlbums(): Promise<Album[]> {
  const all: Album[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetchAlbums({ sort: "alphabetical", offset: all.length, limit: PAGE_SIZE });
    all.push(...res.albums);
    if (res.albums.length < PAGE_SIZE) break;
  }
  return all;
}

export function loadLibrary(force = false): Promise<void> {
  if (libraryPromise) return libraryPromise;
  const state = library();
  if (!force && state.loaded) return Promise.resolve();

  const gen = generation;
  library.update((s) => ({ ...s, loading: true, error: "" }));

  let promise!: Promise<void>;
  promise = (async () => {
    try {
      const [stats, songs, albums, artists, playlists] = await Promise.all([
        fetchStats(),
        loadAllSongs(),
        loadAllAlbums(),
        fetchArtists(),
        fetchPlaylists(),
      ]);
      if (gen !== generation) return;
      library.set({
        loaded: true,
        loading: false,
        error: "",
        stats,
        songs,
        albums,
        artists,
        playlists,
      });
    } catch (error) {
      if (gen === generation) {
        library.update((s) => ({
          ...s,
          loading: false,
          error: error instanceof ApiError ? error.message : "无法加载音乐库",
        }));
      }
      throw error;
    } finally {
      if (libraryPromise === promise) libraryPromise = null;
    }
  })();
  libraryPromise = promise;
  return promise;
}

export function loadStats(force = false): Promise<LibraryStats> {
  if (statsPromise) return statsPromise;
  const current = library().stats;
  if (!force && current) return Promise.resolve(current);

  const gen = generation;
  const promise = fetchStats()
    .then((stats) => {
      if (gen === generation) library.update((s) => ({ ...s, stats }));
      return stats;
    })
    .finally(() => {
      if (statsPromise === promise) statsPromise = null;
    });
  statsPromise = promise;
  return promise;
}

export function loadMoods(force = false): Promise<Mood[]> {
  if (moodsPromise) return moodsPromise;
  if (!force && moodsLoaded) return Promise.resolve(moods());

  const gen = generation;
  const promise = fetchMoods()
    .then((list) => {
      if (gen === generation) {
        moods.set(list);
        moodsLoaded = true;
      }
      return list;
    })
    .finally(() => {
      if (moodsPromise === promise) moodsPromise = null;
    });
  moodsPromise = promise;
  return promise;
}

export async function loadMood(id: string): Promise<Album[]> {
  return fetchMood(id);
}

export function loadDiscover(force = false): Promise<Discover> {
  if (discoverPromise) return discoverPromise;
  const current = discover();
  if (!force && current) return Promise.resolve(current);

  const gen = generation;
  const promise = fetchDiscover()
    .then((data) => {
      if (gen === generation) discover.set(data);
      return data;
    })
    .finally(() => {
      if (discoverPromise === promise) discoverPromise = null;
    });
  discoverPromise = promise;
  return promise;
}

export async function loadAlbumDetail(id: string): Promise<AlbumDetail> {
  return fetchAlbum(id);
}

export async function loadPlaylistDetail(id: string): Promise<PlaylistDetail> {
  return fetchPlaylist(id);
}

export async function loadArtistDetail(id: string): Promise<ArtistDetail> {
  return fetchArtist(id);
}

export async function searchLibrary(
  q: string,
  type: SearchType = "all",
  signal?: AbortSignal,
): Promise<SearchResult> {
  return searchMusic(q, type, signal);
}
