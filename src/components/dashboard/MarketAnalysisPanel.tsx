import { Panel } from '@/components/shared/Panel'
import { SignalBadge, ToneBadge } from '@/components/shared/ToneBadge'
import { toneDot } from '@/lib/tone'
import { cn, formatUtcDateTime } from '@/lib/utils'
import { getMarketAnalysis } from '@/services/mock-analysis'
import { useMarketVersion } from '@/store/market-store'
import { usePredictionStore } from '@/store/prediction-store'
import { formatProbability, presentPredictionState } from '@/lib/prediction-status'

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <span className="eyebrow pt-0.5">{label}</span>
      <span className="min-w-0 text-right text-xs text-foreground">{children}</span>
    </div>
  )
}

export function MarketAnalysisPanel({ className }: { className?: string }) {
  useMarketVersion()
  const analysis = getMarketAnalysis()
  const { aligned, total } = analysis.agreement
  const latest = usePredictionStore((s) => s.latest)
  const prediction = latest?.prediction ?? null
  const predictionState = presentPredictionState(latest?.state ?? null)
  const predictionSummary = prediction
    ? `${predictionState.current ? predictionState.label : `${predictionState.label} — last stored prediction`}: ${prediction.predictionClass} at ${formatProbability(prediction.probabilities[prediction.predictionClass.toLowerCase() as 'up' | 'down' | 'sideways'])} over ${prediction.horizonMinutes / 60} h on 15m · decision ${prediction.decision}.`
    : `${predictionState.label}. No model prediction is available.`

  return (
    <Panel title="Market Analysis" tag="Rule-based · unvalidated" className={className} bodyClassName="flex flex-col p-0">
      <div className="divide-y px-3.5">
        <Row label="Market bias"><ToneBadge tone={analysis.bias} /></Row>
        <Row label="Trend">{analysis.trendLabel}</Row>
        <Row label="Volatility">{analysis.volatility}</Row>
        <Row label="Timeframe agreement">
          <span className="flex items-center justify-end gap-2">
            <span className="flex gap-0.5" aria-hidden>
              {Array.from({ length: total }, (_, i) => (
                <span key={i} className={cn('h-2.5 w-1.5 rounded-[1px]', i < aligned ? toneDot[analysis.bias] : 'bg-input')} />
              ))}
            </span>
            <span className="num">{aligned}/{total}</span>
          </span>
        </Row>
      </div>

      <div className="border-t px-3.5 py-3">
        <div className="eyebrow mb-2">Technical conditions</div>
        <ul className="space-y-1.5">
          {analysis.conditions.map((condition) => (
            <li key={condition.text} className="flex items-start gap-2 text-xs text-foreground">
              <span className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', toneDot[condition.tone])} aria-hidden />
              {condition.text}
            </li>
          ))}
        </ul>
      </div>

      <div className="border-t px-3.5 py-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="eyebrow">Signal assessment</span>
          <SignalBadge signal={analysis.signal} className="px-2.5 py-1 text-xs" />
        </div>
        <p className="text-xs leading-5 text-muted-foreground">{analysis.explanation}</p>
      </div>

      <div className="border-t px-3.5 py-3">
        <div className="eyebrow mb-1.5">Prediction summary</div>
        <p className="text-xs leading-5 text-foreground">{predictionSummary}</p>
      </div>

      <div className="mt-auto border-t px-3.5 py-2 text-[11px] text-muted-foreground">
        Rule-based demo read · not a market assessment · <span className="num">{formatUtcDateTime(analysis.asOf)}</span>
      </div>
    </Panel>
  )
}
