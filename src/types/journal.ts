export type TradeDirection = 'LONG' | 'SHORT'

export interface JournalEntry {
  id: string
  /** ISO date, yyyy-mm-dd. */
  date: string
  instrument: 'XAUUSD'
  direction: TradeDirection
  entryPrice: number
  /** Null while the trade is still open. */
  exitPrice: number | null
  stopLoss: number
  takeProfit: number
  /** Position size in lots (1 lot = 100 oz). */
  size: number
  notes: string
  /** True for entries seeded from the demo dataset. */
  sample?: boolean
  createdAt: number
  updatedAt: number
}

export type JournalDraft = Omit<JournalEntry, 'id' | 'createdAt' | 'updatedAt' | 'sample'>
