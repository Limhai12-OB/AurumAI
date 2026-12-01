export type AlertType = 'price' | 'indicator'
export type AlertStatus = 'active' | 'paused' | 'triggered'
export type PriceOperator = 'crosses_above' | 'crosses_below'
export type AlertIndicator = 'RSI (14)' | 'MACD' | 'EMA 20/50' | 'ATR (14)'

export interface PriceCondition {
  operator: PriceOperator
  price: number
}

export interface IndicatorCondition {
  indicator: AlertIndicator
  operator: string
  /** Threshold; unused for cross-type operators. */
  value: number | null
}

export interface Alert {
  id: string
  name: string
  type: AlertType
  price: PriceCondition | null
  indicator: IndicatorCondition | null
  status: AlertStatus
  note: string
  createdAt: number
  sample?: boolean
}

export type AlertDraft = Omit<Alert, 'id' | 'createdAt' | 'sample'>
