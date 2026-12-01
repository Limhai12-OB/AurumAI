/** Wire types of the AurumAI backend market data API (`/api/v1/market`). */

export type DataStatusCode = 'CONNECTED' | 'DELAYED' | 'UPDATING' | 'STALE' | 'UNAVAILABLE' | 'DEMO'
export type DataMode = 'LIVE' | 'DEMO'

export interface DataStatus {
  status: DataStatusCode
  mode: DataMode
  /** Human-readable provider name, e.g. "Twelve Data". */
  provider: string
  source: string
  /** ISO-8601 instants. */
  lastSuccessfulUpdate: string | null
  latestCandleTime: string | null
  ageSeconds: number | null
  /** Approximate trading-week state; null in demo mode. */
  marketOpen: boolean | null
  refreshIntervalSeconds: number
  message: string
}

export interface ApiCandle {
  /** Candle open time, epoch seconds (UTC). */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number | null
  complete: boolean
}

export interface ApiCandlesResponse {
  symbol: string
  timeframe: string
  count: number
  timestampConvention: string
  data: DataStatus
  candles: ApiCandle[]
}

export interface ApiOverview {
  symbol: string
  description: string
  price: number | null
  priceTimestamp: string | null
  priceBasis: string
  previousClose: number | null
  change: number | null
  changePercent: number | null
  dayOpen: number | null
  dayHigh: number | null
  dayLow: number | null
  data: DataStatus
}

export const INDICATOR_KEYS = [
  'ema20', 'ema50', 'ema200', 'rsi14', 'macd', 'macdSignal', 'macdHistogram', 'atr14', 'bbUpper', 'bbMiddle', 'bbLower', 'vwap',
] as const
export type IndicatorKey = (typeof INDICATOR_KEYS)[number]

export interface ApiIndicatorValue {
  value: number | null
  status: 'OK' | 'INSUFFICIENT_DATA' | 'UNAVAILABLE'
  detail: string | null
}

export interface ApiIndicatorsResponse {
  symbol: string
  timeframe: string
  count: number
  latestCandleComplete: boolean
  data: DataStatus
  times: number[]
  /** A whole series is null when the indicator cannot be calculated (e.g. VWAP without volume). */
  series: Record<IndicatorKey, (number | null)[] | null>
  latest: Record<IndicatorKey, ApiIndicatorValue>
}

export interface ApiTimeframeStatus {
  timeframe: string
  candles: number
  latestCandleTime: string | null
  lastSuccessAt: string | null
  lastAttemptAt: string | null
  lastError: string | null
}

export interface ApiStatusResponse {
  data: DataStatus
  database: 'UP' | 'DOWN'
  refreshInProgress: boolean
  providerError: { message: string; at: string } | null
  rejectedCandles: number
  conventions: string
  timeframes: ApiTimeframeStatus[]
}

export interface ApiRefreshResponse {
  outcome: 'COMPLETED' | 'COMPLETED_WITH_ERRORS'
  startedAt: string
  finishedAt: string
  timeframes: {
    timeframe: string
    result: 'UPDATED' | 'SKIPPED' | 'FAILED'
    received: number
    inserted: number
    updated: number
    rejected: number
    message: string | null
  }[]
  data: DataStatus
}
