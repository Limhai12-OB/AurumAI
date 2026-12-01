/** Shared HTTP helper for the AurumAI backend API (`/api/v1`). */

/** Empty in development: the Vite dev server proxies `/api` to the backend. */
const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')
const TIMEOUT_MS = 15_000

export type ApiErrorKind = 'network' | 'timeout' | 'http' | 'invalid'

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly status: number | null
  readonly retryAfterSeconds: number | null

  constructor(kind: ApiErrorKind, message: string, status: number | null = null, retryAfterSeconds: number | null = null) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.retryAfterSeconds = retryAfterSeconds
  }

  /** True when the backend itself could not be reached (as opposed to it returning an error). */
  get isUnreachable(): boolean {
    return this.kind === 'network' || this.kind === 'timeout' || this.status === 502 || this.status === 504
  }
}

/** Calls `/api/v1{path}` and returns the parsed JSON body, or throws an {@link ApiError}. */
export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(`${BASE_URL}/api/v1${path}`, { ...init, signal: controller.signal, headers: { Accept: 'application/json', ...init?.headers } })
  } catch (cause) {
    const aborted = cause instanceof DOMException && cause.name === 'AbortError'
    throw new ApiError(
      aborted ? 'timeout' : 'network',
      aborted ? 'The AurumAI backend did not respond in time.' : 'The AurumAI backend could not be reached.',
    )
  } finally {
    clearTimeout(timer)
  }

  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    // Non-JSON bodies (e.g. a proxy error page) are handled below.
  }
  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
        ? body.message
        : `The AurumAI backend returned HTTP ${response.status}.`
    const retryAfter = Number(response.headers.get('Retry-After'))
    throw new ApiError('http', message, response.status, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null)
  }
  if (body === null || typeof body !== 'object') {
    throw new ApiError('invalid', 'The AurumAI backend returned an unreadable response.', response.status)
  }
  return body as T
}
