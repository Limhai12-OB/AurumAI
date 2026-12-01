import { AiAnalysisCard } from '@/components/dashboard/AiAnalysisCard'
import { IndicatorPanel } from '@/components/dashboard/IndicatorPanel'
import { MarketAnalysisPanel } from '@/components/dashboard/MarketAnalysisPanel'
import { MarketStructurePanel } from '@/components/dashboard/MarketStructurePanel'
import { MultiTimeframePanel } from '@/components/dashboard/MultiTimeframePanel'
import { PredictionPanel } from '@/components/dashboard/PredictionPanel'
import { TradingChart } from '@/components/dashboard/TradingChart'
import { MarketDataGate } from '@/components/shared/MarketDataGate'
import { OscillatorPanel } from '@/features/analysis/OscillatorPanel'
import { useAppStore } from '@/store/app-store'

function MarketAnalysisContent() {
  const timeframe = useAppStore((s) => s.timeframe)

  return (
    <div className="space-y-3 xl:space-y-4">
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-4">
        <TradingChart heightClassName="h-[460px] lg:h-auto lg:min-h-[600px]" />
        <MarketAnalysisPanel />
      </div>

      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] xl:gap-4">
        <OscillatorPanel timeframe={timeframe} />
        <IndicatorPanel timeframe={timeframe} columns={2} />
      </div>

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 xl:gap-4">
        <MultiTimeframePanel />
        <MarketStructurePanel />
        <PredictionPanel timeframe={timeframe} className="md:col-span-2 lg:col-span-1" />
      </div>

      <AiAnalysisCard timeframe={timeframe} showHistory />
    </div>
  )
}

export default function MarketAnalysisPage() {
  return (
    <MarketDataGate>
      <MarketAnalysisContent />
    </MarketDataGate>
  )
}
