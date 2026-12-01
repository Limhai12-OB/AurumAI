import { create } from 'zustand'
import { ApiError } from '@/services/http'
import { predictionApi } from '@/services/prediction-api'
import type { LatestPredictionResponse, ModelInfoResponse } from '@/types'

interface PredictionStoreState {
  phase: 'loading' | 'ready' | 'error'
  latest: LatestPredictionResponse | null
  model: ModelInfoResponse | null
  /** Set when the backend itself could not be reached; no prediction is shown in that case. */
  error: string | null
  generating: boolean
  load: () => Promise<void>
  generate: () => Promise<void>
}

const describe = (cause: unknown) => (cause instanceof ApiError ? cause.message : 'Predictions could not be loaded.')

export const usePredictionStore = create<PredictionStoreState>()((set, get) => ({
  phase: 'loading',
  latest: null,
  model: null,
  error: null,
  generating: false,

  load: async () => {
    try {
      set({ phase: 'ready', latest: await predictionApi.getLatest(), error: null })
    } catch (cause) {
      // Nothing is kept on screen that the backend can no longer vouch for.
      set({ phase: 'error', latest: null, error: describe(cause) })
      return
    }
    // Model information can take a few seconds when the ML service is down; it must not delay the prediction.
    try {
      set({ model: await predictionApi.getModel() })
    } catch {
      set({ model: null })
    }
  },

  generate: async () => {
    if (get().generating) return
    set({ generating: true })
    try {
      const latest = await predictionApi.generate()
      set({ phase: 'ready', latest, error: null })
      if (!get().model || get().model?.modelStatus !== 'ACTIVE') {
        set({ model: await predictionApi.getModel() })
      }
    } catch (cause) {
      set({ phase: 'error', latest: null, error: describe(cause) })
    } finally {
      set({ generating: false })
    }
  },
}))
