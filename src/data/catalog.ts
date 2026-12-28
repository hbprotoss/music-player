/* ==========================================================================
   拾音 SHIYIN · 示例曲库（占位数据）
   封面插画来自设计稿的 8 张矢量专辑图（index.html 中的 #art-* symbol）
   ========================================================================== */

export type ArtId = 'night' | 'dusk' | 'tide' | 'lime' | 'rose' | 'mist' | 'amber' | 'neon'

export interface Album {
  id: string
  title: string
  artist: string
  year: number
  art: ArtId
  trackIds: string[]
}

export interface Track {
  id: string
  title: string
  artist: string
  album: string
  albumId: string
  art: ArtId
  /** 时长（秒） */
  duration: number
  /** 用于搜索与心情筛选的标签 */
  tags: string[]
  lyrics?: string[]
}

export interface Playlist {
  id: string
  title: string
  eyebrow: string
  curator: string
  art: ArtId
  saves: string
  trackIds: string[]
}

export type MoodId = 'foryou' | 'commute' | 'focus' | 'latenight' | 'rainy'

export interface HotItem {
  rank: number
  text: string
  q: string
  tag?: '沸' | '新' | '热'
  tone?: 'hot' | 'new' | 'warm'
  count: string
}

/* --------------------------------------------------------------------------
   专辑
   -------------------------------------------------------------------------- */
export const albums: Album[] = [
  { id: 'moon', title: '月相', artist: '陈屿', year: 2025, art: 'night', trackIds: ['night-sea', 'moon-phase', 'insomnia', 'goodnight-tide'] },
  { id: 'tide', title: '潮汐来信', artist: '南岸乐队', year: 2025, art: 'tide', trackIds: ['tide-letter', 'south-shore', 'tide-night'] },
  { id: 'dusk', title: '落日大道', artist: '低空飞行', year: 2024, art: 'dusk', trackIds: ['dusk-avenue', 'ring-road', 'golden-hour'] },
  { id: 'mist', title: '雾中风景', artist: '岛屿来信', year: 2024, art: 'mist', trackIds: ['mist-view', 'island-letter', 'fog-radio'] },
  { id: 'rose', title: '玫瑰色噪音', artist: '苏晚', year: 2025, art: 'rose', trackIds: ['rain-before', 'pink-noise', 'red-eye'] },
  { id: 'amber', title: '琥珀', artist: '白昼电台', year: 2023, art: 'amber', trackIds: ['last-metro', 'amber', 'daylight'] },
  { id: 'lime', title: '青柠', artist: '八月十七', year: 2025, art: 'lime', trackIds: ['lime-soda', 'morning-first', 'crushed-ice'] },
  { id: 'neon', title: '霓虹动物园', artist: '低空飞行', year: 2025, art: 'neon', trackIds: ['neon-after', 'neon-zoo', 'arcade'] },
]

/* --------------------------------------------------------------------------
   歌曲（列表顺序 = 音乐库「按最近添加」）
   -------------------------------------------------------------------------- */
export const tracks: Track[] = [
  {
    id: 'night-sea', title: '凌晨两点的海', artist: '陈屿', album: '月相', albumId: 'moon', art: 'night', duration: 238,
    tags: ['深夜', '雨天'],
    lyrics: [
      '末班车驶过空旷的街',
      '路灯把影子拉得很远',
      '我把耳机调到最大声',
      '听见一座城市慢慢失眠',
      '潮水替你说了晚安',
      '月光落在没有人的岸',
      '那些没说出口的想念',
      '都被浪花轻轻唱了一遍',
      '凌晨两点的海，风很慢',
      '晚安，明天见',
    ],
  },
  { id: 'tide-letter', title: '潮汐来信', artist: '南岸乐队', album: '潮汐来信', albumId: 'tide', art: 'tide', duration: 252, tags: ['通勤', '雨天', '独立'],
    lyrics: [
      '海风把信纸吹到我窗前',
      '潮水写下一行又一行',
      '你说南岸的夏天来得很慢',
      '我把等待叠成纸船',
      '每一次退潮都是一封回信',
      '每一次涨潮都是我在听',
      '浪把名字念了很多遍',
      '终于读懂了你的思念',
      '潮汐来信，落款是今天',
      '请查收这片海',
    ],
  },
  { id: 'dusk-avenue', title: '落日大道', artist: '低空飞行', album: '落日大道', albumId: 'dusk', art: 'dusk', duration: 206, tags: ['通勤', '现场', '独立'],
    lyrics: [
      '放学后的风穿过天桥',
      '便利店门口亮起第一盏灯',
      '我们骑着单车一直向前',
      '把影子留在落日大道',
      '晚霞把整条街都点燃',
      '你说别回头，趁现在',
      '等红灯变绿的那一刻',
      '我们一起冲进夏天',
    ],
  },
  { id: 'rain-before', title: '雨停之前', artist: '苏晚', album: '玫瑰色噪音', albumId: 'rose', art: 'rose', duration: 245, tags: ['雨天', '深夜'],
    lyrics: [
      '云压得很低，天还没亮透',
      '窗户上的雨滴排着队往下走',
      '咖啡凉了，歌单循环了很久',
      '你回的消息还没到',
      '雨停之前，我决定不再等',
      '把伞收好，把门推开',
      '淋湿的街道有一种温柔',
      '像你从没来过，又像你一直在',
    ],
  },
  { id: 'mist-view', title: '雾中风景', artist: '岛屿来信', album: '雾中风景', albumId: 'mist', art: 'mist', duration: 228, tags: ['专注', '雨天'] },
  { id: 'last-metro', title: '末班地铁', artist: '白昼电台', album: '琥珀', albumId: 'amber', art: 'amber', duration: 213, tags: ['深夜', '通勤'] },
  { id: 'lime-soda', title: '青柠苏打', artist: '八月十七', album: '青柠', albumId: 'lime', art: 'lime', duration: 174, tags: ['通勤', '专注'] },
  { id: 'neon-after', title: '霓虹之后', artist: '低空飞行', album: '霓虹动物园', albumId: 'neon', art: 'neon', duration: 261, tags: ['深夜', '现场', '独立'] },
  { id: 'moon-phase', title: '月相', artist: '陈屿', album: '月相', albumId: 'moon', art: 'night', duration: 276, tags: ['深夜', '专注'] },
  { id: 'insomnia', title: '失眠指南', artist: '陈屿', album: '月相', albumId: 'moon', art: 'night', duration: 201, tags: ['深夜'] },
  { id: 'goodnight-tide', title: '潮水替你说了晚安', artist: '陈屿', album: '月相', albumId: 'moon', art: 'night', duration: 192, tags: ['深夜', '雨天'] },
  { id: 'south-shore', title: '南岸', artist: '南岸乐队', album: '潮汐来信', albumId: 'tide', art: 'tide', duration: 233, tags: ['通勤', '独立'] },
  { id: 'tide-night', title: '潮汐夜航', artist: '南岸乐队', album: '潮汐来信', albumId: 'tide', art: 'tide', duration: 204, tags: ['深夜', '雨天', '独立'] },
  { id: 'ring-road', title: '环城高速', artist: '低空飞行', album: '落日大道', albumId: 'dusk', art: 'dusk', duration: 231, tags: ['通勤', '现场', '独立'] },
  { id: 'golden-hour', title: '黄金时刻', artist: '低空飞行', album: '落日大道', albumId: 'dusk', art: 'dusk', duration: 198, tags: ['通勤', '专注'] },
  { id: 'island-letter', title: '岛屿来信', artist: '岛屿来信', album: '雾中风景', albumId: 'mist', art: 'mist', duration: 200, tags: ['专注', '雨天'] },
  { id: 'fog-radio', title: '雾中电台', artist: '岛屿来信', album: '雾中风景', albumId: 'mist', art: 'mist', duration: 219, tags: ['深夜', '专注'] },
  { id: 'pink-noise', title: '粉色噪音', artist: '苏晚', album: '玫瑰色噪音', albumId: 'rose', art: 'rose', duration: 218, tags: ['雨天', '通勤'] },
  { id: 'red-eye', title: '红眼航班', artist: '苏晚', album: '玫瑰色噪音', albumId: 'rose', art: 'rose', duration: 227, tags: ['深夜'] },
  { id: 'amber', title: '琥珀', artist: '白昼电台', album: '琥珀', albumId: 'amber', art: 'amber', duration: 242, tags: ['专注', '深夜'] },
  { id: 'daylight', title: '白昼', artist: '白昼电台', album: '琥珀', albumId: 'amber', art: 'amber', duration: 209, tags: ['专注', '通勤'] },
  { id: 'morning-first', title: '早班车', artist: '八月十七', album: '青柠', albumId: 'lime', art: 'lime', duration: 188, tags: ['通勤'] },
  { id: 'crushed-ice', title: '碎冰', artist: '八月十七', album: '青柠', albumId: 'lime', art: 'lime', duration: 190, tags: ['通勤', '专注'] },
  { id: 'neon-zoo', title: '霓虹动物园', artist: '低空飞行', album: '霓虹动物园', albumId: 'neon', art: 'neon', duration: 195, tags: ['现场', '独立', '巡演'] },
  { id: 'arcade', title: '街机厅', artist: '低空飞行', album: '霓虹动物园', albumId: 'neon', art: 'neon', duration: 216, tags: ['深夜', '现场'] },
]

/* --------------------------------------------------------------------------
   歌单
   -------------------------------------------------------------------------- */
export const playlists: Playlist[] = [
  {
    id: 'deepnight', title: '深夜电台 Vol.12', eyebrow: 'PLAYLIST · 深夜电台', curator: '拾音电台', art: 'night', saves: '8.6 万人收藏',
    trackIds: ['night-sea', 'dusk-avenue', 'neon-after', 'rain-before', 'lime-soda', 'mist-view', 'last-metro', 'tide-letter'],
  },
  {
    id: 'commute', title: '通勤耳机指南', eyebrow: 'PLAYLIST · 通勤', curator: '拾音编辑部', art: 'tide', saves: '5.1 万人收藏',
    trackIds: ['tide-letter', 'morning-first', 'south-shore', 'dusk-avenue', 'pink-noise', 'ring-road', 'lime-soda', 'crushed-ice', 'daylight', 'golden-hour'],
  },
  {
    id: 'friday', title: '周五下班\n别回家', eyebrow: 'PLAYLIST · 编辑精选', curator: '拾音编辑部', art: 'dusk', saves: '3.2 万人收藏',
    trackIds: ['night-sea', 'dusk-avenue', 'neon-after', 'lime-soda', 'last-metro', 'rain-before', 'mist-view', 'tide-letter'],
  },
  {
    id: 'rainy', title: '雨天白噪音', eyebrow: 'PLAYLIST · 雨天', curator: '拾音编辑部', art: 'rose', saves: '2.7 万人收藏',
    trackIds: ['rain-before', 'tide-letter', 'mist-view', 'goodnight-tide', 'pink-noise', 'island-letter', 'tide-night'],
  },
  {
    id: 'focus', title: '专注工作流', eyebrow: 'PLAYLIST · 专注', curator: '拾音编辑部', art: 'amber', saves: '4.4 万人收藏',
    trackIds: ['mist-view', 'amber', 'golden-hour', 'moon-phase', 'island-letter', 'lime-soda', 'crushed-ice', 'daylight'],
  },
  {
    id: 'lofi', title: 'Lo-fi 自习室', eyebrow: 'PLAYLIST · Lo-fi', curator: '拾音编辑部', art: 'neon', saves: '6.9 万人收藏',
    trackIds: ['fog-radio', 'neon-zoo', 'arcade', 'insomnia', 'crushed-ice', 'red-eye'],
  },
  {
    id: 'weekend', title: '周末慢摇', eyebrow: 'PLAYLIST · 周末', curator: '拾音编辑部', art: 'lime', saves: '1.9 万人收藏',
    trackIds: ['lime-soda', 'morning-first', 'crushed-ice', 'pink-noise', 'south-shore', 'ring-road'],
  },
  {
    id: 'sunrise', title: '晨间唤醒', eyebrow: 'PLAYLIST · 清晨', curator: '拾音编辑部', art: 'mist', saves: '1.3 万人收藏',
    trackIds: ['morning-first', 'daylight', 'lime-soda', 'golden-hour', 'south-shore', 'island-letter'],
  },
]

/* --------------------------------------------------------------------------
   首页：心情筛选 + 继续聆听
   -------------------------------------------------------------------------- */
export const moods: { id: MoodId; label: string }[] = [
  { id: 'foryou', label: '为你推荐' },
  { id: 'commute', label: '通勤' },
  { id: 'focus', label: '专注' },
  { id: 'latenight', label: '深夜' },
  { id: 'rainy', label: '雨天' },
]

export const moodAlbums: Record<MoodId, string[]> = {
  foryou: ['tide', 'dusk', 'moon', 'mist'],
  commute: ['dusk', 'neon', 'lime', 'tide'],
  focus: ['mist', 'amber', 'moon', 'lime'],
  latenight: ['moon', 'neon', 'amber', 'rose'],
  rainy: ['rose', 'mist', 'tide', 'moon'],
}

export interface ContinueItem {
  playlistId: string
  trackId: string
  /** 已听进度（%） */
  percent: number
  /** 副标题文案：remaining 显示「剩余 mm:ss」，count 显示「共 N 首」 */
  meta: 'remaining' | 'count'
}

export const continueItems: ContinueItem[] = [
  { playlistId: 'deepnight', trackId: 'night-sea', percent: 64, meta: 'remaining' },
  { playlistId: 'commute', trackId: 'tide-letter', percent: 32, meta: 'count' },
]

/* --------------------------------------------------------------------------
   搜索
   -------------------------------------------------------------------------- */
export const defaultRecentSearches = ['深夜电台', '陈屿', '潮汐来信', '雨天', '落日大道', 'Lo-fi']

export const hotSearches: HotItem[] = [
  { rank: 1, text: '落日大道 巡演加场', q: '落日大道', tag: '沸', tone: 'hot', count: '128.4 万' },
  { rank: 2, text: '陈屿 新专辑《月相》', q: '陈屿', tag: '新', tone: 'new', count: '96.2 万' },
  { rank: 3, text: '南岸乐队 潮汐来信', q: '潮汐来信', tag: '热', tone: 'warm', count: '74.8 万' },
  { rank: 4, text: '深夜电台 Vol.12', q: '深夜电台', tag: '热', tone: 'warm', count: '61.3 万' },
  { rank: 5, text: '雨天适合听的十首歌', q: '雨天', count: '52.7 万' },
  { rank: 6, text: '独立音乐年度现场', q: '独立', count: '41.9 万' },
]

/* --------------------------------------------------------------------------
   查询函数
   -------------------------------------------------------------------------- */
const trackMap = new Map(tracks.map((t) => [t.id, t]))
const albumMap = new Map(albums.map((a) => [a.id, a]))
const playlistMap = new Map(playlists.map((p) => [p.id, p]))

export function trackById(id: string): Track | undefined { return trackMap.get(id) }
export function albumById(id: string): Album | undefined { return albumMap.get(id) }
export function playlistById(id: string): Playlist | undefined { return playlistMap.get(id) }

export function isTrack(t: Track | undefined): t is Track { return Boolean(t) }

export function tracksOf(ids: string[]): Track[] {
  return ids.map(trackById).filter(isTrack)
}

export interface Artist {
  name: string
  art: ArtId
  /** 优先跳转的专辑 */
  albumId: string
  trackCount: number
  albumCount: number
}

export function getArtists(): Artist[] {
  const map = new Map<string, Artist>()
  for (const a of albums) {
    const cur = map.get(a.artist)
    if (cur) {
      cur.albumCount += 1
      cur.trackCount += a.trackIds.length
    } else {
      map.set(a.artist, { name: a.artist, art: a.art, albumId: a.id, trackCount: a.trackIds.length, albumCount: 1 })
    }
  }
  return [...map.values()].sort((x, y) => y.trackCount - x.trackCount)
}

export function lyricsFor(track: { title: string; lyrics?: string[] }): string[] {
  return track.lyrics ?? [`《${track.title}》`, '歌词暂未收录', '先听旋律吧']
}

export interface SearchResults {
  q: string
  tracks: Track[]
  albums: Album[]
  playlists: Playlist[]
  total: number
}

export function searchCatalog(raw: string): SearchResults {
  const q = raw.trim().toLowerCase()
  if (!q) return { q: '', tracks: [], albums: [], playlists: [], total: 0 }
  const hit = (s: string) => s.toLowerCase().includes(q)
  const hitTracks = tracks.filter((t) => hit(t.title) || hit(t.artist) || hit(t.album) || t.tags.some(hit))
  const hitAlbums = albums.filter((a) => hit(a.title) || hit(a.artist))
  const hitPlaylists = playlists.filter((p) => hit(p.title.replace(/\n/g, ' ')) || hit(p.curator) || hit(p.eyebrow))
  return { q: raw.trim(), tracks: hitTracks, albums: hitAlbums, playlists: hitPlaylists, total: hitTracks.length + hitAlbums.length + hitPlaylists.length }
}
