import type { JournalEntry } from '@/types'

const SEEDED_AT = Date.UTC(2025, 0, 16, 17, 30)

const entry = (
  n: number, date: string, direction: JournalEntry['direction'], entryPrice: number, exitPrice: number | null,
  stopLoss: number, takeProfit: number, size: number, notes: string,
): JournalEntry => ({
  id: `sample_${n}`, date, instrument: 'XAUUSD', direction, entryPrice, exitPrice, stopLoss, takeProfit, size, notes,
  sample: true, createdAt: SEEDED_AT - n * 86_400_000, updatedAt: SEEDED_AT - n * 86_400_000,
})

/** Sample journal entries shown on first run. Fictional trades for demonstration only. */
export function getSampleJournalEntries(): JournalEntry[] {
  return [
    entry(1, '2025-01-16', 'LONG', 2641.2, null, 2633.5, 2658.0, 0.2, 'Open position. Pullback into 1h EMA 20 during London; waiting on New York reaction.'),
    entry(2, '2025-01-14', 'LONG', 2618.4, 2633.9, 2610.0, 2635.0, 0.3, 'Breakout retest of prior range high. Exited just before target ahead of the close.'),
    entry(3, '2025-01-10', 'SHORT', 2629.8, 2636.1, 2636.0, 2612.0, 0.2, 'Faded resistance too early — stop hit. Lesson: wait for a rejection candle first.'),
    entry(4, '2025-01-08', 'LONG', 2598.6, 2611.3, 2591.0, 2612.0, 0.25, 'Trend-continuation entry after higher low on 4h. Clean move to target.'),
    entry(5, '2025-01-03', 'SHORT', 2607.5, 2596.2, 2614.0, 2594.0, 0.15, 'Lower high into session open. Took profit early as momentum faded.'),
    entry(6, '2024-12-27', 'LONG', 2579.9, 2574.4, 2574.5, 2592.0, 0.2, 'Thin holiday liquidity; stopped out on a wick. Avoid low-volume sessions.'),
  ]
}
