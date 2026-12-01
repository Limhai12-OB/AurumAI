import type { Direction, Signal, Timeframe, Volatility, Session } from './market'

export interface MarketAnalysis {
  bias: Direction
  trendLabel: string
  signal: Signal
  explanation: string
  predictionSummary: string
  conditions: { text: string; tone: Direction }[]
  volatility: Volatility
  agreement: { aligned: number; total: number }
  asOf: number
}

export interface AiAnalysis {
  id: string
  title: string
  timeframe: Timeframe
  bias: Direction
  summary: string
  supporting: string[]
  conflicting: string[]
  risks: string[]
  invalidation: string[]
  /** Unix ms when the user generated the analysis. */
  generatedAt: number
  /** Unix seconds of the dataset snapshot that was analysed. */
  dataAsOf: number
}

export interface TradeScenario {
  signal: Signal
  title: string
  rationale: string
  /** Null for WAIT, which has no trade levels. */
  levels: {
    entryLow: number
    entryHigh: number
    stopLoss: number
    takeProfit1: number
    takeProfit2: number
    riskReward1: number
    riskReward2: number
  } | null
  /** Levels to watch while waiting. */
  triggers: { upper: number; lower: number } | null
  validity: string
  invalidation: string[]
  /** True when this scenario matches the current simulated signal assessment. */
  isActive: boolean
}

export interface EconomicEvent {
  id: string
  name: string
  currency: string
  impact: 'High' | 'Medium' | 'Low'
  /** Relative offset label — demo events have no real calendar date. */
  when: string
  note: string
}

export interface MarketContext {
  session: Session
  sessionNote: string
  volatility: Volatility
  volatilityNote: string
  usdContext: { label: string; tone: Direction; note: string }
  sentiment: { bullishPercent: number; label: string; note: string }
  events: EconomicEvent[]
}
