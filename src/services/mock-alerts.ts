import type { Alert } from '@/types'

const SEEDED_AT = Date.UTC(2025, 0, 16, 17, 30)
const HOUR = 3_600_000

/** Sample alerts shown on first run. Nothing monitors the market in Phase 1. */
export function getSampleAlerts(): Alert[] {
  return [
    {
      id: 'sample_alert_1', name: 'Range high break', type: 'price', status: 'active', sample: true,
      price: { operator: 'crosses_above', price: 2665 }, indicator: null,
      note: 'Watch for continuation above the recent range.', createdAt: SEEDED_AT - 5 * HOUR,
    },
    {
      id: 'sample_alert_2', name: 'Support retest', type: 'price', status: 'active', sample: true,
      price: { operator: 'crosses_below', price: 2630 }, indicator: null,
      note: '', createdAt: SEEDED_AT - 26 * HOUR,
    },
    {
      id: 'sample_alert_3', name: 'RSI overbought', type: 'indicator', status: 'triggered', sample: true,
      price: null, indicator: { indicator: 'RSI (14)', operator: 'above', value: 70 },
      note: 'Sample of a triggered state.', createdAt: SEEDED_AT - 50 * HOUR,
    },
    {
      id: 'sample_alert_4', name: 'EMA bearish cross', type: 'indicator', status: 'paused', sample: true,
      price: null, indicator: { indicator: 'EMA 20/50', operator: 'bearish cross', value: null },
      note: '', createdAt: SEEDED_AT - 97 * HOUR,
    },
  ]
}
