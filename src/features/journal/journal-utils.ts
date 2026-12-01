import type { JournalDraft, JournalEntry } from '@/types'

/** Gold contract size: 1 lot = 100 troy ounces. */
const OUNCES_PER_LOT = 100

export type TradeOutcome = 'win' | 'loss' | 'breakeven' | 'open'

type TradeNumbers = Pick<JournalEntry, 'direction' | 'entryPrice' | 'exitPrice' | 'stopLoss' | 'size'>

/** Realised profit/loss in USD; null while the trade is open. */
export function computePnl(trade: TradeNumbers): number | null {
  if (trade.exitPrice === null) return null
  const side = trade.direction === 'LONG' ? 1 : -1
  return Math.round((trade.exitPrice - trade.entryPrice) * side * trade.size * OUNCES_PER_LOT * 100) / 100
}

/** Planned risk in USD: distance to the stop times position size. */
export function computeRisk(trade: TradeNumbers): number {
  return Math.round(Math.abs(trade.entryPrice - trade.stopLoss) * trade.size * OUNCES_PER_LOT * 100) / 100
}

export function computeRMultiple(trade: TradeNumbers): number | null {
  const pnl = computePnl(trade)
  const risk = computeRisk(trade)
  return pnl === null || risk === 0 ? null : pnl / risk
}

export function getOutcome(trade: TradeNumbers): TradeOutcome {
  const pnl = computePnl(trade)
  if (pnl === null) return 'open'
  return pnl > 0 ? 'win' : pnl < 0 ? 'loss' : 'breakeven'
}

export interface JournalFormValues {
  date: string
  direction: JournalEntry['direction']
  entryPrice: string
  exitPrice: string
  stopLoss: string
  takeProfit: string
  size: string
  notes: string
}

export type JournalFormErrors = Partial<Record<keyof JournalFormValues, string>>

/** Validates the form and returns either field errors or a draft ready to store. */
export function parseJournalForm(values: JournalFormValues): { errors: JournalFormErrors; draft: JournalDraft | null } {
  const errors: JournalFormErrors = {}
  const number = (key: 'entryPrice' | 'stopLoss' | 'takeProfit' | 'size', label: string) => {
    const parsed = Number(values[key])
    if (values[key].trim() === '' || !Number.isFinite(parsed) || parsed <= 0) errors[key] = `${label} must be a positive number.`
    return parsed
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date)) errors.date = 'Select a trade date.'
  const entryPrice = number('entryPrice', 'Entry price')
  const stopLoss = number('stopLoss', 'Stop loss')
  const takeProfit = number('takeProfit', 'Take profit')
  const size = number('size', 'Position size')

  let exitPrice: number | null = null
  if (values.exitPrice.trim() !== '') {
    exitPrice = Number(values.exitPrice)
    if (!Number.isFinite(exitPrice) || exitPrice <= 0) errors.exitPrice = 'Exit price must be a positive number, or empty for an open trade.'
  }

  const long = values.direction === 'LONG'
  if (!errors.entryPrice && !errors.stopLoss && (long ? stopLoss >= entryPrice : stopLoss <= entryPrice)) {
    errors.stopLoss = long ? 'For a long trade the stop must be below entry.' : 'For a short trade the stop must be above entry.'
  }
  if (!errors.entryPrice && !errors.takeProfit && (long ? takeProfit <= entryPrice : takeProfit >= entryPrice)) {
    errors.takeProfit = long ? 'For a long trade the target must be above entry.' : 'For a short trade the target must be below entry.'
  }

  if (Object.keys(errors).length > 0) return { errors, draft: null }
  return {
    errors,
    draft: {
      date: values.date, instrument: 'XAUUSD', direction: values.direction, entryPrice, exitPrice, stopLoss, takeProfit, size,
      notes: values.notes.trim(),
    },
  }
}
