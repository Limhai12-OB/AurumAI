import type { Timeframe } from './market'
import type { TradeDirection } from './journal'

export interface StrategyParameter {
  key: string
  label: string
  defaultValue: number
  min: number
  max: number
  step: number
}

export interface StrategyDefinition {
  id: string
  name: string
  description: string
  parameters: StrategyParameter[]
}

export interface BacktestParams {
  strategyId: string
  timeframe: Timeframe
  /** ISO dates, yyyy-mm-dd. */
  from: string
  to: string
  startingBalance: number
  riskPercent: number
  parameters: Record<string, number>
}

export interface BacktestTrade {
  id: number
  date: string
  direction: TradeDirection
  entry: number
  exit: number
  pnl: number
  rMultiple: number
  balance: number
}

export interface BacktestResult {
  params: BacktestParams
  strategyName: string
  totalReturnPercent: number
  winRate: number
  profitFactor: number
  maxDrawdownPercent: number
  tradeCount: number
  endingBalance: number
  equityCurve: { index: number; date: string; equity: number }[]
  trades: BacktestTrade[]
  generatedAt: number
}
