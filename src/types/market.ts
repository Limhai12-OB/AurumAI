export const TIMEFRAMES = ['5m', '15m', '1h', '4h', '1D'] as const
export type Timeframe = (typeof TIMEFRAMES)[number]

export interface Candle {
  /** Bar open time, unix seconds (UTC). */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export type Direction = 'bullish' | 'bearish' | 'neutral'
export type Strength = 'weak' | 'moderate' | 'strong'
export type Signal = 'BUY' | 'SELL' | 'WAIT'
export type Session = 'Asian' | 'London' | 'New York' | 'Closed'
export type Volatility = 'Low' | 'Moderate' | 'High'

export interface MarketOverview {
  symbol: string
  name: string
  price: number
  change: number
  changePercent: number
  dayOpen: number
  dayHigh: number
  dayLow: number
  previousClose: number
  trend: Direction
  volatility: Volatility
  session: Session
  /** Unix seconds of the dataset snapshot the values were derived from. */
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
  vwap: number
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
  changePercent: number
  decimals: number
  /** Only XAUUSD is analysable in Phase 1; the rest are static context rows. */
  active: boolean
  sparkline: number[]
}
