/**
 * Client for the AurumAI backend. The frontend only ever talks to this API —
 * never to the market data provider — so provider credentials stay server-side.
 */
import type {
  ApiCandlesResponse, ApiIndicatorsResponse, ApiOverview, ApiRefreshResponse, ApiStatusResponse, Timeframe,
} from '@/types'

/** Empty in development: the Vite dev server proxies `/api` to the backend. */
const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')
const API_ROOT = `${BASE_URL}/api/v1/market`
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

/** The backend uses lowercase timeframe ids ("1d"); the UI labels the daily timeframe "1D". */
export function toApiTimeframe(timeframe: Timeframe): string {
  return timeframe.toLowerCase()
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(`${API_ROOT}${path}`, { ...init, signal: controller.signal, headers: { Accept: 'application/json', ...init?.headers } })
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

export const marketApi = {
  getOverview: () => request<ApiOverview>('/overview?symbol=XAUUSD'),
  getCandles: (timeframe: Timeframe, limit: number) =>
    request<ApiCandlesResponse>(`/candles?symbol=XAUUSD&timeframe=${toApiTimeframe(timeframe)}&limit=${limit}`),
  getIndicators: (timeframe: Timeframe, limit: number) =>
    request<ApiIndicatorsResponse>(`/indicators?symbol=XAUUSD&timeframe=${toApiTimeframe(timeframe)}&limit=${limit}`),
  getStatus: () => request<ApiStatusResponse>('/status'),
  refresh: () =>
    request<ApiRefreshResponse>('/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: 'XAUUSD' }),
    }),
}
