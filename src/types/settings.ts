import type { Timeframe } from './market'

export type Theme = 'dark' | 'light'
export type RiskBasis = 'balance' | 'equity'
export type SizingMethod = 'fixed_fractional' | 'fixed_amount'

export interface Settings {
  theme: Theme
  defaultTimeframe: Timeframe
  chart: {
    showVolume: boolean
    showCrosshairLegend: boolean
  }
  dashboard: {
    showWatchlist: boolean
    showMarketContext: boolean
    showMarketStructure: boolean
  }
  risk: {
    accountBalance: number
    defaultRiskPercent: number
    preferredRiskReward: number
    basis: RiskBasis
    sizing: SizingMethod
  }
}
