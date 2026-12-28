import { expect, it, vi } from 'vitest'
import { bindTestNavidrome, login, makeTestApp } from '../test/helpers'

type TestApp = Awaited<ReturnType<typeof makeTestApp>>['app']

const ADMIN_KEY = 'nds_admin'
const MEMBER_KEY = 'nds_xiaoman'

interface UpstreamCall {
  path: string
  u: string | null
  apiKey: string | null
}

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status: 200 })
}

function track(id: string, title: string, artist: string, artistId: string) {
  return {
    id,
    title,
    artist,
    artistId,
    album: `${title} Album`,
    albumId: `${id}-album`,
    duration: 120,
    created: '2026-01-01',
  }
}

function album(id: string, title: string, artist: string) {
  return { id, name: title, artist, songCount: 1, duration: 120 }
}

function makeIsolatedFetch() {
  const calls: UpstreamCall[] = []
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    const u = url.searchParams.get('u')
    const apiKey = url.searchParams.get('apiKey')
    calls.push({ path: url.pathname, u, apiKey })
    const member = u === 'xiaoman'

    if (url.pathname.endsWith('/rest/search3')) {
      const id = member ? 'member-song' : 'admin-song'
      const title = member ? '成员之歌' : '管理员之歌'
      const artist = member ? '小满' : '管理员'
      const artistId = member ? 'ar-member' : 'ar-admin'
      return jsonResponse({
        'subsonic-response': {
          status: 'ok',
          searchResult3: {
            song: [track(id, title, artist, artistId)],
            album: [album(`${id}-album`, `${title} Album`, artist)],
            artist: [{ id: artistId, name: artist, albumCount: 1 }],
          },
        },
      })
    }

    if (url.pathname.endsWith('/rest/getPlaylists')) {
      return jsonResponse({
        'subsonic-response': {
          status: 'ok',
          playlists: {
            playlist: [
              {
                id: member ? 'member-playlist' : 'admin-playlist',
                name: member ? '成员歌单' : '管理员歌单',
                songCount: 1,
                duration: 120,
              },
            ],
          },
        },
      })
    }

    if (url.pathname.endsWith('/rest/getAlbumList2')) {
      return jsonResponse({
        'subsonic-response': {
          status: 'ok',
          albumList2: {
            album: [
              album(
                member ? 'member-song-album' : 'admin-song-album',
                member ? '成员之歌 Album' : '管理员之歌 Album',
                member ? '小满' : '管理员',
              ),
            ],
          },
        },
      })
    }

    throw new Error('unexpected ' + url.pathname)
  })
  return { fetchImpl, calls }
}

async function createMember(app: TestApp, adminCookie: string, username = 'xiaoman') {
  const res = await app.request('/api/admin/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: adminCookie },
    body: JSON.stringify({ username, password: 'member-pass-1' }),
  })
  expect(res.status).toBe(201)
  return (await res.json()) as { user: { id: number; username: string } }
}

async function setupTwoUsers() {
  const { fetchImpl, calls } = makeIsolatedFetch()
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config, 1, 'admin', ADMIN_KEY)
  const admin = await login(app)
  expect(admin.res.status).toBe(200)
  const member = await createMember(app, admin.cookie)
  bindTestNavidrome(db, config, member.user.id, 'xiaoman', MEMBER_KEY)
  const memberLogin = await login(app, 'xiaoman', 'member-pass-1')
  expect(memberLogin.res.status).toBe(200)
  return { app, admin, member, memberLogin, fetchImpl, calls }
}

it('多用户凭据与曲库缓存隔离：各自用自己凭据、看到各自曲库、管理员不能借用他人凭据', async () => {
  const { app, admin, memberLogin, calls } = await setupTwoUsers()
  const adminHeaders = { cookie: admin.cookie }
  const memberHeaders = { cookie: memberLogin.cookie }

  const adminStatsRes = await app.request('/api/library/stats', { headers: adminHeaders })
  expect(adminStatsRes.status).toBe(200)
  const adminStats = (await adminStatsRes.json()) as Record<string, number>
  expect(adminStats).toEqual({ songs: 1, albums: 1, artists: 1, playlists: 1 })

  const adminSongsRes = await app.request('/api/songs', { headers: adminHeaders })
  expect(adminSongsRes.status).toBe(200)
  const adminSongs = (await adminSongsRes.json()) as {
    songs: { id: string }[]
    total: number
  }
  expect(adminSongs.total).toBe(1)
  expect(adminSongs.songs.map((song) => song.id)).toEqual(['admin-song'])

  // 管理员先拉取并缓存曲库后，成员首次访问仍需用成员自己的凭据拉取自己的曲库
  expect(calls).toHaveLength(2)
  expect(calls.every((call) => call.u === 'admin' && call.apiKey === ADMIN_KEY)).toBe(true)

  const memberStatsRes = await app.request('/api/library/stats', { headers: memberHeaders })
  expect(memberStatsRes.status).toBe(200)
  const memberStats = (await memberStatsRes.json()) as Record<string, number>
  expect(memberStats).toEqual({ songs: 1, albums: 1, artists: 1, playlists: 1 })

  const memberSongsRes = await app.request('/api/songs', { headers: memberHeaders })
  expect(memberSongsRes.status).toBe(200)
  const memberSongs = (await memberSongsRes.json()) as {
    songs: { id: string }[]
    total: number
  }
  expect(memberSongs.total).toBe(1)
  expect(memberSongs.songs.map((song) => song.id)).toEqual(['member-song'])

  // 每个用户 stats + songs 各触发一次 search3 与 getPlaylists；第二次走各自缓存
  expect(calls).toHaveLength(4)
  const adminCalls = calls.filter((call) => call.u === 'admin')
  const memberCalls = calls.filter((call) => call.u === 'xiaoman')
  expect(adminCalls).toHaveLength(2)
  expect(memberCalls).toHaveLength(2)
  expect(adminCalls.every((call) => call.apiKey === ADMIN_KEY)).toBe(true)
  expect(memberCalls.every((call) => call.apiKey === MEMBER_KEY)).toBe(true)
  expect(calls.some((call) => call.u === 'xiaoman' && call.apiKey === ADMIN_KEY)).toBe(false)
  expect(calls.some((call) => call.u === 'admin' && call.apiKey === MEMBER_KEY)).toBe(false)
  expect(calls.every((call) => (call.u === 'admin' ? call.apiKey === ADMIN_KEY : call.apiKey === MEMBER_KEY))).toBe(
    true,
  )

  // 响应中只包含各自曲库，不泄露对方曲目；再次请求命中缓存不产生上游调用
  const allAdminJson = JSON.stringify({ adminStats, adminSongs })
  const allMemberJson = JSON.stringify({ memberStats, memberSongs })
  expect(allAdminJson).not.toContain('member-song')
  expect(allAdminJson).not.toContain('成员之歌')
  expect(allMemberJson).not.toContain('admin-song')
  expect(allMemberJson).not.toContain('管理员之歌')
  expect(allAdminJson).not.toContain('nds_')
  expect(allMemberJson).not.toContain('nds_')

  const adminAgain = (await (await app.request('/api/songs', { headers: adminHeaders })).json()) as {
    songs: { id: string }[]
  }
  const memberAgain = (await (await app.request('/api/songs', { headers: memberHeaders })).json()) as {
    songs: { id: string }[]
  }
  expect(adminAgain.songs.map((song) => song.id)).toEqual(['admin-song'])
  expect(memberAgain.songs.map((song) => song.id)).toEqual(['member-song'])
  expect(calls).toHaveLength(4)

  // 管理员在请求里伪造成员的用户名 / 凭据参数，上游仍只收到管理员自己的凭据
  const spoofedRes = await app.request(
    `/api/albums?sort=newest&u=xiaoman&username=xiaoman&apiKey=${MEMBER_KEY}`,
    { headers: adminHeaders },
  )
  expect(spoofedRes.status).toBe(200)
  const spoofed = (await spoofedRes.json()) as { albums: { id: string }[] }
  expect(spoofed.albums.map((item) => item.id)).toEqual(['admin-song-album'])
  const lastCall = calls[calls.length - 1]
  expect(lastCall).toMatchObject({
    path: '/rest/getAlbumList2',
    u: 'admin',
    apiKey: ADMIN_KEY,
  })
  expect(JSON.stringify(spoofed)).not.toContain('member-song')
  expect(JSON.stringify(spoofed)).not.toContain('nds_')
})

it('未绑定 Navidrome 的成员访问音乐接口返回 409 navidrome_not_bound，且不调用上游', async () => {
  const fetchImpl = vi.fn(async () => {
    throw new Error('should not call upstream')
  })
  const { app } = await makeTestApp({}, { fetchImpl })
  const admin = await login(app)
  expect(admin.res.status).toBe(200)
  await createMember(app, admin.cookie)
  const memberLogin = await login(app, 'xiaoman', 'member-pass-1')
  expect(memberLogin.res.status).toBe(200)

  const getPaths = [
    '/api/library/stats',
    '/api/songs',
    '/api/albums',
    '/api/artists',
    '/api/playlists',
    '/api/tracks/t1',
    '/api/albums/a1',
    '/api/artists/ar1',
    '/api/playlists/p1',
    '/api/tracks/t1/lyrics',
    '/api/search?q=%E6%AD%8C',
    '/api/discover',
    '/api/moods',
    '/api/moods/foryou',
    '/api/starred',
    '/api/cover/c1',
    '/api/tracks/t1/audio',
  ]
  for (const path of getPaths) {
    const res = await app.request(path, { headers: { cookie: memberLogin.cookie } })
    expect(res.status, path).toBe(409)
    const body = await res.json()
    expect(body, path).toMatchObject({ error: { code: 'navidrome_not_bound' } })
    expect(JSON.stringify(body), path).not.toContain('nds_')
  }

  const starRes = await app.request('/api/star', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie: memberLogin.cookie },
    body: JSON.stringify({ id: 't1', type: 'song', starred: true }),
  })
  expect(starRes.status).toBe(409)
  expect(await starRes.json()).toMatchObject({ error: { code: 'navidrome_not_bound' } })

  const scrobbleRes = await app.request('/api/scrobble', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: memberLogin.cookie },
    body: JSON.stringify({ submissions: [{ id: 't1' }] }),
  })
  expect(scrobbleRes.status).toBe(409)
  expect(await scrobbleRes.json()).toMatchObject({ error: { code: 'navidrome_not_bound' } })

  // 未绑定的管理员同样返回 409，不能回退到其他用户的凭据或共享 key
  const adminRes = await app.request('/api/library/stats', { headers: { cookie: admin.cookie } })
  expect(adminRes.status).toBe(409)
  expect(await adminRes.json()).toMatchObject({ error: { code: 'navidrome_not_bound' } })
  expect(fetchImpl).not.toHaveBeenCalled()
})

it('Subsonic 错误码与网络异常映射：70→404、43→502 navidrome_auth_failed、50→403、网络→502 navidrome_unreachable', async () => {
  type Mode = 'code70' | 'code43' | 'code50' | 'network'
  let mode: Mode = 'code70'
  const fetchImpl = vi.fn(async () => {
    if (mode === 'network') throw new TypeError('fetch failed')
    const code = mode === 'code70' ? 70 : mode === 'code43' ? 43 : 50
    return jsonResponse({
      'subsonic-response': {
        status: 'failed',
        error: { code, message: `upstream detail ${code} nds_admin` },
      },
    })
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config, 1, 'admin', ADMIN_KEY)
  const admin = await login(app)
  const headers = { cookie: admin.cookie }

  mode = 'code70'
  const r70 = await app.request('/api/tracks/t1', { headers })
  expect(r70.status).toBe(404)
  const b70 = await r70.json()
  expect(b70).toMatchObject({ error: { code: 'not_found' } })
  expect(JSON.stringify(b70)).not.toContain('nds_')

  mode = 'code43'
  const r43 = await app.request('/api/tracks/t1', { headers })
  expect(r43.status).toBe(502)
  const b43 = await r43.json()
  expect(b43).toMatchObject({ error: { code: 'navidrome_auth_failed' } })
  expect(JSON.stringify(b43)).not.toContain('nds_')
  expect(JSON.stringify(b43)).not.toContain('upstream detail')

  mode = 'code50'
  const r50 = await app.request('/api/tracks/t1', { headers })
  expect(r50.status).toBe(403)
  const b50 = await r50.json()
  expect(b50).toMatchObject({ error: { code: 'navidrome_forbidden' } })
  expect(JSON.stringify(b50)).not.toContain('nds_')

  mode = 'network'
  const rNet = await app.request('/api/tracks/t1', { headers })
  expect(rNet.status).toBe(502)
  const bNet = await rNet.json()
  expect(bNet).toMatchObject({ error: { code: 'navidrome_unreachable' } })
  expect(JSON.stringify(bNet)).not.toContain('nds_')

  expect(fetchImpl).toHaveBeenCalledTimes(4)
})

it('挂载音乐路由后登录、/api/auth/session、/api/me 与未知路径仍正常', async () => {
  const { app, admin, memberLogin } = await setupTwoUsers()

  const sessionRes = await app.request('/api/auth/session', {
    headers: { cookie: admin.cookie },
  })
  expect(sessionRes.status).toBe(200)
  const sessionBody = (await sessionRes.json()) as { user: Record<string, unknown> }
  expect(sessionBody.user).toMatchObject({
    username: 'admin',
    role: 'admin',
    hasNavidromeBinding: true,
  })
  expect(JSON.stringify(sessionBody)).not.toContain('nds_')

  const meRes = await app.request('/api/me', { headers: { cookie: admin.cookie } })
  expect(meRes.status).toBe(200)
  const meBody = (await meRes.json()) as { user: Record<string, unknown> }
  expect(meBody.user).toMatchObject({
    username: 'admin',
    navidromeUsername: 'admin',
    hasNavidromeBinding: true,
  })
  expect(JSON.stringify(meBody)).not.toContain('nds_')

  const memberSessionRes = await app.request('/api/auth/session', {
    headers: { cookie: memberLogin.cookie },
  })
  expect(memberSessionRes.status).toBe(200)
  const memberSession = (await memberSessionRes.json()) as { user: Record<string, unknown> }
  expect(memberSession.user).toMatchObject({
    username: 'xiaoman',
    role: 'member',
    hasNavidromeBinding: true,
  })
  expect(JSON.stringify(memberSession)).not.toContain('nds_')

  const memberMeRes = await app.request('/api/me', { headers: { cookie: memberLogin.cookie } })
  expect(memberMeRes.status).toBe(200)
  const memberMe = (await memberMeRes.json()) as { user: Record<string, unknown> }
  expect(memberMe.user).toMatchObject({
    username: 'xiaoman',
    navidromeUsername: 'xiaoman',
    hasNavidromeBinding: true,
  })
  expect(JSON.stringify(memberMe)).not.toContain('nds_')

  // 未登录访问仍然 401，未知 /api 路径仍然 JSON 404
  const anonymousSession = await app.request('/api/auth/session')
  expect(anonymousSession.status).toBe(401)
  expect(await anonymousSession.json()).toMatchObject({ error: { code: 'unauthenticated' } })

  const anonymousMe = await app.request('/api/me')
  expect(anonymousMe.status).toBe(401)

  const unknown = await app.request('/api/nope')
  expect(unknown.status).toBe(404)
  expect(await unknown.json()).toMatchObject({ error: { code: 'not_found' } })

  // 退出登录仍能清除会话
  const logout = await app.request('/api/auth/logout', {
    method: 'POST',
    headers: { cookie: admin.cookie },
  })
  expect(logout.status).toBe(204)
  const afterLogout = await app.request('/api/auth/session', {
    headers: { cookie: admin.cookie },
  })
  expect(afterLogout.status).toBe(401)
})
