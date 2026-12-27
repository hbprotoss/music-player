import { expect, it, vi } from 'vitest'
import { pingNavidrome, NavidromeBindingError } from './client'

function okResponse() {
  return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok' } }), { status: 200 })
}

it('用 u / apiKey / v / c / f 参数请求 rest/ping 并接受 ok', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    expect(url.pathname).toBe('/rest/ping')
    expect(url.searchParams.get('u')).toBe('xiaoman')
    expect(url.searchParams.get('apiKey')).toBe('nds_test')
    expect(url.searchParams.get('v')).toBe('1.16.1')
    expect(url.searchParams.get('c')).toBe('shiyin')
    expect(url.searchParams.get('f')).toBe('json')
    return okResponse()
  })
  await expect(
    pingNavidrome({ baseUrl: 'https://music.example.com', username: 'xiaoman', apiKey: 'nds_test', fetchImpl }),
  ).resolves.toBeUndefined()
  expect(fetchImpl).toHaveBeenCalledTimes(1)
})

it('baseUrl 带路径或尾部斜杠时仍正确拼接 rest/ping', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    expect(url.pathname).toBe('/nav/rest/ping')
    return okResponse()
  })
  await expect(
    pingNavidrome({
      baseUrl: 'https://music.example.com/nav/',
      username: 'xiaoman',
      apiKey: 'nds_test',
      fetchImpl,
    }),
  ).resolves.toBeUndefined()
})

it('Subsonic failed 抛出 invalid 错误并保留 error.code', async () => {
  const fetchImpl = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          'subsonic-response': { status: 'failed', error: { code: 40, message: 'Wrong username or password' } },
        }),
        { status: 200 },
      ),
  )
  const error = await pingNavidrome({
    baseUrl: 'https://music.example.com',
    username: 'xiaoman',
    apiKey: 'nds_test',
    fetchImpl,
  }).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(NavidromeBindingError)
  expect(error).toMatchObject({ kind: 'invalid', code: 40 })
})

it('网络异常抛出 unreachable 错误', async () => {
  const fetchImpl = vi.fn(async () => {
    throw new TypeError('fetch failed')
  })
  const error = await pingNavidrome({
    baseUrl: 'https://music.example.com',
    username: 'xiaoman',
    apiKey: 'nds_test',
    fetchImpl,
  }).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(NavidromeBindingError)
  expect(error).toMatchObject({ kind: 'unreachable' })
})

it('HTTP 非 2xx 抛出 unreachable 错误', async () => {
  const fetchImpl = vi.fn(async () => new Response('bad gateway', { status: 502 }))
  const error = await pingNavidrome({
    baseUrl: 'https://music.example.com',
    username: 'xiaoman',
    apiKey: 'nds_test',
    fetchImpl,
  }).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(NavidromeBindingError)
  expect(error).toMatchObject({ kind: 'unreachable' })
})

it('JSON 解析失败抛出 unreachable 错误', async () => {
  const fetchImpl = vi.fn(async () => new Response('not json', { status: 200 }))
  const error = await pingNavidrome({
    baseUrl: 'https://music.example.com',
    username: 'xiaoman',
    apiKey: 'nds_test',
    fetchImpl,
  }).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(NavidromeBindingError)
  expect(error).toMatchObject({ kind: 'unreachable' })
})

it('超时抛出 unreachable 错误', async () => {
  const fetchImpl = vi.fn(async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new Error('aborted')))
    })
  })
  const error = await pingNavidrome({
    baseUrl: 'https://music.example.com',
    username: 'xiaoman',
    apiKey: 'nds_test',
    fetchImpl,
    timeoutMs: 20,
  }).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(NavidromeBindingError)
  expect(error).toMatchObject({ kind: 'unreachable' })
})

it('响应缺少 subsonic-response 时抛出 unreachable 错误', async () => {
  const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ something: 'else' }), { status: 200 }))
  const error = await pingNavidrome({
    baseUrl: 'https://music.example.com',
    username: 'xiaoman',
    apiKey: 'nds_test',
    fetchImpl,
  }).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(NavidromeBindingError)
  expect(error).toMatchObject({ kind: 'unreachable' })
})
