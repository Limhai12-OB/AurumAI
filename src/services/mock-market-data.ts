/**
 * Simulated XAUUSD market data.
 *
 * Everything here is generated deterministically from a fixed seed and a fixed
 * snapshot time — it is NOT real or live market data. A single 5-minute base
 * series is generated once and aggregated into the higher timeframes, so every
 * timeframe, indicator and derived panel in the app stays internally consistent.
 *
 * Phase 2 seam: replace the bodies of the exported `get*` functions with calls
 * to a real market-data provider; the rest of the app only depends on the types.
 */
import { atr, bollinger, ema, lastValue, macd, rsi, vwap } from '@/lib/indicators'
import { createRandom } from '@/lib/prng'
import type {
  Candle, Direction, IndicatorReading, MarketOverview, MarketStructure, PriceZone, Session, Strength,
  SwingPoint, Timeframe, TimeframeAnalysis, TimeframeSnapshot, Volatility, WatchlistItem,
} from '@/types'
import { TIMEFRAMES } from '@/types'

const BAR_SECONDS = 300
const BARS_PER_DAY = 288
const TRADING_DAYS = 320
const SEED = 2_718
const TARGET_LAST_PRICE = 2650.45
/** Maximum bars handed to the UI per timeframe (includes indicator warm-up). */
const MAX_BARS = 1500

/** Fixed end of the simulated dataset. Nothing in the app advances this clock. */
export const SNAPSHOT_TIME = Date.UTC(2025, 0, 16, 17, 30) / 1000

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '5m': 300, '15m': 900, '1h': 3600, '4h': 14_400, '1D': 86_400,
}

const round2 = (value: number) => Math.round(value * 100) / 100

/** Relative activity by UTC hour: quiet Asian hours, active London/New York overlap. */
function sessionActivity(hour: number): number {
  if (hour < 7) return 0.6
  if (hour < 12) return 1
  if (hour < 16) return 1.45
  if (hour < 21) return 1
  return 0.5
}

function generateBaseSeries(): Candle[] {
  const times: number[] = []
  const total = TRADING_DAYS * BARS_PER_DAY
  for (let t = SNAPSHOT_TIME - BAR_SECONDS; times.length < total; t -= BAR_SECONDS) {
    const weekday = new Date(t * 1000).getUTCDay()
    if (weekday !== 0 && weekday !== 6) times.push(t)
  }
  times.reverse()

  const random = createRandom(SEED)
  const raw: Candle[] = []
  let price = 1
  let logVolatility = 0
  let drift = 0
  let regimeBarsLeft = 0
  let previousReturn = 0

  for (const time of times) {
    // Drift regimes last one to several days, producing trends and pullbacks.
    if (regimeBarsLeft-- <= 0) {
      regimeBarsLeft = BARS_PER_DAY * random.int(1, 6)
      drift = (random.next() - 0.42) * 2.4e-5
    }
    // Volatility clusters: AR(1) process on log-volatility.
    logVolatility = 0.985 * logVolatility + 0.06 * random.gauss()
    const activity = sessionActivity(new Date(time * 1000).getUTCHours())
    const sigma = 0.00042 * activity * Math.exp(logVolatility)
    const shock = random.gauss()
    const barReturn = drift + sigma * shock + 0.08 * previousReturn
    previousReturn = barReturn

    const open = price
    const close = open * Math.exp(barReturn)
    const high = Math.max(open, close) + Math.abs(random.gauss()) * sigma * 0.55 * open
    const low = Math.min(open, close) - Math.abs(random.gauss()) * sigma * 0.55 * open
    const volume = Math.round(900 * activity * Math.exp(logVolatility) * (0.6 + Math.abs(shock) * 0.7 + random.next() * 0.5))
    raw.push({ time, open, high, low, close, volume })
    price = close
  }

  // Scale the whole path so the final price lands on the illustrative target.
  const scale = TARGET_LAST_PRICE / raw[raw.length - 1].close
  return raw.map((c) => ({
    time: c.time,
    open: round2(c.open * scale),
    high: round2(c.high * scale),
    low: round2(c.low * scale),
    close: round2(c.close * scale),
    volume: c.volume,
  }))
}

function aggregate(base: Candle[], seconds: number): Candle[] {
  const out: Candle[] = []
  let current: Candle | null = null
  for (const c of base) {
    const bucket = Math.floor(c.time / seconds) * seconds
    if (!current || current.time !== bucket) {
      current = { ...c, time: bucket }
      out.push(current)
    } else {
      current.high = Math.max(current.high, c.high)
      current.low = Math.min(current.low, c.low)
      current.close = c.close
      current.volume += c.volume
    }
  }
  return out
}

const seriesCache = new Map<Timeframe, Candle[]>()

function getFullSeries(timeframe: Timeframe): Candle[] {
  let series = seriesCache.get(timeframe)
  if (!series) {
    series = timeframe === '5m' ? generateBaseSeries() : aggregate(getFullSeries('5m'), TIMEFRAME_SECONDS[timeframe])
    seriesCache.set(timeframe, series)
  }
  return series
}

const windowCache = new Map<Timeframe, Candle[]>()

/** Candle history for a timeframe, oldest first. */
export function getCandles(timeframe: Timeframe): Candle[] {
  let candles = windowCache.get(timeframe)
  if (!candles) {
    candles = getFullSeries(timeframe).slice(-MAX_BARS)
    windowCache.set(timeframe, candles)
  }
  return candles
}

const snapshotCache = new Map<Timeframe, TimeframeSnapshot & { atrAverage: number }>()

/** Latest indicator values for a timeframe, calculated from its candle series. */
export function getTimeframeSnapshot(timeframe: Timeframe): TimeframeSnapshot & { atrAverage: number } {
  const cached = snapshotCache.get(timeframe)
  if (cached) return cached

  const candles = getCandles(timeframe)
  const closes = candles.map((c) => c.close)
  const close = closes[closes.length - 1]
  const macdSeries = macd(closes)
  const bands = bollinger(closes)
  const atrSeries = atr(candles)
  const recentAtr = atrSeries.slice(-100).filter((v): v is number => v !== null)
  // VWAP is anchored to the current session, so it always comes from the 5m series.
  const sessionVwap = lastValue(vwap(getCandles('5m'))) ?? close

  const snapshot = {
    timeframe,
    close,
    ema20: lastValue(ema(closes, 20)) ?? close,
    ema50: lastValue(ema(closes, 50)) ?? close,
    ema200: lastValue(ema(closes, 200)),
    rsi: lastValue(rsi(closes)) ?? 50,
    macd: lastValue(macdSeries.macd) ?? 0,
    macdSignal: lastValue(macdSeries.signal) ?? 0,
    macdHistogram: lastValue(macdSeries.histogram) ?? 0,
    atr: lastValue(atrSeries) ?? 0,
    atrAverage: recentAtr.reduce((sum, v) => sum + v, 0) / Math.max(recentAtr.length, 1),
    bbUpper: lastValue(bands.upper) ?? close,
    bbMiddle: lastValue(bands.middle) ?? close,
    bbLower: lastValue(bands.lower) ?? close,
    vwap: sessionVwap,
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

export function getSession(unixSeconds: number): Session {
  const date = new Date(unixSeconds * 1000)
  const weekday = date.getUTCDay()
  const hour = date.getUTCHours()
  if (weekday === 0 || weekday === 6 || hour === 21) return 'Closed'
  if (hour >= 12) return hour < 21 ? 'New York' : 'Asian'
  return hour >= 7 ? 'London' : 'Asian'
}

/** Rule-based read of one timeframe. Simulated — not a trading signal. */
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

export function getMarketOverview(): MarketOverview {
  const daily = getCandles('1D')
  const today = daily[daily.length - 1]
  const previousClose = daily[daily.length - 2].close
  const price = today.close
  return {
    symbol: 'XAUUSD',
    name: 'Gold / US Dollar',
    price,
    change: round2(price - previousClose),
    changePercent: ((price - previousClose) / previousClose) * 100,
    dayOpen: today.open,
    dayHigh: today.high,
    dayLow: today.low,
    previousClose,
    trend: getMarketBias().bias,
    volatility: getMarketVolatility(),
    session: getSession(SNAPSHOT_TIME - 1),
    asOf: SNAPSHOT_TIME,
  }
}

export function getIndicatorReadings(timeframe: Timeframe): IndicatorReading[] {
  const s = getTimeframeSnapshot(timeframe)
  const fmt = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  const emaReading = (period: number, value: number | null): IndicatorReading => {
    if (value === null) {
      return {
        id: `ema${period}`, name: `EMA ${period}`, value: '—', status: 'neutral', statusLabel: 'Insufficient data',
        interpretation: `The demo dataset has fewer than ${period} candles on this timeframe.`,
      }
    }
    const above = s.close >= value
    const distance = Math.abs(((s.close - value) / value) * 100).toFixed(2)
    return {
      id: `ema${period}`, name: `EMA ${period}`, value: fmt(value),
      status: above ? 'bullish' : 'bearish',
      statusLabel: above ? `Price above EMA ${period}` : `Price below EMA ${period}`,
      interpretation: `Demo price is ${distance}% ${above ? 'above' : 'below'} the ${period}-period average.`,
    }
  }

  const rsiStatus: Pick<IndicatorReading, 'status' | 'statusLabel' | 'interpretation'> =
    s.rsi >= 70 ? { status: 'bearish', statusLabel: 'Overbought', interpretation: 'Demo value sits in the overbought zone; momentum is stretched.' }
    : s.rsi <= 30 ? { status: 'bullish', statusLabel: 'Oversold', interpretation: 'Demo value sits in the oversold zone; selling is stretched.' }
    : s.rsi > 55 ? { status: 'bullish', statusLabel: 'Bullish momentum', interpretation: 'Momentum leans positive without being overbought, based on the demo value.' }
    : s.rsi < 45 ? { status: 'bearish', statusLabel: 'Bearish momentum', interpretation: 'Momentum leans negative without being oversold, based on the demo value.' }
    : { status: 'neutral', statusLabel: 'Neutral', interpretation: 'Momentum is neither strongly overbought nor oversold based on the demo value.' }

  const volatility = classifyVolatility(s.atr, s.atrAverage)
  const bandWidth = s.bbUpper - s.bbLower
  const percentB = bandWidth > 0 ? (s.close - s.bbLower) / bandWidth : 0.5
  const bandStatus: Pick<IndicatorReading, 'status' | 'statusLabel'> =
    percentB > 1 ? { status: 'bearish', statusLabel: 'Above upper band' }
    : percentB < 0 ? { status: 'bullish', statusLabel: 'Below lower band' }
    : percentB > 0.8 ? { status: 'neutral', statusLabel: 'Near upper band' }
    : percentB < 0.2 ? { status: 'neutral', statusLabel: 'Near lower band' }
    : { status: 'neutral', statusLabel: 'Inside bands' }
  const aboveVwap = s.close >= s.vwap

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
    {
      id: 'vwap', name: 'VWAP (session)', value: fmt(s.vwap),
      status: aboveVwap ? 'bullish' : 'bearish',
      statusLabel: aboveVwap ? 'Price above VWAP' : 'Price below VWAP',
      interpretation: 'Session-anchored VWAP computed from simulated 5m volume.',
    },
  ]
}

const structureCache = new Map<Timeframe, MarketStructure>()

/** Swing points, support/resistance zones and range status detected on the simulated candles. */
export function getMarketStructure(timeframe: Timeframe = '1h'): MarketStructure {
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

/** XAUUSD plus static context rows. Only XAUUSD is backed by the simulated series. */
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
