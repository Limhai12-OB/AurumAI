import type { Timeframe } from './market'

export type PredictionDirection = 'UP' | 'DOWN' | 'SIDEWAYS'
export type PredictionOutcome = 'correct' | 'incorrect' | 'pending'

export interface PredictionProbabilities {
  up: number
  down: number
  sideways: number
}

export interface Prediction {
  timeframe: Timeframe
  probabilities: PredictionProbabilities
  direction: PredictionDirection
  horizon: string
  model: string
  status: 'Simulation'
  timestamp: number
}

export interface PredictionRecord {
  id: string
  timestamp: number
  timeframe: Timeframe
  direction: PredictionDirection
  probabilities: PredictionProbabilities
  /** Probability of the predicted direction, 0–100. */
  confidence: number
  horizon: string
  modelVersion: string
  outcome: PredictionOutcome
  actual: PredictionDirection | null
}
