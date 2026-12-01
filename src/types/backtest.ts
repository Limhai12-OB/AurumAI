/** Wire types of the backend backtests API (`/api/v1/backtests`). */

export interface BacktestStrategy {
  id: string
  name: string
  description: string
  /** True for the strategy that trades the prediction model's calls. */
  usesModel: boolean
  /** Backend timeframe ids this strategy can run on (e.g. "15m", "1d"). */
  timeframes: string[]
  parameters: { key: string; label: string; defaultValue: number; min: number; max: number; step: number }[]
}

export type BacktestDirection = 'both' | 'long' | 'short'

export interface BacktestRequestBody {
  strategyId: string
  timeframe: string
  /** ISO-8601 instants. */
  from: string
  to: string
  startingBalance: number
  riskPercent: number
  stopAtrMultiple: number
  rewardRisk: number
  spread: number
  slippage: number
  direction: BacktestDirection
  parameters: Record<string, number>
}

export interface BacktestTrade {
  id: number
  direction: 'LONG' | 'SHORT'
  entryTime: string
  exitTime: string
  entryPrice: number
  exitPrice: number
  stopPrice: number
  targetPrice: number
  lots: number
  pnl: number
  rMultiple: number
  holdingCandles: number
  exitReason: string
  balance: number
}

export interface BacktestMetrics {
  startingBalance: number
  endingBalance: number
  totalReturnPercent: number
  buyAndHoldReturnPercent: number | null
  tradeCount: number
  /** Ratios are null when undefined (e.g. no trades, or no losing trades). */
  winRate: number | null
  profitFactor: number | null
  averageR: number | null
  maxDrawdownPercent: number
  sharpeRatio: number | null
  exposurePercent: number
  averageHoldingCandles: number | null
  totalCosts: number
  grossPnlBeforeCosts: number
  exitReasons: Record<string, number>
}

export interface BacktestResult {
  id: number
  createdAt: string
  strategy: { id: string; name: string; parameters: Record<string, number> }
  execution: {
    startingBalance: number
    riskPercent: number
    stopAtrMultiple: number
    rewardRisk: number
    spread: number
    slippage: number
    commissionPerLot: number
    direction: BacktestDirection
    maxHoldingCandles: number | null
  }
  data: {
    dataSource: string
    isDemoData: boolean
    timeframe: string
    actualFrom: string
    actualTo: string
    candles: number
    gaps: number
  }
  model: { modelVersion: string; modelType: string; isDemoModel: boolean; evaluationVerdict: string; outOfSampleFrom: string } | null
  metrics: BacktestMetrics
  equityCurve: { time: string; equity: number }[]
  trades: BacktestTrade[]
  tradesTruncated: boolean
  warnings: string[]
  assumptions: string[]
}

export interface BacktestRunSummary {
  id: number
  createdAt: string
  strategyName: string
  timeframe: string
  from: string
  to: string
  tradeCount: number
  totalReturnPercent: number
  maxDrawdownPercent: number
  modelVersion: string | null
}
