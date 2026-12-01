/**
 * Synchronous read model over the loaded market dataset.
 *
 * Candles and indicator values come from the AurumAI backend (see `market-dataset.ts`);
 * nothing here generates prices. The functions below only derive presentation data from
 * them — trend, bias, multi-timeframe agreement and market structure are simple rule-based
 * reads of those candles. They are deterministic, but they are not validated signals.
 */
import type {
  Candle, Direction, IndicatorKey, IndicatorReading, MarketOverview, MarketStructure, PriceZone, Series, Session,
  Strength, SwingPoint, Timeframe, TimeframeAnalysis, TimeframeSnapshot, Volatility, WatchlistItem,
} from '@/types'
import { TIMEFRAMES } from '@/types'
import { getMarketDataset, hasMarketDataset, type MarketDataset } from './market-dataset'

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '5m': 300, '15m': 900, '1h': 3600, '4h': 14_400, '1D': 86_400,
}

const round2 = (value: number) => Math.round(value * 100) / 100

type Snapshot = TimeframeSnapshot & { atrAverage: number }

/** Per-dataset memoisation: every cache is dropped as soon as a new dataset is loaded. */
let cachedFor: MarketDataset | null = null
let snapshotCache = new Map<Timeframe, Snapshot>()
let structureCache = new Map<Timeframe, MarketStructure>()

function dataset(): MarketDataset {
  const current = getMarketDataset()
  if (current !== cachedFor) {
    cachedFor = current
    snapshotCache = new Map()
    structureCache = new Map()
  }
  return current
}

function lastValue(series: Series | null): number | null {
  if (!series) return null
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i] !== null) return series[i]
  }
  return null
}

/** Candle history for a timeframe, oldest first. The last candle may still be forming. */
export function getCandles(timeframe: Timeframe): Candle[] {
  return dataset().timeframes[timeframe].candles
}

/** Backend-calculated indicator series aligned to `getCandles(timeframe)`. */
export function getIndicatorSeries(timeframe: Timeframe): Record<IndicatorKey, Series | null> {
  return dataset().timeframes[timeframe].series
}

/** Open time (unix seconds) of the newest candle in the dataset. */
export function getDataAsOf(): number {
  const candles = getCandles('5m')
  return candles[candles.length - 1].time
}

/** Latest XAUUSD price, or null when no dataset is loaded (e.g. the backend is unreachable). */
export function getReferencePrice(): number | null {
  if (!hasMarketDataset()) return null
  const candles = getCandles('5m')
  return candles[candles.length - 1].close
}

/** Latest indicator values for a timeframe, taken from the backend series. */
export function getTimeframeSnapshot(timeframe: Timeframe): Snapshot {
  dataset()
  const cached = snapshotCache.get(timeframe)
  if (cached) return cached

  const candles = getCandles(timeframe)
  const series = getIndicatorSeries(timeframe)
  const close = candles[candles.length - 1].close
  // Core indicators are guaranteed by the dataset loader's minimum-history check;
  // `close` is only a type-level default for that invariant.
  const core = (key: IndicatorKey) => lastValue(series[key]) ?? close
  const atrValues = (series.atr14 ?? []).slice(-100).filter((v): v is number => v !== null)

  const snapshot: Snapshot = {
    timeframe,
    close,
    ema20: core('ema20'),
    ema50: core('ema50'),
    ema200: lastValue(series.ema200),
    rsi: lastValue(series.rsi14) ?? 50,
    macd: lastValue(series.macd) ?? 0,
    macdSignal: lastValue(series.macdSignal) ?? 0,
    macdHistogram: lastValue(series.macdHistogram) ?? 0,
    atr: lastValue(series.atr14) ?? 0,
    atrAverage: atrValues.reduce((sum, v) => sum + v, 0) / Math.max(atrValues.length, 1),
    bbUpper: core('bbUpper'),
    bbMiddle: core('bbMiddle'),
    bbLower: core('bbLower'),
    vwap: lastValue(series.vwap),
  }
  snapshotCache.set(timeframe, snapshot)
  return snapshot
}

function classifyVolatility(atrValue: number, atrAverage: number): Volatility {
  const ratio = atrAverage > 0 ? atrValue / atrAverage : 1
  if (ratio < 0.8) return 'Low'
  if (ratio > 1.2) return 'High'
  return 'Moderate'
}

/** Approximate session by UTC hour. */
export function getSession(unixSeconds: number): Session {
  const date = new Date(unixSeconds * 1000)
  const weekday = date.getUTCDay()
  const hour = date.getUTCHours()
  if (weekday === 6 || (weekday === 0 && hour < 22) || (weekday === 5 && hour >= 22) || hour === 21) return 'Closed'
  if (hour >= 12) return hour < 21 ? 'New York' : 'Asian'
  return hour >= 7 ? 'London' : 'Asian'
}

/** Rule-based read of one timeframe. Not a validated trading signal. */
export function getTimeframeAnalysis(timeframe: Timeframe): TimeframeAnalysis {
  const s = getTimeframeSnapshot(timeframe)
  const trend: Direction =
    s.close > s.ema50 && s.ema20 > s.ema50 ? 'bullish' : s.close < s.ema50 && s.ema20 < s.ema50 ? 'bearish' : 'neutral'
  const rsiDistance = Math.abs(s.rsi - 50)
  const momentum: Strength = rsiDistance >= 15 ? 'strong' : rsiDistance >= 6 ? 'moderate' : 'weak'
  const score =
    (trend === 'bullish' ? 1 : trend === 'bearish' ? -1 : 0) +
    (s.macdHistogram > 0 ? 0.5 : -0.5) +
    (s.rsi > 55 ? 0.5 : s.rsi < 45 ? -0.5 : 0)
  const bias: Direction = score >= 1 ? 'bullish' : score <= -1 ? 'bearish' : 'neutral'
  const status = bias === 'neutral' ? 'Ranging' : momentum === 'weak' ? 'Weakening' : 'Trending'
  return { timeframe, trend, momentum, bias, status, score }
}

export function getMultiTimeframeAnalysis(): TimeframeAnalysis[] {
  return TIMEFRAMES.map(getTimeframeAnalysis)
}

const BIAS_WEIGHTS: Record<Timeframe, number> = { '5m': 1, '15m': 1, '1h': 2, '4h': 2, '1D': 2 }

/** Weighted cross-timeframe bias and how many timeframes agree with it. */
export function getMarketBias(): { bias: Direction; aligned: number; total: number } {
  const rows = getMultiTimeframeAnalysis()
  let weighted = 0
  let weightTotal = 0
  for (const row of rows) {
    const weight = BIAS_WEIGHTS[row.timeframe]
    weighted += weight * (row.bias === 'bullish' ? 1 : row.bias === 'bearish' ? -1 : 0)
    weightTotal += weight
  }
  const ratio = weighted / weightTotal
  const bias: Direction = ratio >= 0.25 ? 'bullish' : ratio <= -0.25 ? 'bearish' : 'neutral'
  return { bias, aligned: rows.filter((r) => r.bias === bias).length, total: rows.length }
}

export function getMarketVolatility(): Volatility {
  const hourly = getTimeframeSnapshot('1h')
  return classifyVolatility(hourly.atr, hourly.atrAverage)
}

/** Price and daily change come straight from the backend overview; nothing is estimated here. */
export function getMarketOverview(): MarketOverview {
  const { overview } = dataset()
  const asOf = getDataAsOf()
  return {
    symbol: overview.symbol,
    name: overview.description,
    price: overview.price ?? getTimeframeSnapshot('5m').close,
    change: overview.change,
    changePercent: overview.changePercent,
    dayOpen: overview.dayOpen,
    dayHigh: overview.dayHigh,
    dayLow: overview.dayLow,
    previousClose: overview.previousClose,
    trend: getMarketBias().bias,
    volatility: getMarketVolatility(),
    session: getSession(asOf),
    asOf,
  }
}

export function getIndicatorReadings(timeframe: Timeframe): IndicatorReading[] {
  const s = getTimeframeSnapshot(timeframe)
  const latest = dataset().timeframes[timeframe].latest
  const fmt = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  const emaReading = (period: number, value: number | null): IndicatorReading => {
    if (value === null) {
      return {
        id: `ema${period}`, name: `EMA ${period}`, value: '—', status: 'neutral', statusLabel: 'Insufficient data',
        interpretation: latest.ema200.detail ?? `Fewer than ${period} candles are stored for this timeframe.`,
      }
    }
    const above = s.close >= value
    const distance = Math.abs(((s.close - value) / value) * 100).toFixed(2)
    return {
      id: `ema${period}`, name: `EMA ${period}`, value: fmt(value),
      status: above ? 'bullish' : 'bearish',
      statusLabel: above ? `Price above EMA ${period}` : `Price below EMA ${period}`,
      interpretation: `Price is ${distance}% ${above ? 'above' : 'below'} the ${period}-period average.`,
    }
  }

  const rsiStatus: Pick<IndicatorReading, 'status' | 'statusLabel' | 'interpretation'> =
    s.rsi >= 70 ? { status: 'bearish', statusLabel: 'Overbought', interpretation: 'RSI sits in the overbought zone; momentum is stretched.' }
    : s.rsi <= 30 ? { status: 'bullish', statusLabel: 'Oversold', interpretation: 'RSI sits in the oversold zone; selling is stretched.' }
    : s.rsi > 55 ? { status: 'bullish', statusLabel: 'Bullish momentum', interpretation: 'Momentum leans positive without being overbought.' }
    : s.rsi < 45 ? { status: 'bearish', statusLabel: 'Bearish momentum', interpretation: 'Momentum leans negative without being oversold.' }
    : { status: 'neutral', statusLabel: 'Neutral', interpretation: 'Momentum is neither strongly overbought nor oversold.' }

  const volatility = classifyVolatility(s.atr, s.atrAverage)
  const bandWidth = s.bbUpper - s.bbLower
  const percentB = bandWidth > 0 ? (s.close - s.bbLower) / bandWidth : 0.5
  const bandStatus: Pick<IndicatorReading, 'status' | 'statusLabel'> =
    percentB > 1 ? { status: 'bearish', statusLabel: 'Above upper band' }
    : percentB < 0 ? { status: 'bullish', statusLabel: 'Below lower band' }
    : percentB > 0.8 ? { status: 'neutral', statusLabel: 'Near upper band' }
    : percentB < 0.2 ? { status: 'neutral', statusLabel: 'Near lower band' }
    : { status: 'neutral', statusLabel: 'Inside bands' }

  const vwapReading: IndicatorReading = s.vwap === null
    ? {
        id: 'vwap', name: 'VWAP (session)', value: '—', status: 'neutral', statusLabel: 'Unavailable',
        interpretation: latest.vwap.detail ?? 'VWAP cannot be calculated for this data.',
      }
    : {
        id: 'vwap', name: 'VWAP (session)', value: fmt(s.vwap),
        status: s.close >= s.vwap ? 'bullish' : 'bearish',
        statusLabel: s.close >= s.vwap ? 'Price above VWAP' : 'Price below VWAP',
        interpretation: 'Volume-weighted average price, re-anchored at the start of each UTC day.',
      }

  return [
    { id: 'rsi', name: 'RSI (14)', value: s.rsi.toFixed(1), ...rsiStatus },
    {
      id: 'macd', name: 'MACD (12, 26, 9)', value: `${s.macd >= 0 ? '+' : '−'}${Math.abs(s.macd).toFixed(2)}`,
      status: s.macdHistogram > 0 ? 'bullish' : 'bearish',
      statusLabel: s.macdHistogram > 0 ? 'Bullish' : 'Bearish',
      interpretation: `MACD line is ${s.macdHistogram > 0 ? 'above' : 'below'} its signal line (histogram ${s.macdHistogram >= 0 ? '+' : '−'}${Math.abs(s.macdHistogram).toFixed(2)}).`,
    },
    emaReading(20, s.ema20),
    emaReading(50, s.ema50),
    emaReading(200, s.ema200),
    {
      id: 'atr', name: 'ATR (14)', value: fmt(s.atr), status: 'neutral', statusLabel: `${volatility} volatility`,
      interpretation: `Average candle range is ${(s.atr / Math.max(s.atrAverage, 1e-9)).toFixed(2)}× its recent 100-candle average.`,
    },
    {
      id: 'bb', name: 'Bollinger Bands (20, 2)', value: `${fmt(s.bbLower)} – ${fmt(s.bbUpper)}`, ...bandStatus,
      interpretation: `Price sits at ${(percentB * 100).toFixed(0)}% of the band range (0% = lower band, 100% = upper band).`,
    },
    vwapReading,
  ]
}

/**
 * Swing points, support/resistance zones and range status detected on the loaded candles
 * with a fixed pivot rule (highest/lowest of 4 candles either side). Zones are clusters of
 * actual swing prices — no level is invented.
 */
export function getMarketStructure(timeframe: Timeframe = '1h'): MarketStructure {
  dataset()
  const cached = structureCache.get(timeframe)
  if (cached) return cached

  const candles = getCandles(timeframe).slice(-400)
  const { close: price, atr: atrValue } = getTimeframeSnapshot(timeframe)
  const wing = 4
  const highs: SwingPoint[] = []
  const lows: SwingPoint[] = []
  for (let i = wing; i < candles.length - wing; i++) {
    const window = candles.slice(i - wing, i + wing + 1)
    const c = candles[i]
    if (window.every((w) => w.high <= c.high)) highs.push({ time: c.time, price: c.high, kind: 'high' })
    if (window.every((w) => w.low >= c.low)) lows.push({ time: c.time, price: c.low, kind: 'low' })
  }

  // Cluster nearby swing prices into zones.
  const tolerance = atrValue * 0.5
  const minWidth = atrValue * 0.2
  const sorted = [...highs, ...lows].map((p) => p.price).sort((a, b) => a - b)
  const zones: PriceZone[] = []
  for (const value of sorted) {
    const zone = zones[zones.length - 1]
    if (zone && value - zone.high <= tolerance) {
      zone.high = value
      zone.touches += 1
    } else {
      zones.push({ low: value, high: value, touches: 1 })
    }
  }
  const padded = zones.map((z) => {
    const pad = Math.max(0, minWidth - (z.high - z.low)) / 2
    return { low: round2(z.low - pad), high: round2(z.high + pad), touches: z.touches }
  })
  const support = padded.filter((z) => z.high < price).reverse().slice(0, 3)
  const resistance = padded.filter((z) => z.low > price).slice(0, 3)

  const recentHighs = highs.slice(-4)
  const recentLows = lows.slice(-4)
  const [h1, h2] = recentHighs.slice(-2)
  const [l1, l2] = recentLows.slice(-2)
  let trend: Direction = 'neutral'
  let trendLabel = 'Mixed swings — no clear sequence'
  if (h1 && h2 && l1 && l2) {
    if (h2.price > h1.price && l2.price > l1.price) {
      trend = 'bullish'
      trendLabel = 'Higher highs and higher lows'
    } else if (h2.price < h1.price && l2.price < l1.price) {
      trend = 'bearish'
      trendLabel = 'Lower highs and lower lows'
    }
  }

  const rangeWindow = candles.slice(-51, -3)
  const rangeHigh = Math.max(...rangeWindow.map((c) => c.high))
  const rangeLow = Math.min(...rangeWindow.map((c) => c.low))
  const breakout: MarketStructure['breakout'] =
    price > rangeHigh ? { status: 'Breakout above', detail: `Price is above the prior 48-candle range high.`, rangeHigh, rangeLow }
    : price < rangeLow ? { status: 'Breakdown below', detail: `Price is below the prior 48-candle range low.`, rangeHigh, rangeLow }
    : { status: 'Inside range', detail: `Price is trading inside the prior 48-candle range.`, rangeHigh, rangeLow }

  const structure: MarketStructure = {
    timeframe, price, trend, trendLabel, breakout, support, resistance,
    swingHighs: recentHighs.reverse(), swingLows: recentLows.reverse(),
  }
  structureCache.set(timeframe, structure)
  return structure
}

/** XAUUSD from the loaded dataset, plus static placeholder rows for instruments that are not connected. */
export function getWatchlist(): WatchlistItem[] {
  const overview = getMarketOverview()
  return [
    {
      symbol: 'XAUUSD', name: 'Gold / US Dollar', price: overview.price, changePercent: overview.changePercent,
      decimals: 2, active: true, sparkline: getCandles('1h').slice(-48).map((c) => c.close),
    },
    { symbol: 'XAGUSD', name: 'Silver / US Dollar', price: 30.42, changePercent: 0.31, decimals: 2, active: false, sparkline: [30.1, 30.18, 30.12, 30.25, 30.31, 30.28, 30.36, 30.42] },
    { symbol: 'DXY', name: 'US Dollar Index', price: 108.92, changePercent: -0.18, decimals: 2, active: false, sparkline: [109.3, 109.22, 109.25, 109.1, 109.04, 109.08, 108.97, 108.92] },
    { symbol: 'US10Y', name: 'US 10-Year Yield', price: 4.612, changePercent: -0.42, decimals: 3, active: false, sparkline: [4.66, 4.65, 4.655, 4.64, 4.63, 4.635, 4.62, 4.612] },
  ]
}
