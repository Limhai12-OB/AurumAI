import { describe, expect, it } from 'vitest'
import { historyQuery } from '@/services/prediction-api'
import { formatHorizon, formatProbability, presentPredictionState } from './prediction-status'

describe('presentPredictionState', () => {
  it('presents only a valid prediction as current model output', () => {
    expect(presentPredictionState('VALID')).toEqual({ label: 'Model prediction', tone: 'ok', current: true })
  })

  it('keeps demo, stale and unavailable states visibly distinct', () => {
    expect(presentPredictionState('DEMO')).toMatchObject({ label: 'Demo model', tone: 'demo' })
    expect(presentPredictionState('STALE')).toMatchObject({ label: 'Stale', current: false })
    expect(presentPredictionState('NOT_GENERATED')).toMatchObject({ label: 'Not generated', current: false })
    expect(presentPredictionState('MODEL_UNAVAILABLE')).toMatchObject({ label: 'Model unavailable', tone: 'error' })
    expect(presentPredictionState('INSUFFICIENT_DATA')).toMatchObject({ label: 'Insufficient data' })
    expect(presentPredictionState('SERVICE_UNAVAILABLE')).toMatchObject({ label: 'ML service unavailable', tone: 'error' })
    expect(presentPredictionState(null)).toMatchObject({ label: 'Unavailable', current: false })
  })

  it('never uses the positive tone for anything but a valid prediction', () => {
    const states = ['STALE', 'DEMO', 'NOT_GENERATED', 'MODEL_UNAVAILABLE', 'INSUFFICIENT_DATA', 'SERVICE_UNAVAILABLE'] as const
    for (const state of states) expect(presentPredictionState(state).tone).not.toBe('ok')
  })
})

describe('formatting', () => {
  it('states the horizon explicitly', () => {
    expect(formatHorizon(12, 180, '15m')).toBe('12 × 15m (3 h)')
    expect(formatHorizon(6, 90, '15m')).toBe('6 × 15m (1.5 h)')
    expect(formatProbability(0.4261527)).toBe('42.6%')
  })

  it('builds history queries with UTC day bounds and only the filters that are set', () => {
    expect(historyQuery({})).toBe('limit=500')
    const query = new URLSearchParams(historyQuery({ predictionClass: 'UP', outcomeStatus: 'EVALUATED', from: '2025-01-01', to: '2025-01-31' }, 50))
    expect(Object.fromEntries(query)).toEqual({
      limit: '50', predictionClass: 'UP', outcomeStatus: 'EVALUATED', from: '2025-01-01T00:00:00Z', to: '2025-01-31T23:59:59Z',
    })
  })
})
