import { expect, it, vi } from 'vitest'
import { SubsonicClient, SubsonicError } from './subsonic'

const creds = { username: 'xiaoman', apiKey: 'nds_test_key' }

it('buildUrl 使用 base 子路径并带上认证与固定参数', () => {
  const c = new SubsonicClient({ baseUrl: 'https://music.example.com/sub/' })
  const url = c.buildUrl('getAlbum', { id: 'al-1' }, creds)
  expect(url.pathname).toBe('/sub/rest/getAlbum')
  expect(url.searchParams.get('u')).toBe('xiaoman')
  expect(url.searchParams.get('apiKey')).toBe('nds_test_key')
  expect(url.searchParams.get('v')).toBe('1.16.1')
  expect(url.searchParams.get('c')).toBe('shiyin')
  expect(url.searchParams.get('f')).toBe('json')
  expect(url.searchParams.get('id')).toBe('al-1')
})

it('request 返回 subsonic-response 主体，failed 抛出 code', async () => {
  const fetchImpl = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ 'subsonic-response': { status: 'ok', album: { id: 'al-1' } } }), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ 'subsonic-response': { status: 'failed', error: { code: 70, message: 'not found' } } }), { status: 200 }))
  const c = new SubsonicClient({ baseUrl: 'https://music.example.com', fetchImpl })
  const ok = await c.request('getAlbum', { id: 'al-1' }, creds)
  expect(ok.album).toEqual({ id: 'al-1' })
  await expect(c.request('getAlbum', { id: 'nope' }, creds)).rejects.toMatchObject({ kind: 'failed', code: 70 })
})

it('网络异常抛 unreachable，raw 不解析响应也不主动设超时', async () => {
  const fetchImpl = vi.fn()
    .mockRejectedValueOnce(new TypeError('fetch failed'))
    .mockResolvedValueOnce(new Response('partial', { status: 206 }))
  const c = new SubsonicClient({ baseUrl: 'https://music.example.com', fetchImpl })
  await expect(c.request('ping', {}, creds)).rejects.toMatchObject({ kind: 'unreachable' })
  const res = await c.raw('download', { id: 't1' }, creds, { headers: { Range: 'bytes=0-10' } })
  expect(res.status).toBe(206)
  expect(fetchImpl.mock.calls[1][1]?.headers).toMatchObject({ Range: 'bytes=0-10' })
  expect(fetchImpl.mock.calls[1][1]?.signal).toBeUndefined()
})

it('HTTP 非 2xx 的 request 抛 unreachable', async () => {
  const fetchImpl = vi.fn(async () => new Response('bad gateway', { status: 502 }))
  const c = new SubsonicClient({ baseUrl: 'https://music.example.com', fetchImpl })
  const error = await c.request('ping', {}, creds).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(SubsonicError)
  expect(error).toMatchObject({ kind: 'unreachable' })
})

it('非法 JSON 抛 unreachable', async () => {
  const fetchImpl = vi.fn(async () => new Response('not json', { status: 200 }))
  const c = new SubsonicClient({ baseUrl: 'https://music.example.com', fetchImpl })
  await expect(c.request('ping', {}, creds)).rejects.toMatchObject({ kind: 'unreachable' })
})

it('缺少对象型 subsonic-response 抛 unreachable', async () => {
  const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ something: 'else' }), { status: 200 }))
  const c = new SubsonicClient({ baseUrl: 'https://music.example.com', fetchImpl })
  await expect(c.request('ping', {}, creds)).rejects.toMatchObject({ kind: 'unreachable' })
})

it('params 不能覆盖 u / apiKey / v / c / f', () => {
  const c = new SubsonicClient({ baseUrl: 'https://music.example.com' })
  const url = c.buildUrl(
    'search3',
    { u: 'evil', apiKey: 'evil', v: '9', c: 'evil', f: 'xml', query: 'a' },
    creds,
  )
  expect(url.searchParams.get('u')).toBe('xiaoman')
  expect(url.searchParams.get('apiKey')).toBe('nds_test_key')
  expect(url.searchParams.get('v')).toBe('1.16.1')
  expect(url.searchParams.get('c')).toBe('shiyin')
  expect(url.searchParams.get('f')).toBe('json')
  expect(url.searchParams.get('query')).toBe('a')
})

it('错误信息不包含 apiKey', async () => {
  const fetchImpl = vi.fn()
    .mockRejectedValueOnce(new TypeError('fetch failed'))
    .mockResolvedValueOnce(new Response('bad', { status: 500 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ 'subsonic-response': { status: 'failed', error: { code: 40 } } }), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ 'subsonic-response': { status: 'failed', error: { code: 40 } } }), { status: 200 }))
  const c = new SubsonicClient({ baseUrl: 'https://music.example.com', fetchImpl })
  for (const call of [
    () => c.request('ping', {}, creds),
    () => c.request('ping', {}, creds),
    () => c.request('ping', {}, creds),
  ]) {
    const error = await call().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SubsonicError)
    expect((error as SubsonicError).message).not.toContain(creds.apiKey)
  }
  const failed = await c.request('ping', {}, creds).catch((e: unknown) => e)
  expect(failed).toMatchObject({ kind: 'failed', code: 40, message: 'Navidrome 请求失败' })
})
