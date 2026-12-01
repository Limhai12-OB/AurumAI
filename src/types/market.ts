export const TIMEFRAMES = ['5m', '15m', '1h', '4h', '1D'] as const
export type Timeframe = (typeof TIMEFRAMES)[number]

export interface Candle {
  /** Bar open time, unix seconds (UTC). */
  time: number
  open: number
  high: number
  low: number
  close: number
  /** Null when the data source supplies no volume (typical for spot gold). */
  volume: number | null
  /** False while the candle's interval is still in progress. */
  complete: boolean
}

/** An indicator series aligned to a candle array; null where the value is not defined. */
export type Series = (number | null)[]

export type Direction = 'bullish' | 'bearish' | 'neutral'
export type Strength = 'weak' | 'moderate' | 'strong'
export type Signal = 'BUY' | 'SELL' | 'WAIT'
export type Session = 'Asian' | 'London' | 'New York' | 'Closed'
export type Volatility = 'Low' | 'Moderate' | 'High'

export interface MarketOverview {
  symbol: string
  name: string
  price: number
  /** Null when the previous daily close is not available. */
  change: number | null
  changePercent: number | null
  dayOpen: number | null
  dayHigh: number | null
  dayLow: number | null
  previousClose: number | null
  trend: Direction
  volatility: Volatility
  session: Session
  /** Unix seconds: open time of the latest candle the price was read from. */
  asOf: number
}

/** Latest indicator values for one timeframe, derived from the candle series. */
export interface TimeframeSnapshot {
  timeframe: Timeframe
  close: number
  ema20: number
  ema50: number
  ema200: number | null
  rsi: number
  macd: number
  macdSignal: number
  macdHistogram: number
  atr: number
  bbUpper: number
  bbMiddle: number
  bbLower: number
  /** Null when the data source has no volume to weight by. */
  vwap: number | null
}

export interface TimeframeAnalysis {
  timeframe: Timeframe
  trend: Direction
  momentum: Strength
  bias: Direction
  status: 'Trending' | 'Ranging' | 'Weakening'
  /** Signed score in [-2, 2] the bias was derived from. */
  score: number
}

export interface IndicatorReading {
  id: string
  name: string
  value: string
  status: Direction
  statusLabel: string
  interpretation: string
}

export interface PriceZone {
  low: number
  high: number
  /** Number of swing points that formed the zone. */
  touches: number
}

export interface SwingPoint {
  time: number
  price: number
  kind: 'high' | 'low'
}

export type BreakoutStatus = 'Inside range' | 'Breakout above' | 'Breakdown below'

export interface MarketStructure {
  timeframe: Timeframe
  price: number
  trend: Direction
  trendLabel: string
  breakout: { status: BreakoutStatus; detail: string; rangeHigh: number; rangeLow: number }
  support: PriceZone[]
  resistance: PriceZone[]
  swingHighs: SwingPoint[]
  swingLows: SwingPoint[]
}

export interface WatchlistItem {
  symbol: string
  name: string
  price: number
  changePercent: number | null
  decimals: number
  /** Only XAUUSD is backed by market data; the rest are static context rows. */
  active: boolean
  sparkline: number[]
}
