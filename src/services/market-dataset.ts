/**
 * The market dataset currently loaded from the backend: candles and backend-calculated
 * indicator series for every timeframe, plus the overview and data status.
 *
 * The derived read functions in `market-data.ts` are synchronous and read from this
 * registry; `market-store.ts` loads it and tells React when it changes.
 */
import {
  INDICATOR_KEYS, TIMEFRAMES,
  type ApiIndicatorsResponse, type ApiOverview, type Candle, type DataStatus, type IndicatorKey, type Series, type Timeframe,
} from '@/types'
import { marketApi } from './market-api'

/** Candles requested per timeframe: enough for EMA 200 plus a useful chart history. */
export const CANDLE_LIMIT = 1000
/** Below this, core indicators (EMA 50, MACD signal) are undefined and the panels cannot be built. */
const MIN_CANDLES = 60

export interface TimeframeData {
  candles: Candle[]
  /** Indicator series aligned to `candles`; null when the indicator is unavailable for this source. */
  series: Record<IndicatorKey, Series | null>
  latest: ApiIndicatorsResponse['latest']
}

export interface MarketDataset {
  timeframes: Record<Timeframe, TimeframeData>
  overview: ApiOverview
  status: DataStatus
  loadedAt: number
}

export class DatasetError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DatasetError'
  }
}

let current: MarketDataset | null = null

export function getMarketDataset(): MarketDataset {
  if (!current) throw new DatasetError('Market data has not been loaded yet.')
  return current
}

export function hasMarketDataset(): boolean {
  return current !== null
}

export function setMarketDataset(dataset: MarketDataset | null): void {
  current = dataset
}

/** Re-indexes an indicator response onto the candle array by timestamp, so the two can never drift apart. */
function alignSeries(candles: Candle[], indicators: ApiIndicatorsResponse): Record<IndicatorKey, Series | null> {
  const indexByTime = new Map(indicators.times.map((time, index) => [time, index]))
  const aligned = {} as Record<IndicatorKey, Series | null>
  for (const key of INDICATOR_KEYS) {
    const source = indicators.series[key]
    aligned[key] = source
      ? candles.map((candle) => {
          const index = indexByTime.get(candle.time)
          return index === undefined ? null : (source[index] ?? null)
        })
      : null
  }
  return aligned
}

async function loadTimeframe(timeframe: Timeframe): Promise<TimeframeData> {
  const [candleResponse, indicators] = await Promise.all([
    marketApi.getCandles(timeframe, CANDLE_LIMIT),
    marketApi.getIndicators(timeframe, CANDLE_LIMIT),
  ])
  const candles: Candle[] = candleResponse.candles
  if (candles.length < MIN_CANDLES) {
    throw new DatasetError(
      candles.length === 0
        ? `No ${timeframe} candles are stored yet. The backend may still be collecting data.`
        : `Only ${candles.length} ${timeframe} candles are stored; at least ${MIN_CANDLES} are needed.`,
    )
  }
  return { candles, series: alignSeries(candles, indicators), latest: indicators.latest }
}

/** Fetches every timeframe plus the overview. Each timeframe is requested independently. */
export async function loadMarketDataset(): Promise<MarketDataset> {
  const [overview, ...frames] = await Promise.all([marketApi.getOverview(), ...TIMEFRAMES.map(loadTimeframe)])
  const timeframes = Object.fromEntries(TIMEFRAMES.map((tf, i) => [tf, frames[i]])) as Record<Timeframe, TimeframeData>
  return { timeframes, overview, status: overview.data, loadedAt: Date.now() }
}
