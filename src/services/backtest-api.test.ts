import { describe, expect, it } from 'vitest'
import type { BacktestStrategy } from '@/types'
import { buildBacktestRequest, type BacktestForm } from './backtest-api'

const ema: BacktestStrategy = {
  id: 'ema_cross', name: 'EMA Crossover', description: '', usesModel: false, timeframes: ['5m', '15m', '1h', '4h', '1d'],
  parameters: [
    { key: 'fast', label: 'Fast EMA period', defaultValue: 20, min: 2, max: 200, step: 1 },
    { key: 'slow', label: 'Slow EMA period', defaultValue: 50, min: 5, max: 400, step: 1 },
  ],
}
const model: BacktestStrategy = { ...ema, id: 'model', name: 'Model predictions', usesModel: true, timeframes: ['15m'], parameters: [] }

const form: BacktestForm = {
  strategyId: 'ema_cross', timeframe: '1D', from: '2024-03-01', to: '2024-09-01', startingBalance: '10000', riskPercent: '1',
  stopAtrMultiple: '1.5', rewardRisk: '2', spread: '0.30', slippage: '0.05', direction: 'both', parameters: { fast: '20', slow: '50' },
}

describe('buildBacktestRequest', () => {
  it('builds the request with UTC day bounds, the backend timeframe id and numeric values', () => {
    const { body, error } = buildBacktestRequest(form, ema)
    expect(error).toBeNull()
    expect(body).toEqual({
      strategyId: 'ema_cross', timeframe: '1d', from: '2024-03-01T00:00:00.000Z', to: '2024-09-01T23:59:59.000Z',
      startingBalance: 10000, riskPercent: 1, stopAtrMultiple: 1.5, rewardRisk: 2, spread: 0.3, slippage: 0.05,
      direction: 'both', parameters: { fast: 20, slow: 50 },
    })
  })

  it('reports the first problem instead of sending an invalid request', () => {
    const problem = (patch: Partial<BacktestForm>, strategy: BacktestStrategy | undefined = ema) => buildBacktestRequest({ ...form, ...patch }, strategy)
    expect(buildBacktestRequest(form, undefined).error).toBe('Select a strategy.')
    expect(problem({ to: '2024-01-01' }).error).toContain('after the start date')
    expect(problem({ from: '2015-01-01' }).error).toContain('five years')
    expect(problem({ riskPercent: '25' }).error).toContain('Risk per trade')
    expect(problem({ spread: '' }).error).toContain('Spread')
    expect(problem({ parameters: { fast: '60', slow: '50' } }).error).toContain('smaller')
    expect(problem({ parameters: { fast: '20', slow: '9999' } }).error).toContain('Slow EMA period')
    expect(problem({ timeframe: '1h' }, model).error).toContain('15m only')
    for (const result of [problem({ riskPercent: '25' }), problem({ to: '2024-01-01' })]) expect(result.body).toBeNull()
  })
})
