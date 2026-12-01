import { AiAnalysisCard } from '@/components/dashboard/AiAnalysisCard'
import { IndicatorPanel } from '@/components/dashboard/IndicatorPanel'
import { MarketAnalysisPanel } from '@/components/dashboard/MarketAnalysisPanel'
import { MarketContextPanel } from '@/components/dashboard/MarketContextPanel'
import { MarketOverview } from '@/components/dashboard/MarketOverview'
import { MarketStructurePanel } from '@/components/dashboard/MarketStructurePanel'
import { MultiTimeframePanel } from '@/components/dashboard/MultiTimeframePanel'
import { PredictionPanel } from '@/components/dashboard/PredictionPanel'
import { TradeScenarioPanel } from '@/components/dashboard/TradeScenarioPanel'
import { TradingChart } from '@/components/dashboard/TradingChart'
import { WatchlistPanel } from '@/components/dashboard/WatchlistPanel'
import { MarketDataGate } from '@/components/shared/MarketDataGate'
import { useAppStore } from '@/store/app-store'
import { useSettingsStore } from '@/store/settings-store'

function DashboardContent() {
  const timeframe = useAppStore((s) => s.timeframe)
  const { showWatchlist, showMarketContext, showMarketStructure } = useSettingsStore((s) => s.dashboard)

  return (
    <div className="space-y-3 xl:space-y-4">
      <MarketOverview />

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-4">
        <TradingChart />
        <MarketAnalysisPanel />
      </div>

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 xl:gap-4">
        <PredictionPanel timeframe={timeframe} />
        <MultiTimeframePanel />
        <TradeScenarioPanel className="md:col-span-2 lg:col-span-1" />
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-4">
        <AiAnalysisCard timeframe={timeframe} />
        <IndicatorPanel timeframe={timeframe} />
      </div>

      {(showMarketStructure || showMarketContext || showWatchlist) && (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 xl:gap-4">
          {showMarketStructure && <MarketStructurePanel />}
          {showMarketContext && <MarketContextPanel />}
          {showWatchlist && <WatchlistPanel />}
        </div>
      )}
    </div>
  )
}

export function DashboardPage() {
  return (
    <MarketDataGate>
      <DashboardContent />
    </MarketDataGate>
  )
}
