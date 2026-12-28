import { expect, it, vi } from 'vitest'
import { bindTestNavidrome, login, makeTestApp } from '../test/helpers'

it('audio 转发 Range 并原样返回 206 与 Content-Range', async () => {
  const fetchImpl = vi.fn(
    async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = new URL(String(input))
      expect(url.pathname).toBe('/rest/download')
      expect(url.searchParams.get('id')).toBe('t1')
      expect(new Headers(init?.headers).get('range')).toBe('bytes=100-199')
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 206,
        headers: {
          'content-type': 'audio/flac',
          'content-range': 'bytes 100-199/1000',
          'accept-ranges': 'bytes',
          'content-length': '3',
          etag: '"e1"',
          'last-modified': 'Wed, 01 Jan 2026 00:00:00 GMT',
        },
      })
    },
  )
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const res = await app.request('/api/tracks/t1/audio', {
    headers: { cookie, range: 'bytes=100-199', 'if-range': '"e1"' },
  })
  expect(res.status).toBe(206)
  expect(res.headers.get('content-type')).toBe('audio/flac')
  expect(res.headers.get('content-range')).toBe('bytes 100-199/1000')
  expect(res.headers.get('accept-ranges')).toBe('bytes')
  expect(res.headers.get('content-length')).toBe('3')
  expect(res.headers.get('etag')).toBe('"e1"')
  expect(res.headers.get('last-modified')).toBe('Wed, 01 Jan 2026 00:00:00 GMT')
  expect(res.headers.get('cache-control')).toBe('private, max-age=0')
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  expect(new Headers(fetchImpl.mock.calls[0]?.[1]?.headers).get('if-range')).toBe('"e1"')
})

it('audio 无 Range 返回 200 并透传基础头', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    expect(url.pathname).toBe('/rest/download')
    expect(url.searchParams.get('id')).toBe('t2')
    return new Response(new Uint8Array([4, 5]), {
      status: 200,
      headers: { 'content-type': 'audio/mpeg', 'content-length': '2' },
    })
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const res = await app.request('/api/tracks/t2/audio', { headers: { cookie } })
  expect(res.status).toBe(200)
  expect(res.headers.get('content-type')).toBe('audio/mpeg')
  expect(res.headers.get('content-length')).toBe('2')
  expect(res.headers.get('cache-control')).toBe('private, max-age=0')
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([4, 5]))
})

it('audio 上游 416 原样透传', async () => {
  const fetchImpl = vi.fn(async () => {
    return new Response(null, {
      status: 416,
      headers: { 'content-range': 'bytes */1000', 'accept-ranges': 'bytes' },
    })
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const res = await app.request('/api/tracks/t1/audio', {
    headers: { cookie, range: 'bytes=2000-' },
  })
  expect(res.status).toBe(416)
  expect(res.headers.get('content-range')).toBe('bytes */1000')
  expect(res.headers.get('accept-ranges')).toBe('bytes')
})

it('audio 上游错误映射 404/429/502 并透传 Retry-After', async () => {
  let mode: '404' | '429' | '500' = '404'
  const fetchImpl = vi.fn(async () => {
    if (mode === '404') return new Response('missing', { status: 404 })
    if (mode === '429')
      return new Response('slow down', { status: 429, headers: { 'retry-after': '7' } })
    return new Response('boom', { status: 500 })
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)

  const r404 = await app.request('/api/tracks/t1/audio', { headers: { cookie } })
  expect(r404.status).toBe(404)
  expect(await r404.json()).toMatchObject({ error: { code: 'not_found' } })
  expect(r404.headers.get('cache-control')).toBeNull()

  mode = '429'
  const r429 = await app.request('/api/tracks/t1/audio', { headers: { cookie } })
  expect(r429.status).toBe(429)
  expect(await r429.json()).toMatchObject({ error: { code: 'rate_limited' } })
  expect(r429.headers.get('retry-after')).toBe('7')

  mode = '500'
  const r502 = await app.request('/api/tracks/t1/audio', { headers: { cookie } })
  expect(r502.status).toBe(502)
  expect(await r502.json()).toMatchObject({ error: { code: 'navidrome_error' } })
})

it('cover 传 size 并设置私有缓存', async () => {
  const fetchImpl = vi.fn(
    async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = new URL(String(input))
      expect(url.pathname).toBe('/rest/getCoverArt')
      expect(url.searchParams.get('id')).toBe('c1')
      expect(url.searchParams.get('size')).toBe('512')
      expect(url.searchParams.get('apiKey')).toBe('nds_test_key')
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      return new Response(new Uint8Array([9, 8, 7]), {
        status: 200,
        headers: { 'content-type': 'image/jpeg', 'content-length': '3' },
      })
    },
  )
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const res = await app.request('/api/cover/c1', { headers: { cookie } })
  expect(res.status).toBe(200)
  expect(res.headers.get('content-type')).toBe('image/jpeg')
  expect(res.headers.get('content-length')).toBe('3')
  expect(res.headers.get('cache-control')).toBe('private, max-age=86400')
  const text = new TextDecoder().decode(await res.arrayBuffer())
  expect(Array.from(new TextEncoder().encode(text))).toEqual([9, 8, 7])
  expect(JSON.stringify(Array.from(res.headers.entries()))).not.toContain('nds_test_key')
})

it('cover 自定义合法 size 透传', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    expect(url.searchParams.get('size')).toBe('2048')
    return new Response(new Uint8Array([1]), {
      status: 200,
      headers: { 'content-type': 'image/png' },
    })
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const res = await app.request('/api/cover/c1?size=2048', { headers: { cookie } })
  expect(res.status).toBe(200)
})

it('cover 非法 size 返回 400 invalid_request 且不请求上游', async () => {
  const fetchImpl = vi.fn(async () => new Response('unexpected', { status: 500 }))
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  for (const size of ['0', '31', '2049', 'abc', '32.5', '-1', '']) {
    const res = await app.request(`/api/cover/c1?size=${size}`, { headers: { cookie } })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_request' } })
  }
  expect(fetchImpl).not.toHaveBeenCalled()
})

it('cover 上游 429 透传 Retry-After，404/500 映射且不缓存错误', async () => {
  let mode: '429' | '404' | '500' | '429-no-header' = '429'
  const fetchImpl = vi.fn(async () => {
    if (mode === '429')
      return new Response('slow', { status: 429, headers: { 'retry-after': '9' } })
    if (mode === '429-no-header') return new Response('slow', { status: 429 })
    if (mode === '404') return new Response('none', { status: 404 })
    return new Response('err', { status: 500 })
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)

  const r429 = await app.request('/api/cover/c1', { headers: { cookie } })
  expect(r429.status).toBe(429)
  expect(await r429.json()).toMatchObject({ error: { code: 'rate_limited' } })
  expect(r429.headers.get('retry-after')).toBe('9')
  expect(r429.headers.get('cache-control')).toBeNull()

  mode = '429-no-header'
  const r429b = await app.request('/api/cover/c1', { headers: { cookie } })
  expect(r429b.status).toBe(429)
  expect(r429b.headers.get('retry-after')).toBe('5')

  mode = '404'
  const r404 = await app.request('/api/cover/c1', { headers: { cookie } })
  expect(r404.status).toBe(404)
  expect(await r404.json()).toMatchObject({ error: { code: 'not_found' } })
  expect(r404.headers.get('cache-control')).toBeNull()

  mode = '500'
  const r502 = await app.request('/api/cover/c1', { headers: { cookie } })
  expect(r502.status).toBe(502)
  expect(await r502.json()).toMatchObject({ error: { code: 'navidrome_error' } })
  expect(r502.headers.get('cache-control')).toBeNull()
})

it('媒体接口要求登录与 Navidrome 绑定', async () => {
  const { app, config, db } = await makeTestApp()
  for (const path of ['/api/tracks/t1/audio', '/api/cover/c1']) {
    const unauth = await app.request(path)
    expect(unauth.status).toBe(401)
  }
  const { cookie } = await login(app)
  for (const path of ['/api/tracks/t1/audio', '/api/cover/c1']) {
    const unbound = await app.request(path, { headers: { cookie } })
    expect(unbound.status).toBe(409)
    expect(await unbound.json()).toMatchObject({ error: { code: 'navidrome_not_bound' } })
  }
  bindTestNavidrome(db, config)
})

function failedJsonResponse(code: number, message = 'failed') {
  return new Response(
    JSON.stringify({
      'subsonic-response': { status: 'failed', version: '1.16.1', error: { code, message } },
    }),
    { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } },
  )
}

it('audio 上游 200 JSON 失败信封映射错误且不缓存', async () => {
  let code = 40
  const fetchImpl = vi.fn(async () => failedJsonResponse(code))
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)

  const r40 = await app.request('/api/tracks/t1/audio', { headers: { cookie } })
  expect(r40.status).toBe(502)
  expect(r40.headers.get('content-type')).toContain('application/json')
  expect(r40.headers.get('cache-control')).not.toBe('private, max-age=0')
  expect(await r40.json()).toMatchObject({ error: { code: 'navidrome_auth_failed' } })

  code = 70
  const r70 = await app.request('/api/tracks/t1/audio', { headers: { cookie } })
  expect(r70.status).toBe(404)
  expect(r70.headers.get('cache-control')).not.toBe('private, max-age=0')
  expect(await r70.json()).toMatchObject({ error: { code: 'not_found' } })
})

it('audio 上游 200 JSON 非 Subsonic 或非法 JSON 返回 502 navidrome_unreachable', async () => {
  let payload = JSON.stringify({ unexpected: true })
  const fetchImpl = vi.fn(
    async () =>
      new Response(payload, { status: 200, headers: { 'content-type': 'application/json' } }),
  )
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)

  const badShape = await app.request('/api/tracks/t1/audio', { headers: { cookie } })
  expect(badShape.status).toBe(502)
  expect(await badShape.json()).toMatchObject({ error: { code: 'navidrome_unreachable' } })

  payload = '{not-json'
  const badJson = await app.request('/api/tracks/t1/audio', { headers: { cookie } })
  expect(badJson.status).toBe(502)
  expect(await badJson.json()).toMatchObject({ error: { code: 'navidrome_unreachable' } })
})

it('audio 上游 401 映射 502 navidrome_auth_failed', async () => {
  const fetchImpl = vi.fn(async () => new Response('denied', { status: 401 }))
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const res = await app.request('/api/tracks/t1/audio', { headers: { cookie } })
  expect(res.status).toBe(502)
  expect(await res.json()).toMatchObject({ error: { code: 'navidrome_auth_failed' } })
})

it('cover 上游 200 JSON 失败信封映射错误且不缓存', async () => {
  let code = 40
  const fetchImpl = vi.fn(async () => failedJsonResponse(code))
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)

  const r40 = await app.request('/api/cover/c1', { headers: { cookie } })
  expect(r40.status).toBe(502)
  expect(r40.headers.get('cache-control')).not.toBe('private, max-age=86400')
  expect(await r40.json()).toMatchObject({ error: { code: 'navidrome_auth_failed' } })

  code = 70
  const r70 = await app.request('/api/cover/c1', { headers: { cookie } })
  expect(r70.status).toBe(404)
  expect(r70.headers.get('cache-control')).not.toBe('private, max-age=86400')
  expect(await r70.json()).toMatchObject({ error: { code: 'not_found' } })
})

it('cover 上游 401 映射 502 navidrome_auth_failed', async () => {
  const fetchImpl = vi.fn(async () => new Response('denied', { status: 401 }))
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const res = await app.request('/api/cover/c1', { headers: { cookie } })
  expect(res.status).toBe(502)
  expect(res.headers.get('cache-control')).toBeNull()
  expect(await res.json()).toMatchObject({ error: { code: 'navidrome_auth_failed' } })
})

it('上游错误路径会取消未消费的响应体，416 透传不取消', async () => {
  let cancelled = false
  const fetchImpl = vi.fn(async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1]))
      },
      cancel() {
        cancelled = true
      },
    })
    return new Response(stream, { status: 500 })
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const res = await app.request('/api/cover/c1', { headers: { cookie } })
  expect(res.status).toBe(502)
  expect(cancelled).toBe(true)
})
