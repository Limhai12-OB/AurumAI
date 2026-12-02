/** Backtests API client. Simulations run in the backend's engine on stored candles. */
import type { BacktestRequestBody, BacktestResult, BacktestRunSummary, BacktestStrategy, WalkForwardResponse } from '@/types'
import { apiRequest } from './http'

export interface BacktestForm {
  strategyId: string
  timeframe: string
  /** ISO dates (yyyy-mm-dd), interpreted as UTC days. */
  from: string
  to: string
  startingBalance: string
  riskPercent: string
  stopAtrMultiple: string
  rewardRisk: string
  spread: string
  slippage: string
  direction: BacktestRequestBody['direction']
  parameters: Record<string, string>
}

const FIELD_RULES: { key: keyof BacktestForm; label: string; min: number; max: number }[] = [
  { key: 'startingBalance', label: 'Starting balance', min: 100, max: 1e9 },
  { key: 'riskPercent', label: 'Risk per trade', min: 0.1, max: 10 },
  { key: 'stopAtrMultiple', label: 'Stop distance', min: 0.25, max: 10 },
  { key: 'rewardRisk', label: 'Target', min: 0.25, max: 10 },
  { key: 'spread', label: 'Spread', min: 0, max: 20 },
  { key: 'slippage', label: 'Slippage', min: 0, max: 20 },
]

/** Validates the form against the engine's limits. Returns the request body or the first problem. */
export function buildBacktestRequest(form: BacktestForm, strategy: BacktestStrategy | undefined): { body: BacktestRequestBody | null; error: string | null } {
  const fail = (error: string) => ({ body: null, error })
  if (!strategy) return fail('Select a strategy.')
  if (!strategy.timeframes.includes(form.timeframe.toLowerCase())) {
    return fail(`${strategy.name} runs on ${strategy.timeframes.join(', ')} only.`)
  }
  const from = Date.parse(`${form.from}T00:00:00Z`)
  const to = Date.parse(`${form.to}T23:59:59Z`)
  if (Number.isNaN(from) || Number.isNaN(to)) return fail('Select a start and end date.')
  if (to <= from) return fail('The end date must be after the start date.')
  if (to - from > 5 * 366 * 86_400_000) return fail('The range may not exceed five years.')

  const numbers = {} as Record<string, number>
  for (const rule of FIELD_RULES) {
    const text = String(form[rule.key]).trim()
    const value = Number(text)
    if (text === '' || !Number.isFinite(value) || value < rule.min || value > rule.max) {
      return fail(`${rule.label} must be between ${rule.min} and ${rule.max.toLocaleString('en-US')}.`)
    }
    numbers[rule.key] = value
  }
  const parameters: Record<string, number> = {}
  for (const p of strategy.parameters) {
    const text = (form.parameters[p.key] ?? '').trim()
    const value = Number(text)
    if (text === '' || !Number.isFinite(value) || value < p.min || value > p.max) {
      return fail(`${p.label} must be between ${p.min} and ${p.max}.`)
    }
    parameters[p.key] = value
  }
  if (strategy.id === 'ema_cross' && parameters.fast >= parameters.slow) {
    return fail('Fast EMA period must be smaller than the slow EMA period.')
  }
  return {
    error: null,
    body: {
      strategyId: strategy.id,
      timeframe: form.timeframe.toLowerCase(),
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      startingBalance: numbers.startingBalance,
      riskPercent: numbers.riskPercent,
      stopAtrMultiple: numbers.stopAtrMultiple,
      rewardRisk: numbers.rewardRisk,
      spread: numbers.spread,
      slippage: numbers.slippage,
      direction: form.direction,
      parameters,
    },
  }
}

export const backtestApi = {
  getStrategies: () => apiRequest<{ strategies: BacktestStrategy[] }>('/backtests/strategies'),
  run: (body: BacktestRequestBody) =>
    apiRequest<BacktestResult>('/backtests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  getRecent: () => apiRequest<BacktestRunSummary[]>('/backtests?limit=10'),
  get: (id: number) => apiRequest<BacktestResult>(`/backtests/${id}`),
  getWalkForward: () => apiRequest<WalkForwardResponse>('/backtests/walk-forward'),
}
