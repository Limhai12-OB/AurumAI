/**
 * Predictions API client. The frontend only talks to the AurumAI backend, which is the sole
 * client of the ML service.
 */
import type { LatestPredictionResponse, ModelInfoResponse, PredictionHistoryResponse } from '@/types'
import { apiRequest } from './http'

export interface HistoryFilters {
  predictionClass?: string
  outcomeStatus?: string
  /** ISO dates (yyyy-mm-dd), interpreted as UTC days. */
  from?: string
  to?: string
}

export function historyQuery(filters: HistoryFilters, limit = 500): string {
  const params = new URLSearchParams({ limit: String(limit) })
  if (filters.predictionClass) params.set('predictionClass', filters.predictionClass)
  if (filters.outcomeStatus) params.set('outcomeStatus', filters.outcomeStatus)
  if (filters.from) params.set('from', `${filters.from}T00:00:00Z`)
  if (filters.to) params.set('to', `${filters.to}T23:59:59Z`)
  return params.toString()
}

export const predictionApi = {
  getLatest: () => apiRequest<LatestPredictionResponse>('/predictions/latest'),
  generate: () => apiRequest<LatestPredictionResponse>('/predictions/generate', { method: 'POST' }),
  getModel: () => apiRequest<ModelInfoResponse>('/predictions/model'),
  getHistory: (filters: HistoryFilters = {}) =>
    apiRequest<PredictionHistoryResponse>(`/predictions/history?${historyQuery(filters)}`),
}
