import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { generateMockAnalysis } from '@/services/mock-analysis'
import type { AiAnalysis, Timeframe } from '@/types'

const HISTORY_LIMIT = 20

interface AnalysisState {
  status: 'idle' | 'loading' | 'error'
  error: string | null
  current: AiAnalysis | null
  history: AiAnalysis[]
  generate: (timeframe: Timeframe) => Promise<void>
  show: (id: string) => void
  clearHistory: () => void
}

export const useAnalysisStore = create<AnalysisState>()(
  persist(
    (set, get) => ({
      status: 'idle',
      error: null,
      current: null,
      history: [],
      generate: async (timeframe) => {
        if (get().status === 'loading') return
        set({ status: 'loading', error: null })
        try {
          const analysis = await generateMockAnalysis(timeframe)
          set((s) => ({ status: 'idle', current: analysis, history: [analysis, ...s.history].slice(0, HISTORY_LIMIT) }))
        } catch (cause) {
          set({ status: 'error', error: cause instanceof Error ? cause.message : 'The mock analysis could not be generated.' })
        }
      },
      show: (id) => {
        const match = get().history.find((a) => a.id === id)
        if (match) set({ current: match })
      },
      clearHistory: () => set({ history: [], current: null }),
    }),
    { name: 'aurumai.analysis', version: 1, partialize: (s) => ({ current: s.current, history: s.history }) },
  ),
)
