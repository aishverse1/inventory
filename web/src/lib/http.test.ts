import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, session } from './http'
import { startTelemetry } from './telemetry'

startTelemetry() // record spans (not sent) so traceparent headers are produced

/** Queue of fake responses; each fetch call takes the next one and records the request. */
let responses: (Response | Error)[] = []
let calls: { url: string; init: RequestInit }[] = []

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

beforeEach(() => {
  vi.useFakeTimers()
  responses = []
  calls = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const next = responses.shift()
    if (!next) throw new Error('no fake response queued')
    if (next instanceof Error) throw next
    return next
  })
  session.start({ accessToken: 'access-1', user: { id: 1, email: 'a@x.io', role: 'admin' } })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** Run a request while letting retry back-off timers fire instantly. */
async function run<T>(promise: Promise<T>) {
  const settled = promise.then(
    (value) => ({ value }),
    (error) => ({ error }),
  )
  await vi.runAllTimersAsync()
  return settled as Promise<{ value?: T; error?: unknown }>
}

const header = (i: number, name: string) => (calls[i].init.headers as Record<string, string>)[name]

describe('api client', () => {
  it('sends the access token and a W3C traceparent header', async () => {
    responses.push(json(200, { ok: true }))
    await run(api('/products'))
    expect(calls[0].url).toBe('/api/products')
    expect(header(0, 'Authorization')).toBe('Bearer access-1')
    expect(header(0, 'traceparent')).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/)
  })

  it('retries a 503 with the SAME idempotency key, so the write happens at most once', async () => {
    responses.push(json(503, { error: { code: 'RETRY_LATER', message: 'busy' } }, { 'Retry-After': '1' }))
    responses.push(new TypeError('network down'))
    responses.push(json(201, { id: 7 }))

    const result = await run(api('/stock/movements', { method: 'POST', body: { quantity: 1 }, idempotencyKey: 'key-123' }))
    expect(result.value).toEqual({ id: 7 })
    expect(calls).toHaveLength(3)
    expect(calls.map((_, i) => header(i, 'Idempotency-Key'))).toEqual(['key-123', 'key-123', 'key-123'])
    // All attempts belong to the same trace
    const traceIds = calls.map((_, i) => header(i, 'traceparent').split('-')[1])
    expect(new Set(traceIds).size).toBe(1)
  })

  it('does NOT retry a write without an idempotency key', async () => {
    responses.push(json(503, { error: { code: 'RETRY_LATER', message: 'busy' } }))
    const result = await run(api('/products', { method: 'POST', body: {} }))
    expect(calls).toHaveLength(1)
    expect(result.error).toMatchObject({ status: 503 })
  })

  it('gives up after a few attempts', async () => {
    for (let i = 0; i < 10; i++) responses.push(json(429, { error: { code: 'TOO_MANY_REQUESTS', message: 'slow down' } }))
    const result = await run(api('/products'))
    expect(calls).toHaveLength(4)
    expect(result.error).toMatchObject({ status: 429 })
  })

  it('on 401 refreshes with the cookie (no token in the body) and repeats the request', async () => {
    responses.push(json(401, { error: { code: 'UNAUTHORIZED', message: 'expired' } }))
    responses.push(json(200, { accessToken: 'access-2', user: { id: 1, email: 'a@x.io', role: 'admin' } }))
    responses.push(json(200, { items: [] }))

    const result = await run(api('/products'))
    expect(result.value).toEqual({ items: [] })
    expect(calls[1].url).toBe('/api/auth/refresh')
    expect(calls[1].init.body).toBeUndefined() // the browser sends the httpOnly cookie itself
    expect(calls[1].init.credentials).toBe('same-origin')
    expect(header(2, 'Authorization')).toBe('Bearer access-2')
  })

  it('retries a failed refresh once (another tab may have just rotated the cookie)', async () => {
    responses.push(json(401, { error: { code: 'UNAUTHORIZED', message: 'expired' } }))
    responses.push(json(401, { error: { code: 'UNAUTHORIZED', message: 'cookie already rotated' } }))
    responses.push(json(200, { accessToken: 'access-3', user: { id: 1, email: 'a@x.io', role: 'admin' } }))
    responses.push(json(200, { items: [] }))

    const result = await run(api('/products'))
    expect(result.value).toEqual({ items: [] })
    expect(header(3, 'Authorization')).toBe('Bearer access-3')
  })

  it('when refresh fails twice, ends the session and reports 401', async () => {
    const expired = vi.fn()
    session.onExpired(expired)
    responses.push(json(401, { error: { code: 'UNAUTHORIZED', message: 'expired' } }))
    responses.push(json(401, { error: { code: 'UNAUTHORIZED', message: 'refresh invalid' } }))
    responses.push(json(401, { error: { code: 'UNAUTHORIZED', message: 'refresh invalid' } }))

    const result = await run(api('/products'))
    expect(result.error).toMatchObject({ status: 401 })
    expect(expired).toHaveBeenCalled()
  })

  it('turns validation errors into ApiError with field details', async () => {
    responses.push(
      json(422, { error: { code: 'VALIDATION_FAILED', message: 'The request is not valid', details: [{ path: 'sku', message: 'Required' }] } }),
    )
    const result = await run(api('/products', { method: 'POST', body: {} }))
    expect(result.error).toBeInstanceOf(ApiError)
    expect(result.error).toMatchObject({ status: 422, code: 'VALIDATION_FAILED', details: [{ path: 'sku', message: 'Required' }] })
  })
})
