/**
 * The one place the web app talks to the API.
 *
 * What it does for every request:
 *  - adds the access token (Authorization: Bearer ...)
 *  - records a browser span for the call and sends its W3C `traceparent` header, so the
 *    API's trace continues the one started by the click (see telemetry.ts)
 *  - on 401, refreshes the access token once and repeats the request
 *  - on 429 / 503 / network failure, waits and retries, but only when that is safe:
 *    GET requests, or writes that carry an Idempotency-Key (the API will not apply them twice)
 *  - turns error responses into an ApiError with the API's code, message and field details
 */

import { context, propagation, SpanStatusCode, trace } from '@opentelemetry/api'

const tracer = trace.getTracer('inventory-web')
const MAX_ATTEMPTS = 4

export type Role = 'admin' | 'viewer'
export interface User {
  id: number
  email: string
  role: Role
}
interface SessionResponse {
  accessToken: string
  user: User
}

export class ApiError extends Error {
  status: number
  code: string
  details?: { path: string; message: string }[]
  traceId: string

  constructor(status: number, code: string, message: string, traceId: string, details?: ApiError['details']) {
    super(message)
    this.status = status
    this.code = code
    this.traceId = traceId
    this.details = details
  }
}

// ---------------------------------------------------------------------------
// Session: the access token lives only in memory. The refresh token is an httpOnly
// cookie set by the API: this code (and any injected script) can't read it; the browser
// simply sends it to /api/auth/*. That's what keeps you logged in across page reloads.
// ---------------------------------------------------------------------------
let accessToken: string | null = null
let sessionExpiredListener: () => void = () => {}

export const session = {
  start(response: SessionResponse) {
    accessToken = response.accessToken
  },
  clear() {
    accessToken = null
  },
  /** Called when the session can't be renewed (the app then shows the login page). */
  onExpired(listener: () => void) {
    sessionExpiredListener = listener
  },
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

let refreshInFlight: Promise<User | null> | null = null

const postRefresh = () => fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' }).catch(() => null)

/**
 * Use the refresh cookie to get a new access token. If several requests get a 401 at the
 * same time they all wait for this single refresh instead of each starting their own.
 */
export function refreshSession(): Promise<User | null> {
  refreshInFlight ??= (async () => {
    let res = await postRefresh()
    if (res?.status === 401) {
      // Another tab may have just rotated the cookie; try once more with the new one.
      await sleep(300)
      res = await postRefresh()
    }
    if (!res?.ok) {
      session.clear()
      return null
    }
    const body: SessionResponse = await res.json()
    session.start(body)
    return body.user
  })().finally(() => {
    refreshInFlight = null
  })
  return refreshInFlight
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/** Wait longer after each failed attempt (0.5s, 1s, 2s...), or as long as the server asks. */
function backoffMs(attempt: number, retryAfterHeader: string | null) {
  const serverAsks = Number(retryAfterHeader) * 1000
  const exponential = 500 * 2 ** (attempt - 1)
  const jitter = Math.random() * 250
  return Math.max(serverAsks || 0, exponential) + jitter
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  /** Makes a write safe to retry. Generate one per user action (see useIdempotencyKey). */
  idempotencyKey?: string
}

/** Low-level: returns the raw Response (used for file downloads). */
export async function apiFetch(path: string, options: RequestOptions = {}): Promise<Response> {
  const method = options.method ?? 'GET'
  // One span for the whole call, retries included: they all share one trace.
  const span = tracer.startSpan(`${method} ${path.split('?')[0]}`, {
    attributes: { 'http.request.method': method, 'url.path': `/api${path}` },
  })
  try {
    const res = await sendWithRetries(path, options, method, span)
    span.setAttribute('http.response.status_code', res.status)
    return res
  } catch (err) {
    span.setStatus({ code: SpanStatusCode.ERROR, message: (err as Error).message })
    throw err
  } finally {
    span.end()
  }
}

async function sendWithRetries(
  path: string,
  options: RequestOptions,
  method: string,
  span: ReturnType<typeof tracer.startSpan>,
): Promise<Response> {
  const canRetry = method === 'GET' || Boolean(options.idempotencyKey)
  const traceId = span.spanContext().traceId
  const spanContext = trace.setSpan(context.active(), span)
  let refreshedOnce = false

  for (let attempt = 1; ; attempt++) {
    if (attempt > 1) span.addEvent('retry', { attempt })
    const headers: Record<string, string> = {}
    propagation.inject(spanContext, headers) // adds the traceparent header
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey

    let res: Response
    try {
      res = await fetch(`/api${path}`, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      })
    } catch {
      // Network failure: we don't know if the server got the request.
      if (canRetry && attempt < MAX_ATTEMPTS) {
        await sleep(backoffMs(attempt, null))
        continue
      }
      throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection.', traceId)
    }

    // Access token expired: refresh once, then repeat the request.
    if (res.status === 401 && !path.startsWith('/auth/') && !refreshedOnce) {
      refreshedOnce = true
      if (await refreshSession()) continue
      sessionExpiredListener()
    }

    // Busy or rate-limited: back off and try again (same Idempotency-Key, so no double writes).
    if ((res.status === 429 || res.status === 503) && canRetry && attempt < MAX_ATTEMPTS) {
      await sleep(backoffMs(attempt, res.headers.get('Retry-After')))
      continue
    }

    if (!res.ok) {
      const payload = await res.json().catch(() => null)
      const error = payload?.error
      throw new ApiError(
        res.status,
        error?.code ?? 'HTTP_ERROR',
        error?.message ?? `Request failed (${res.status})`,
        traceId,
        error?.details,
      )
    }
    return res
  }
}

/** Send a request and parse the JSON response. */
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await apiFetch(path, options)
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

export async function login(email: string, password: string): Promise<User> {
  const body = await api<SessionResponse>('/auth/login', { method: 'POST', body: { email, password } })
  session.start(body)
  return body.user
}

export async function logout() {
  session.clear()
  await api('/auth/logout', { method: 'POST' }).catch(() => {}) // revokes the cookie's session
}

/** Change your own password. Other devices are logged out; this one gets a fresh session. */
export async function changePassword(currentPassword: string, newPassword: string) {
  const body = await api<SessionResponse>('/auth/change-password', {
    method: 'POST',
    body: { currentPassword, newPassword },
  })
  session.start(body)
}

/** Build "?a=1&b=2" from an object, skipping empty values. */
export function queryString(params: Record<string, string | number | boolean | undefined | null>) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '' && value !== false) search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}
