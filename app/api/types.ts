/* ==========================================================================
   拾音 SHIYIN · 后端数据模型（与 server/routes 的响应保持一致）
   ========================================================================== */

export type UserRole = "admin" | "member";

export interface ApiUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  avatar: string;
  hasNavidromeBinding: boolean;
  navidromeUsername: string | null;
  createdAt: number;
}

export interface ProfilePatch {
  displayName?: string;
  avatar?: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  album: string;
  albumId?: string;
  coverArt?: string;
  duration: number;
  track?: number;
  discNumber?: number;
  year?: number;
  genre?: string;
  suffix?: string;
  bitRate?: number;
  size?: number;
  contentType?: string;
  playCount?: number;
  starred: boolean;
  created?: string;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  year?: number;
  coverArt?: string;
  songCount: number;
  duration: number;
  playCount: number;
  starred: boolean;
  created?: string;
  genre?: string;
}

export interface Artist {
  id: string;
  name: string;
  albumCount: number;
  coverArt?: string;
  imageUrl?: string;
  starred: boolean;
}

export interface Playlist {
  id: string;
  title: string;
  comment?: string;
  owner?: string;
  public: boolean;
  songCount: number;
  duration: number;
  changed?: string;
  coverArt?: string;
}

export interface LyricsLine {
  start?: number;
  end?: number;
  text: string;
  translation?: string;
}

export interface Lyrics {
  synced: boolean;
  lines: LyricsLine[];
}

export interface SearchResult {
  query: string;
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  total: number;
}

export interface Starred {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
}

export interface Discover {
  newest: Album[];
  frequent: Album[];
  recent: Album[];
  starred: Album[];
  random: Album[];
  genres: string[];
}

export interface Mood {
  id: string;
  label: string;
}

export interface LibraryStats {
  songs: number;
  albums: number;
  artists: number;
  playlists: number;
}

export interface ScrobbleSubmission {
  id: string;
  time?: number;
  submission?: boolean;
}

export type StarType = "song" | "album" | "artist" | "playlist";

export type SearchType = "all" | "song" | "album" | "artist" | "playlist";

export type SongSort = "recent" | "title" | "duration";

export type AlbumSort =
  | "newest"
  | "recent"
  | "frequent"
  | "starred"
  | "alphabetical"
  | "random";

export interface FetchSongsParams {
  sort?: SongSort;
  order?: "asc" | "desc";
  offset?: number;
  limit?: number;
  artistId?: string;
}

export interface FetchAlbumsParams {
  sort?: AlbumSort;
  offset?: number;
  limit?: number;
}

export interface SongsResult {
  songs: Track[];
  total: number;
  offset: number;
  limit: number;
}

export interface AlbumsResult {
  albums: Album[];
  offset: number;
  limit: number;
}

export interface AlbumDetail {
  album: Album;
  songs: Track[];
}

export interface ArtistDetail {
  artist: Artist;
  albums: Album[];
  songs: Track[];
}

export interface PlaylistDetail {
  playlist: Playlist;
  tracks: Track[];
}
