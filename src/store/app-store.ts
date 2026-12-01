import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Timeframe } from '@/types'
import { useSettingsStore } from './settings-store'

export type OverlayKey = 'ema20' | 'ema50' | 'ema200' | 'bollinger' | 'levels'

interface AppState {
  sidebarCollapsed: boolean
  /** Chart timeframe shared by the dashboard and analysis pages. */
  timeframe: Timeframe
  overlays: Record<OverlayKey, boolean>
  toggleSidebar: () => void
  setTimeframe: (timeframe: Timeframe) => void
  toggleOverlay: (key: OverlayKey) => void
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      timeframe: useSettingsStore.getState().defaultTimeframe,
      overlays: { ema20: true, ema50: true, ema200: false, bollinger: false, levels: false },
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setTimeframe: (timeframe) => set({ timeframe }),
      toggleOverlay: (key) => set((s) => ({ overlays: { ...s.overlays, [key]: !s.overlays[key] } })),
    }),
    {
      name: 'aurumai.app',
      version: 1,
      // The active timeframe is session state; it starts from the default in Settings.
      partialize: (s) => ({ sidebarCollapsed: s.sidebarCollapsed, overlays: s.overlays }),
    },
  ),
)
