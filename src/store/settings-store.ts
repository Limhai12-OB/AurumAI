import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Settings, Theme, Timeframe } from '@/types'

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  defaultTimeframe: '1h',
  chart: { showVolume: true, showCrosshairLegend: true },
  dashboard: { showWatchlist: true, showMarketContext: true, showMarketStructure: true },
  risk: { accountBalance: 10_000, defaultRiskPercent: 1, preferredRiskReward: 2, basis: 'balance', sizing: 'fixed_fractional' },
}

interface SettingsState extends Settings {
  setTheme: (theme: Theme) => void
  setDefaultTimeframe: (timeframe: Timeframe) => void
  updateChart: (patch: Partial<Settings['chart']>) => void
  updateDashboard: (patch: Partial<Settings['dashboard']>) => void
  updateRisk: (patch: Partial<Settings['risk']>) => void
  reset: () => void
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      setTheme: (theme) => set({ theme }),
      setDefaultTimeframe: (defaultTimeframe) => set({ defaultTimeframe }),
      updateChart: (patch) => set((s) => ({ chart: { ...s.chart, ...patch } })),
      updateDashboard: (patch) => set((s) => ({ dashboard: { ...s.dashboard, ...patch } })),
      updateRisk: (patch) => set((s) => ({ risk: { ...s.risk, ...patch } })),
      reset: () => set(DEFAULT_SETTINGS),
    }),
    { name: 'aurumai.settings', version: 1 },
  ),
)
