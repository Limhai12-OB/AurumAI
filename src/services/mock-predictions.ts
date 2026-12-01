/**
 * Simulated predictions. Probabilities come from a simple rule-based score on
 * the loaded candles (current prediction) or a seeded generator (history).
 * There is no trained model behind any of these numbers, and feeding the rule
 * real candles does not make its output a validated forecast.
 */
import { createRandom } from '@/lib/prng'
import type { Prediction, PredictionDirection, PredictionProbabilities, PredictionRecord, Timeframe } from '@/types'
import { TIMEFRAMES } from '@/types'
import { getDataAsOf, getTimeframeAnalysis } from './market-data'

/** Fixed end of the seeded demo prediction log. It is unrelated to the market data on screen. */
const DEMO_LOG_END = Date.UTC(2025, 0, 16, 17, 30) / 1000

export const DEMO_MODEL_LABEL = 'Demo Model'
export const DEMO_MODEL_VERSION = 'demo-0.2'
const HORIZON_CANDLES = 15

function dominant(p: PredictionProbabilities): PredictionDirection {
  if (p.up >= p.down && p.up >= p.sideways) return 'UP'
  return p.down >= p.sideways ? 'DOWN' : 'SIDEWAYS'
}

function normalise(up: number, down: number, sideways: number): PredictionProbabilities {
  const total = up + down + sideways
  const upPct = Math.round((up / total) * 100)
  const downPct = Math.round((down / total) * 100)
  return { up: upPct, down: downPct, sideways: 100 - upPct - downPct }
}

/** Illustrative probabilities for the next candles on a timeframe. */
export function getCurrentPrediction(timeframe: Timeframe): Prediction {
  const analysis = getTimeframeAnalysis(timeframe)
  const tilt = analysis.score * 0.12
  // Sideways gains weight when momentum is weak and when the directional score is small.
  const base = analysis.momentum === 'weak' ? 0.3 : analysis.momentum === 'moderate' ? 0.22 : 0.16
  const sideways = base + (1 - Math.abs(analysis.score) / 2) * 0.2
  const probabilities = normalise(Math.max(0.08, 0.4 + tilt), Math.max(0.08, 0.4 - tilt), sideways)
  return {
    timeframe,
    probabilities,
    direction: dominant(probabilities),
    horizon: `Next ${HORIZON_CANDLES} candles`,
    model: DEMO_MODEL_LABEL,
    status: 'Simulation',
    timestamp: getDataAsOf(),
  }
}

let historyCache: PredictionRecord[] | null = null

/** Seeded mock prediction log, newest first. */
export function getPredictionHistory(): PredictionRecord[] {
  if (historyCache) return historyCache
  const random = createRandom(90_417)
  const directions: PredictionDirection[] = ['UP', 'DOWN', 'SIDEWAYS']
  const records: PredictionRecord[] = []
  let timestamp = DEMO_LOG_END - 1800

  for (let i = 0; i < 84; i++) {
    const direction = random.next() < 0.46 ? 'UP' : random.next() < 0.62 ? 'DOWN' : 'SIDEWAYS'
    const confidence = random.int(41, 72)
    const remainder = 100 - confidence
    const second = Math.round(remainder * random.range(0.35, 0.65))
    const [a, b] = directions.filter((d) => d !== direction)
    const byDirection = { [direction]: confidence, [a]: second, [b]: remainder - second } as Record<PredictionDirection, number>

    let outcome: PredictionRecord['outcome'] = 'pending'
    let actual: PredictionDirection | null = null
    if (i >= 5) {
      // Hit rate loosely tracks stated confidence so the demo metrics look coherent.
      const hit = random.next() < confidence / 100 - 0.05
      outcome = hit ? 'correct' : 'incorrect'
      actual = hit ? direction : random.pick([a, b])
    }

    records.push({
      id: `pred_${String(84 - i).padStart(3, '0')}`,
      timestamp,
      timeframe: random.pick(TIMEFRAMES),
      direction,
      probabilities: { up: byDirection.UP, down: byDirection.DOWN, sideways: byDirection.SIDEWAYS },
      confidence,
      horizon: `Next ${HORIZON_CANDLES} candles`,
      modelVersion: i < 40 ? DEMO_MODEL_VERSION : 'demo-0.1',
      outcome,
      actual,
    })

    // Step back 2–9 hours, skipping weekends.
    timestamp -= random.int(2, 9) * 3600
    while ([0, 6].includes(new Date(timestamp * 1000).getUTCDay())) timestamp -= 86_400
  }
  historyCache = records
  return records
}

export interface PredictionStats {
  total: number
  resolved: number
  correct: number
  /** Percent of resolved predictions that were correct; null when none are resolved. */
  accuracy: number | null
  averageConfidence: number | null
}

export function summarisePredictions(records: PredictionRecord[]): PredictionStats {
  const resolved = records.filter((r) => r.outcome !== 'pending')
  const correct = resolved.filter((r) => r.outcome === 'correct').length
  return {
    total: records.length,
    resolved: resolved.length,
    correct,
    accuracy: resolved.length ? (correct / resolved.length) * 100 : null,
    averageConfidence: records.length ? records.reduce((sum, r) => sum + r.confidence, 0) / records.length : null,
  }
}
