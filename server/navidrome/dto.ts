export interface TrackDto {
  id: string
  title: string
  artist: string
  artistId?: string
  album: string
  albumId?: string
  coverArt?: string
  duration: number
  track?: number
  discNumber?: number
  year?: number
  genre?: string
  suffix?: string
  bitRate?: number
  size?: number
  contentType?: string
  playCount?: number
  starred: boolean
  created?: string
}

export interface AlbumDto {
  id: string
  title: string
  artist: string
  artistId?: string
  year?: number
  coverArt?: string
  songCount: number
  duration: number
  playCount: number
  starred: boolean
  created?: string
  genre?: string
}

export interface ArtistDto {
  id: string
  name: string
  albumCount: number
  coverArt?: string
  imageUrl?: string
  starred: boolean
}

export interface PlaylistDto {
  id: string
  title: string
  comment?: string
  owner?: string
  public: boolean
  songCount: number
  duration: number
  changed?: string
  coverArt?: string
}

export interface LyricsLineDto {
  start?: number
  end?: number
  text: string
  translation?: string
}

export interface LyricsDto {
  synced: boolean
  lines: LyricsLineDto[]
}

export interface SearchResultDto {
  query: string
  tracks: TrackDto[]
  albums: AlbumDto[]
  artists: ArtistDto[]
  playlists: PlaylistDto[]
  total: number
}

export interface StarredDto {
  tracks: TrackDto[]
  albums: AlbumDto[]
  artists: ArtistDto[]
  playlists: PlaylistDto[]
}

export interface DiscoverDto {
  newest: AlbumDto[]
  frequent: AlbumDto[]
  recent: AlbumDto[]
  starred: AlbumDto[]
  random: AlbumDto[]
  genres: string[]
}

export interface MoodDto {
  id: string
  label: string
}

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function num(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function nonNeg(value: number | undefined): number {
  if (value === undefined) return 0
  return value < 0 ? 0 : value
}

function timestamp(value: unknown): string | undefined {
  if (typeof value === 'string') return value.length > 0 ? value : undefined
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return undefined
}

function mapTrackUnsafe(rawValue: unknown): TrackDto | null {
  const raw = record(rawValue)
  if (!raw) return null
  const id = str(raw.id)
  if (id.length === 0) return null

  const artistId = str(raw.artistId)
  const albumId = str(raw.albumId)
  const coverArt = str(raw.coverArt)
  const genre = str(raw.genre)
  const suffix = str(raw.suffix)
  const contentType = str(raw.contentType)
  const created = timestamp(raw.created)
  const track = num(raw.track)
  const discNumber = num(raw.discNumber)
  const year = num(raw.year)
  const bitRate = num(raw.bitRate)
  const size = num(raw.size)
  const playCount = num(raw.playCount)

  const dto: TrackDto = {
    id,
    title: str(raw.title),
    artist: str(raw.artist),
    album: str(raw.album),
    duration: nonNeg(num(raw.duration)),
    starred: Boolean(raw.starred),
  }
  if (artistId.length > 0) dto.artistId = artistId
  if (albumId.length > 0) dto.albumId = albumId
  if (coverArt.length > 0) dto.coverArt = coverArt
  if (track !== undefined) dto.track = track
  if (discNumber !== undefined) dto.discNumber = discNumber
  if (year !== undefined) dto.year = year
  if (genre.length > 0) dto.genre = genre
  if (suffix.length > 0) dto.suffix = suffix
  if (bitRate !== undefined) dto.bitRate = bitRate
  if (size !== undefined) dto.size = size
  if (contentType.length > 0) dto.contentType = contentType
  if (playCount !== undefined) dto.playCount = playCount
  if (created !== undefined) dto.created = created
  return dto
}

export function mapTrack(raw: unknown): TrackDto | null {
  try {
    return mapTrackUnsafe(raw)
  } catch {
    return null
  }
}

function mapAlbumUnsafe(rawValue: unknown): AlbumDto | null {
  const raw = record(rawValue)
  if (!raw) return null
  const id = str(raw.id)
  if (id.length === 0) return null

  const title = str(raw.name) || str(raw.title)
  const artistId = str(raw.artistId)
  const coverArt = str(raw.coverArt)
  const created = timestamp(raw.created)
  const genre = str(raw.genre)
  const year = num(raw.year)

  const dto: AlbumDto = {
    id,
    title,
    artist: str(raw.artist),
    songCount: nonNeg(num(raw.songCount)),
    duration: nonNeg(num(raw.duration)),
    playCount: nonNeg(num(raw.playCount)),
    starred: Boolean(raw.starred),
  }
  if (artistId.length > 0) dto.artistId = artistId
  if (year !== undefined) dto.year = year
  if (coverArt.length > 0) dto.coverArt = coverArt
  if (created !== undefined) dto.created = created
  if (genre.length > 0) dto.genre = genre
  return dto
}

export function mapAlbum(raw: unknown): AlbumDto | null {
  try {
    return mapAlbumUnsafe(raw)
  } catch {
    return null
  }
}

function mapArtistUnsafe(rawValue: unknown): ArtistDto | null {
  const raw = record(rawValue)
  if (!raw) return null
  const id = str(raw.id)
  if (id.length === 0) return null

  const coverArt = str(raw.coverArt)
  const imageUrl = str(raw.imageUrl) || str(raw.artistImageUrl)

  const dto: ArtistDto = {
    id,
    name: str(raw.name),
    albumCount: nonNeg(num(raw.albumCount)),
    starred: Boolean(raw.starred),
  }
  if (coverArt.length > 0) dto.coverArt = coverArt
  if (imageUrl.length > 0) dto.imageUrl = imageUrl
  return dto
}

export function mapArtist(raw: unknown): ArtistDto | null {
  try {
    return mapArtistUnsafe(raw)
  } catch {
    return null
  }
}

function mapPlaylistUnsafe(rawValue: unknown): PlaylistDto | null {
  const raw = record(rawValue)
  if (!raw) return null
  const id = str(raw.id)
  if (id.length === 0) return null

  const comment = str(raw.comment)
  const owner = str(raw.owner)
  const changed = timestamp(raw.changed)
  const coverArt = str(raw.coverArt)

  const dto: PlaylistDto = {
    id,
    title: str(raw.name) || str(raw.title),
    public: Boolean(raw.public),
    songCount: nonNeg(num(raw.songCount)),
    duration: nonNeg(num(raw.duration)),
  }
  if (comment.length > 0) dto.comment = comment
  if (owner.length > 0) dto.owner = owner
  if (changed !== undefined) dto.changed = changed
  if (coverArt.length > 0) dto.coverArt = coverArt
  return dto
}

export function mapPlaylist(raw: unknown): PlaylistDto | null {
  try {
    return mapPlaylistUnsafe(raw)
  } catch {
    return null
  }
}

export function mapTracks(raw: unknown): TrackDto[] {
  if (!Array.isArray(raw)) return []
  const result: TrackDto[] = []
  for (const entry of raw) {
    const mapped = mapTrack(entry)
    if (mapped) result.push(mapped)
  }
  return result
}

export function mapAlbums(raw: unknown): AlbumDto[] {
  if (!Array.isArray(raw)) return []
  const result: AlbumDto[] = []
  for (const entry of raw) {
    const mapped = mapAlbum(entry)
    if (mapped) result.push(mapped)
  }
  return result
}

export function mapArtists(raw: unknown): ArtistDto[] {
  if (!Array.isArray(raw)) return []
  const result: ArtistDto[] = []
  for (const entry of raw) {
    const mapped = mapArtist(entry)
    if (mapped) result.push(mapped)
  }
  return result
}

export function mapPlaylists(raw: unknown): PlaylistDto[] {
  if (!Array.isArray(raw)) return []
  const result: PlaylistDto[] = []
  for (const entry of raw) {
    const mapped = mapPlaylist(entry)
    if (mapped) result.push(mapped)
  }
  return result
}

export function sortAlbumTracks(tracks: TrackDto[]): TrackDto[] {
  return tracks
    .map((track, index) => ({ track, index }))
    .sort((a, b) => {
      const discDiff = (a.track.discNumber ?? 0) - (b.track.discNumber ?? 0)
      if (discDiff !== 0) return discDiff
      const trackDiff = (a.track.track ?? 0) - (b.track.track ?? 0)
      if (trackDiff !== 0) return trackDiff
      return a.index - b.index
    })
    .map((entry) => entry.track)
}

export function mapAlbumDetail(rawAlbum: unknown): { album: AlbumDto; songs: TrackDto[] } | null {
  try {
    const raw = record(rawAlbum)
    if (!raw) return null
    const album = mapAlbum(raw)
    if (!album) return null
    const songs = sortAlbumTracks(mapTracks(raw.song ?? raw.songs))
    return { album, songs }
  } catch {
    return null
  }
}

export function mapArtistDetail(rawArtist: unknown): { artist: ArtistDto; albums: AlbumDto[] } | null {
  try {
    const raw = record(rawArtist)
    if (!raw) return null
    const artist = mapArtist(raw)
    if (!artist) return null
    const albums = mapAlbums(raw.album)
    return { artist, albums }
  } catch {
    return null
  }
}

export function mapPlaylistDetail(
  rawPlaylist: unknown,
): { playlist: PlaylistDto; tracks: TrackDto[] } | null {
  try {
    const raw = record(rawPlaylist)
    if (!raw) return null
    const playlist = mapPlaylist(raw)
    if (!playlist) return null
    const tracks = mapTracks(raw.entry)
    return { playlist, tracks }
  } catch {
    return null
  }
}

export function parseLyricsBySongId(raw: unknown): LyricsDto | null {
  try {
    const root = record(raw)
    if (!root) return null
    const lyricsList = record(root.lyricsList) ?? root
    const structured = lyricsList.structuredLyrics
    if (!Array.isArray(structured)) return null
    for (const entryValue of structured) {
      const entry = record(entryValue)
      if (!entry) continue
      if (!Array.isArray(entry.line)) continue
      const lines: LyricsLineDto[] = []
      for (const lineValue of entry.line) {
        const line = record(lineValue)
        if (!line) continue
        const value = str(line.value)
        const rawText = value.length > 0 ? value : str(line.text)
        // 双语歌词可能把原文与译文放在同一行的 value 中（用换行分隔），拆成原文 + 译文两行
        const segments = rawText
          .split(/\r?\n/)
          .map((segment) => segment.trim())
          .filter((segment) => segment.length > 0)
        if (segments.length === 0) continue
        const explicitTranslation =
          typeof line.translation === 'string' && line.translation.length > 0
            ? line.translation
            : ''
        const dto: LyricsLineDto = {
          text: explicitTranslation ? segments.join('\n') : segments[0],
        }
        // OpenSubsonic structuredLyrics 时间轴单位为毫秒，前端 DTO 统一为秒
        if (typeof line.start === 'number' && Number.isFinite(line.start)) dto.start = line.start / 1000
        if (typeof line.end === 'number' && Number.isFinite(line.end)) dto.end = line.end / 1000
        if (explicitTranslation) {
          dto.translation = explicitTranslation
        } else if (segments.length > 1) {
          dto.translation = segments.slice(1).join('\n')
        }
        lines.push(dto)
      }
      if (lines.length > 0) return { synced: Boolean(entry.synced), lines }
    }
    return null
  } catch {
    return null
  }
}

export function splitPlainLyrics(raw: unknown): LyricsDto {
  let text = ''
  if (typeof raw === 'string') {
    text = raw
  } else {
    const lyrics = record(raw)
    if (lyrics && typeof lyrics.value === 'string') text = lyrics.value
  }
  const lines: LyricsLineDto[] = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => ({ text: line }))
  return { synced: false, lines }
}
