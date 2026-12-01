/**
 * Client for the AurumAI backend. The frontend only ever talks to this API —
 * never to the market data provider — so provider credentials stay server-side.
 */
import type {
  ApiCandlesResponse, ApiIndicatorsResponse, ApiOverview, ApiRefreshResponse, ApiStatusResponse, Timeframe,
} from '@/types'
import { apiRequest } from './http'

export { ApiError, type ApiErrorKind } from './http'

/** The backend uses lowercase timeframe ids ("1d"); the UI labels the daily timeframe "1D". */
export function toApiTimeframe(timeframe: Timeframe): string {
  return timeframe.toLowerCase()
}

const request = <T,>(path: string, init?: RequestInit) => apiRequest<T>(`/market${path}`, init)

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
