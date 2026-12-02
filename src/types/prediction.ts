/** Wire types of the backend predictions API (`/api/v1/predictions`). */

export type PredictionClass = 'UP' | 'DOWN' | 'SIDEWAYS'
export type PredictionDecision = 'UP' | 'DOWN' | 'WAIT'

/**
 * What the frontend may show for the newest prediction.
 * VALID — from the newest completed candle · STALE — newer candles exist or data was old ·
 * DEMO — model trained on and applied to simulated data · NOT_GENERATED — nothing stored yet ·
 * MODEL_UNAVAILABLE — no usable model · INSUFFICIENT_DATA — not enough candles ·
 * SERVICE_UNAVAILABLE — the ML service did not answer.
 */
export type PredictionState =
  | 'VALID' | 'STALE' | 'DEMO' | 'NOT_GENERATED' | 'MODEL_UNAVAILABLE' | 'INSUFFICIENT_DATA' | 'SERVICE_UNAVAILABLE'

export interface PredictionOutcome {
  status: 'PENDING' | 'EVALUATED' | 'UNAVAILABLE'
  actualClass: PredictionClass | null
  actualReturn: number | null
  outcomePrice: number | null
  correct: boolean | null
  note: string | null
  evaluatedAt: string | null
}

export interface ModelPrediction {
  id: number
  symbol: string
  timeframe: string
  dataSource: string
  horizonCandles: number
  horizonMinutes: number
  predictionClass: PredictionClass
  decision: PredictionDecision
  decisionReasons: string[]
  probabilities: { up: number; down: number; sideways: number }
  referencePrice: number
  targetThresholdReturn: number
  modelVersion: string
  modelType: string
  featureSchemaVersion: string
  calibrationStatus: string
  calibrationQuality: 'ACCEPTABLE' | 'POOR'
  evaluationVerdict: string
  predictionStatus: 'VALID' | 'STALE' | 'DEMO'
  /** ISO-8601 instants. */
  predictionTimestamp: string
  marketDataTimestamp: string
  targetTimestamp: string
  outcome: PredictionOutcome
}

export interface LatestPredictionResponse {
  state: PredictionState
  message: string
  prediction: ModelPrediction | null
}

export interface PredictionHistoryResponse {
  dataSource: string
  summary: { total: number; evaluated: number; correct: number; hitRate: number | null; pending: number }
  count: number
  predictions: ModelPrediction[]
}

export interface ModelMetrics {
  rows: number
  accuracy: number
  balancedAccuracy: number | null
  macroPrecision: number
  macroRecall: number
  macroF1: number
  logLoss: number
  brierScore: number
  expectedCalibrationError: number
  perClass: Record<PredictionClass, { precision: number; recall: number; f1: number; support: number }>
  confusionMatrix: number[][]
}

interface SegmentInfo {
  rows: number
  start: string
  end: string
  classDistribution: Record<PredictionClass, number>
}

interface MetricSummary { mean: number; std: number; min: number; max: number }

/** Active model information as reported by the ML service. */
export interface ModelInfo {
  modelStatus: 'ACTIVE'
  modelVersion: string
  modelType: string
  modelLabel: string
  trainedAt: string
  dataSource: string
  isDemoData: boolean
  datasetVersion: string
  datasetRange: { start: string; end: string }
  datasetRows: number
  candleCount: number
  timeframe: string
  horizonCandles: number
  horizonMinutes: number
  featureSchemaVersion: string
  featureCount: number
  classDistribution: Record<PredictionClass, number>
  decisionThreshold: number
  target: { rule: string; threshold: string; referencePrice: string; futurePrice: string; overlap: string; thresholdAtrMultiple: number }
  split: { purgeRows: number; train: SegmentInfo; validation: SegmentInfo; test: SegmentInfo }
  metrics: { train: ModelMetrics; validation: ModelMetrics; test: ModelMetrics; testUncalibrated: ModelMetrics; majorityBaselineTest: ModelMetrics }
  calibration: { method: string; quality: 'ACCEPTABLE' | 'POOR'; testExpectedCalibrationError: number; maxAcceptableEce: number }
  walkForward: {
    method: string
    folds: number
    purgeRows: number
    probabilities: string
    summary: Record<'accuracy' | 'balancedAccuracy' | 'macroF1' | 'logLoss' | 'brierScore', MetricSummary>
    majoritySummary: Record<'accuracy' | 'balancedAccuracy' | 'macroF1' | 'logLoss' | 'brierScore', MetricSummary>
    stability?: { folds: number; foldsAboveChance: number; foldsWithLowerLogLossThanBaseline: number; worstFoldBalancedAccuracy: number }
    featureImportanceStability?: { folds: number; meanRankCorrelation: number; topFeaturesSharedByAllFolds: number; topFeaturesConsidered: number } | null
    foldResults: { fold: number; trainRows: number; evaluationStart: string; evaluationEnd: string; balancedAccuracy: number; logLoss: number; majorityBalancedAccuracy: number }[]
  }
  comparison: {
    modelType: string
    label: string
    calibration: string
    test: { accuracy: number; balancedAccuracy: number; macroF1: number; logLoss: number; brierScore: number; expectedCalibrationError: number }
    walkForwardMean: { balancedAccuracy: number; logLoss: number }
    verdict: string
  }[]
  evaluationVerdict: 'BEATS_BASELINE' | 'NO_SKILL_DEMONSTRATED'
  verdictReasons: string[]
  /** Block-bootstrap intervals on the test set. Absent on models trained before they were introduced. */
  testConfidenceIntervals?: {
    method: string
    confidence: number
    resamples: number
    blockRows: number
    intervals: Record<'accuracy' | 'balancedAccuracy' | 'logLoss' | 'logLossImprovement', { estimate: number; lower: number; upper: number }>
  }
  thresholdTable: { threshold: number; directionalCalls: number; coverage: number; precision: number | null }[]
  featureImportance: { feature: string; importance: number }[]
  featureImportanceKind: string
  features: { name: string; group: string; description: string }[]
  limitations: string[]
}

/** The model endpoint returns either model information or an explicit unavailable marker. */
export type ModelInfoResponse = ModelInfo | { modelStatus: 'UNAVAILABLE' | 'SERVICE_UNAVAILABLE'; message: string }
