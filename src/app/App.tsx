import { useEffect } from 'react'
import { RouterProvider } from 'react-router'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useMarketStore } from '@/store/market-store'
import { usePredictionStore } from '@/store/prediction-store'
import { useSettingsStore } from '@/store/settings-store'
import { router } from './router'

export function App() {
  const theme = useSettingsStore((s) => s.theme)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
  }, [theme])

  // Load market data from the backend once, then re-read it periodically. In live mode this
  // only re-fetches what the backend has already collected; it never calls the provider.
  const load = useMarketStore((s) => s.load)
  const pollSeconds = useMarketStore((s) =>
    s.status?.mode === 'LIVE' ? Math.max(60, Math.min(s.status.refreshIntervalSeconds, 300)) : s.status ? null : 30,
  )
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    if (pollSeconds === null) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load({ silent: true })
    }, pollSeconds * 1000)
    return () => clearInterval(timer)
  }, [load, pollSeconds])

  // Predictions are re-read whenever a new market dataset arrives (and once at start-up).
  const marketVersion = useMarketStore((s) => s.version)
  const loadPredictions = usePredictionStore((s) => s.load)
  useEffect(() => {
    void loadPredictions()
  }, [loadPredictions, marketVersion])

  return (
    <TooltipProvider delayDuration={200}>
      <RouterProvider router={router} />
    </TooltipProvider>
  )
}
