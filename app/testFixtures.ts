/* ==========================================================================
   拾音 SHIYIN · 测试用的假后端（nsh test 的 network 路由）
   与 server/routes 的响应结构保持一致；数据覆盖 3 首歌、2 张专辑、2 位歌手、
   1 个歌单、3 个心情、1 份同步歌词。
   ========================================================================== */
import type { StubRequest, StubResponse } from "nsh/test";
import type {
  Album,
  ApiUser,
  Artist,
  Discover,
  LibraryStats,
  Lyrics,
  Mood,
  Playlist,
  SearchResult,
  StarType,
  Track,
} from "./api/types";

export const BASE = "http://127.0.0.1:8787";
export const TOKEN = "tok-test-123";

export function makeUser(overrides: Partial<ApiUser> = {}): ApiUser {
  return {
    id: 1,
    username: "lin",
    displayName: "阿林",
    role: "member",
    active: true,
    avatar: "dusk",
    hasNavidromeBinding: true,
    navidromeUsername: "lin_nd",
    createdAt: 1700000000,
    ...overrides,
  };
}

export const TRACKS: Track[] = [
  {
    id: "t1",
    title: "夜行列车",
    artist: "林深处",
    artistId: "ar1",
    album: "夜色温柔",
    albumId: "al1",
    coverArt: "c1",
    duration: 214,
    track: 1,
    suffix: "flac",
    bitRate: 1000,
    starred: false,
  },
  {
    id: "t2",
    title: "潮汐来信",
    artist: "苏晚",
    artistId: "ar2",
    album: "海边的房间",
    albumId: "al2",
    coverArt: "c2",
    duration: 187,
    track: 1,
    suffix: "mp3",
    bitRate: 320,
    starred: false,
  },
  {
    id: "t3",
    title: "城市微光",
    artist: "林深处",
    artistId: "ar1",
    album: "夜色温柔",
    albumId: "al1",
    coverArt: "c1",
    duration: 251,
    track: 2,
    suffix: "flac",
    bitRate: 1000,
    starred: false,
  },
];

export const ALBUMS: Album[] = [
  {
    id: "al1",
    title: "夜色温柔",
    artist: "林深处",
    artistId: "ar1",
    year: 2023,
    coverArt: "c1",
    songCount: 2,
    duration: 465,
    playCount: 10,
    starred: false,
    genre: "民谣",
  },
  {
    id: "al2",
    title: "海边的房间",
    artist: "苏晚",
    artistId: "ar2",
    year: 2021,
    coverArt: "c2",
    songCount: 1,
    duration: 187,
    playCount: 5,
    starred: false,
    genre: "流行",
  },
];

export const ARTISTS: Artist[] = [
  { id: "ar1", name: "林深处", albumCount: 1, coverArt: "c1", starred: false },
  { id: "ar2", name: "苏晚", albumCount: 1, coverArt: "c2", starred: false },
];

export const PLAYLISTS: Playlist[] = [
  {
    id: "pl1",
    title: "深夜电台 Vol.12",
    comment: "给失眠的人",
    owner: "lin",
    public: true,
    songCount: 3,
    duration: 652,
    coverArt: "c1",
  },
];

export const MOODS: Mood[] = [
  { id: "foryou", label: "为你推荐" },
  { id: "night", label: "深夜" },
  { id: "morning", label: "清晨" },
];

export const MOOD_ALBUMS: Record<string, Album[]> = {
  foryou: [ALBUMS[0], ALBUMS[1]],
  night: [ALBUMS[0]],
  morning: [ALBUMS[1]],
};

export const STATS: LibraryStats = { songs: 3, albums: 2, artists: 2, playlists: 1 };

export const DISCOVER: Discover = {
  newest: [ALBUMS[0]],
  frequent: [ALBUMS[1]],
  recent: [ALBUMS[1]],
  starred: [ALBUMS[0]],
  random: [ALBUMS[0], ALBUMS[1]],
  genres: ["民谣", "流行", "电子"],
};

export const LYRICS_T1: Lyrics = {
  synced: true,
  lines: [
    { start: 0, end: 5, text: "夜色漫过站台", translation: "Night spills over the platform" },
    { start: 5, end: 10, text: "灯火一盏盏亮起来" },
    { start: 10, end: 20, text: "我们沿着铁轨慢慢走", translation: "We walk slowly along the rails" },
    { start: 20, end: 40, text: "风把远方吹得很近" },
  ],
};

/** 一段 1 秒、8kHz、8-bit 单声道的静音 WAV（所有字节 < 0x80，可安全放进字符串响应体） */
export function wavBody(seconds = 1): string {
  const sampleRate = 8000;
  const dataSize = sampleRate * seconds;
  const bytes: number[] = [];
  const pushStr = (s: string): void => {
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
  };
  const pushU32 = (n: number): void => {
    bytes.push(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff);
  };
  const pushU16 = (n: number): void => {
    bytes.push(n & 0xff, (n >>> 8) & 0xff);
  };
  pushStr("RIFF");
  pushU32(36 + dataSize);
  pushStr("WAVE");
  pushStr("fmt ");
  pushU32(16);
  pushU16(1);
  pushU16(1);
  pushU32(sampleRate);
  pushU32(sampleRate);
  pushU16(1);
  pushU16(8);
  pushStr("data");
  pushU32(dataSize);
  for (let i = 0; i < dataSize; i++) bytes.push(0);
  let out = "";
  for (let i = 0; i < bytes.length; i += 4096) {
    out += String.fromCharCode(...bytes.slice(i, i + 4096));
  }
  return out;
}

function header(req: StubRequest, name: string): string {
  const lower = name.toLowerCase();
  for (const key of Object.keys(req.headers ?? {})) {
    if (key.toLowerCase() === lower) return req.headers[key];
  }
  return "";
}

function json(status: number, body: unknown): StubResponse {
  return { status, body };
}

function fail(status: number, code: string, message: string): StubResponse {
  return { status, body: { error: { code, message } } };
}

export interface FakeServerOptions {
  user?: Partial<ApiUser>;
  password?: string;
  /** 登录时是否返回 token（模拟缺少 X-Session-Token 头时的旧行为） */
  sessionToken?: string;
  /** 模拟旧版服务端：即使带了 X-Session-Token 头也不返回 token */
  omitToken?: boolean;
  /** 让某些路径的请求直接失败，用于测试错误分支 */
  failure?: { match: string; status: number; code: string; message: string } | null;
  /** 单曲音频返回错误 */
  audioError?: boolean;
}

export interface FakeServer {
  routes: Record<string, (req: StubRequest) => StubResponse>;
  state: {
    user: ApiUser;
    password: string;
    token: string;
    starred: Record<StarType, string[]>;
    scrobbles: { id: string; time?: number; submission?: boolean }[];
  };
}

/** 生成 open() 的 network 路由：所有方法都交给同一个处理函数按路径分发 */
export function fakeServer(options: FakeServerOptions = {}): FakeServer {
  const state: FakeServer["state"] = {
    user: makeUser(options.user),
    password: options.password ?? "secret",
    token: options.sessionToken ?? TOKEN,
    starred: { song: [], album: [], artist: [], playlist: [] },
    scrobbles: [],
  };

  const decode = (s: string): string => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  };

  const requireAuth = (req: StubRequest): StubResponse | null => {
    if (header(req, "authorization") !== `Bearer ${state.token}`) {
      return fail(401, "unauthorized", "请先登录");
    }
    return null;
  };

  const handle = (req: StubRequest): StubResponse => {
    if (options.failure && req.url.includes(options.failure.match)) {
      return fail(options.failure.status, options.failure.code, options.failure.message);
    }

    const schemeEnd = req.url.indexOf("://");
    const pathStart = schemeEnd >= 0 ? req.url.indexOf("/", schemeEnd + 3) : 0;
    const full = pathStart >= 0 ? req.url.slice(pathStart) : req.url;
    const qIndex = full.indexOf("?");
    const path = qIndex >= 0 ? full.slice(0, qIndex) : full;
    const query = new URLSearchParams(qIndex >= 0 ? full.slice(qIndex + 1) : "");
    const method = req.method.toUpperCase();
    const body: Record<string, unknown> = req.body ? (JSON.parse(req.body) as Record<string, unknown>) : {};

    /* ---------- 鉴权 ---------- */
    if (method === "POST" && path === "/api/auth/login") {
      if (body.username !== state.user.username || body.password !== state.password) {
        return fail(401, "invalid_credentials", "用户名或密码错误");
      }
      const wantsToken = !options.omitToken && header(req, "x-session-token") === "1";
      return json(200, wantsToken ? { user: state.user, token: state.token } : { user: state.user });
    }
    if (method === "POST" && path === "/api/auth/logout") {
      return json(200, { ok: true });
    }
    if (method === "GET" && path === "/api/auth/session") {
      const denied = requireAuth(req);
      if (denied) return denied;
      return json(200, { user: state.user });
    }
    if (method === "PUT" && path === "/api/me") {
      const denied = requireAuth(req);
      if (denied) return denied;
      if (typeof body.displayName === "string") state.user = { ...state.user, displayName: body.displayName };
      if (typeof body.avatar === "string") state.user = { ...state.user, avatar: body.avatar };
      return json(200, { user: state.user });
    }

    /* ---------- 媒体与封面（<Image>/AudioPlayer 用 ?st= 令牌） ---------- */
    if (method === "GET" && path.startsWith("/api/cover/")) {
      return { status: 200, headers: { "content-type": "image/svg+xml" }, body: "<svg xmlns='http://www.w3.org/2000/svg'/>" };
    }
    const audioMatch = path.match(/^\/api\/tracks\/([^/]+)\/audio$/);
    if (method === "GET" && audioMatch) {
      if (query.get("st") !== state.token) return fail(401, "unauthorized", "请先登录");
      if (options.audioError) return fail(500, "upstream_error", "音频暂时无法播放");
      const track = TRACKS.find((t) => t.id === decode(audioMatch[1]));
      if (!track) return fail(404, "not_found", "没有这首歌");
      return { status: 200, headers: { "content-type": "audio/wav" }, body: wavBody(1) };
    }

    /* ---------- 以下接口需要登录 ---------- */
    const denied = requireAuth(req);
    if (denied) return denied;

    if (method === "GET" && path === "/api/library/stats") {
      return json(200, STATS);
    }
    if (method === "GET" && path === "/api/songs") {
      const offset = Number(query.get("offset") ?? "0") || 0;
      const limit = Number(query.get("limit") ?? "500") || 500;
      const artistId = query.get("artistId");
      let list = TRACKS.slice();
      if (artistId) list = list.filter((t) => t.artistId === artistId);
      const sort = query.get("sort");
      if (sort === "title") list.sort((a, b) => a.title.localeCompare(b.title, "zh-Hans-CN"));
      if (sort === "duration") list.sort((a, b) => a.duration - b.duration);
      return json(200, { songs: list.slice(offset, offset + limit), total: list.length, offset, limit });
    }
    if (method === "GET" && path === "/api/albums") {
      const offset = Number(query.get("offset") ?? "0") || 0;
      const limit = Number(query.get("limit") ?? "500") || 500;
      return json(200, { albums: ALBUMS.slice(offset, offset + limit), offset, limit });
    }
    if (method === "GET" && path === "/api/artists") {
      return json(200, { artists: ARTISTS });
    }
    if (method === "GET" && path === "/api/playlists") {
      return json(200, { playlists: PLAYLISTS });
    }
    const albumMatch = path.match(/^\/api\/albums\/([^/]+)$/);
    if (method === "GET" && albumMatch) {
      const album = ALBUMS.find((a) => a.id === decode(albumMatch[1]));
      if (!album) return fail(404, "not_found", "没有这张专辑");
      return json(200, { album, songs: TRACKS.filter((t) => t.albumId === album.id) });
    }
    const artistMatch = path.match(/^\/api\/artists\/([^/]+)$/);
    if (method === "GET" && artistMatch) {
      const artist = ARTISTS.find((a) => a.id === decode(artistMatch[1]));
      if (!artist) return fail(404, "not_found", "没有这位歌手");
      return json(200, {
        artist,
        albums: ALBUMS.filter((a) => a.artistId === artist.id),
        songs: TRACKS.filter((t) => t.artistId === artist.id),
      });
    }
    const playlistMatch = path.match(/^\/api\/playlists\/([^/]+)$/);
    if (method === "GET" && playlistMatch) {
      const playlist = PLAYLISTS.find((p) => p.id === decode(playlistMatch[1]));
      if (!playlist) return fail(404, "not_found", "没有这个歌单");
      return json(200, { playlist, tracks: TRACKS.slice() });
    }
    const lyricsMatch = path.match(/^\/api\/tracks\/([^/]+)\/lyrics$/);
    if (method === "GET" && lyricsMatch) {
      const id = decode(lyricsMatch[1]);
      if (id === "t1") return json(200, LYRICS_T1);
      return fail(404, "not_found", "暂无歌词");
    }
    const trackMatch = path.match(/^\/api\/tracks\/([^/]+)$/);
    if (method === "GET" && trackMatch) {
      const track = TRACKS.find((t) => t.id === decode(trackMatch[1]));
      if (!track) return fail(404, "not_found", "没有这首歌");
      return json(200, { track });
    }
    if (method === "GET" && path === "/api/search") {
      const q = (query.get("q") ?? "").trim().toLowerCase();
      const type = query.get("type") ?? "all";
      const has = (...fields: (string | undefined)[]): boolean =>
        fields.some((f) => (f ?? "").toLowerCase().includes(q));
      const includeAll = q.length > 0;
      const tracks = includeAll && (type === "all" || type === "song")
        ? TRACKS.filter((t) => has(t.title, t.artist, t.album))
        : [];
      const albums = includeAll && (type === "all" || type === "album")
        ? ALBUMS.filter((a) => has(a.title, a.artist))
        : [];
      const artists = includeAll && (type === "all" || type === "artist")
        ? ARTISTS.filter((a) => has(a.name))
        : [];
      const playlists = includeAll && (type === "all" || type === "playlist")
        ? PLAYLISTS.filter((p) => has(p.title, p.comment, p.owner))
        : [];
      const result: SearchResult = {
        query: q,
        tracks,
        albums,
        artists,
        playlists,
        total: tracks.length + albums.length + artists.length + playlists.length,
      };
      return json(200, result);
    }
    if (method === "GET" && path === "/api/discover") {
      return json(200, DISCOVER);
    }
    if (method === "GET" && path === "/api/moods") {
      return json(200, { moods: MOODS });
    }
    const moodMatch = path.match(/^\/api\/moods\/([^/]+)$/);
    if (method === "GET" && moodMatch) {
      const id = decode(moodMatch[1]);
      const albums = MOOD_ALBUMS[id];
      if (!albums) return fail(404, "not_found", "没有这个心情");
      return json(200, { albums });
    }
    if (method === "GET" && path === "/api/starred") {
      return json(200, {
        tracks: TRACKS.filter((t) => state.starred.song.includes(t.id)),
        albums: ALBUMS.filter((a) => state.starred.album.includes(a.id)),
        artists: ARTISTS.filter((a) => state.starred.artist.includes(a.id)),
        playlists: PLAYLISTS.filter((p) => state.starred.playlist.includes(p.id)),
      });
    }
    if (method === "PUT" && path === "/api/star") {
      const type = body.type as StarType;
      const id = String(body.id ?? "");
      const starred = Boolean(body.starred);
      if (!type || !(type in state.starred) || !id) return fail(400, "invalid_request", "参数不合法");
      const list = state.starred[type];
      state.starred[type] = starred ? (list.includes(id) ? list : [...list, id]) : list.filter((x) => x !== id);
      return json(200, { ok: true, starred });
    }
    if (method === "POST" && path === "/api/scrobble") {
      const items = Array.isArray(body.submissions) ? (body.submissions as { id: string }[]) : [];
      state.scrobbles.push(...items);
      return json(200, { ok: true, count: items.length });
    }

    return fail(404, "not_found", "未找到该接口");
  };

  const route = (req: StubRequest): StubResponse => handle(req);

  return {
    routes: {
      "GET *": route,
      "POST *": route,
      "PUT *": route,
      "DELETE *": route,
    },
    state,
  };
}
