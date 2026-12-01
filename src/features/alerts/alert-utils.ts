import { formatPrice } from '@/lib/utils'
import type { Alert, AlertIndicator, PriceOperator } from '@/types'

export const PRICE_OPERATOR_LABELS: Record<PriceOperator, string> = {
  crosses_above: 'crosses above',
  crosses_below: 'crosses below',
}

/** Operators offered per indicator; `needsValue` controls whether a threshold is required. */
export const INDICATOR_OPERATORS: Record<AlertIndicator, { label: string; needsValue: boolean }[]> = {
  'RSI (14)': [{ label: 'above', needsValue: true }, { label: 'below', needsValue: true }],
  MACD: [{ label: 'bullish cross', needsValue: false }, { label: 'bearish cross', needsValue: false }],
  'EMA 20/50': [{ label: 'bullish cross', needsValue: false }, { label: 'bearish cross', needsValue: false }],
  'ATR (14)': [{ label: 'above', needsValue: true }, { label: 'below', needsValue: true }],
}

export const ALERT_INDICATORS = Object.keys(INDICATOR_OPERATORS) as AlertIndicator[]

export function describeAlertCondition(alert: Alert): string {
  if (alert.type === 'price' && alert.price) {
    return `XAUUSD ${PRICE_OPERATOR_LABELS[alert.price.operator]} ${formatPrice(alert.price.price)}`
  }
  if (alert.indicator) {
    const { indicator, operator, value } = alert.indicator
    return `${indicator} ${operator}${value !== null ? ` ${value}` : ''}`
  }
  return 'No condition'
}
