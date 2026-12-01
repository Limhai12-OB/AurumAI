import { BrainCircuit, Loader2, RefreshCw } from 'lucide-react'
import { EmptyState } from '@/components/shared/EmptyState'
import { Panel } from '@/components/shared/Panel'
import { Button } from '@/components/ui/button'
import { classTone, formatHorizon, formatProbability, presentPredictionState, predictionToneClass } from '@/lib/prediction-status'
import { cn, formatLocalDateTime, formatUtcDateTime } from '@/lib/utils'
import { usePredictionStore } from '@/store/prediction-store'
import type { ModelPrediction, PredictionClass } from '@/types'

const ROWS: { key: 'up' | 'down' | 'sideways'; label: PredictionClass }[] = [
  { key: 'up', label: 'UP' },
  { key: 'down', label: 'DOWN' },
  { key: 'sideways', label: 'SIDEWAYS' },
]

const utcSeconds = (iso: string) => Date.parse(iso) / 1000

function PredictionBody({ prediction, current }: { prediction: ModelPrediction; current: boolean }) {
  const meta = [
    { label: 'Horizon', value: formatHorizon(prediction.horizonCandles, prediction.horizonMinutes, prediction.timeframe) },
    { label: 'Model', value: prediction.modelVersion },
    { label: 'Calibration', value: `${prediction.calibrationStatus.replace('CALIBRATED_', '').toLowerCase()} · ${prediction.calibrationQuality.toLowerCase()}` },
    { label: 'Status', value: prediction.predictionStatus },
    { label: 'Market data to', value: formatUtcDateTime(utcSeconds(prediction.marketDataTimestamp)) },
    { label: 'Predicted at', value: formatLocalDateTime(Date.parse(prediction.predictionTimestamp)) },
  ]
  return (
    <div className={cn('flex flex-1 flex-col gap-4', !current && 'opacity-70')}>
      <div className="space-y-3">
        {ROWS.map(({ key, label }) => {
          const value = prediction.probabilities[key]
          const leading = prediction.predictionClass === label
          return (
            <div key={key}>
              <div className="mb-1.5 flex items-baseline justify-between">
                <span className={cn('num text-[11px] font-medium tracking-wide', leading ? classTone[label].text : 'text-muted-foreground')}>{label}</span>
                <span className={cn('num text-sm font-medium', leading ? 'text-foreground' : 'text-muted-foreground')}>{formatProbability(value)}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${label} ${formatProbability(value)}`}>
                <div className={cn('h-full rounded-full', classTone[label].bar, !leading && 'opacity-55')} style={{ width: `${value * 100}%` }} />
              </div>
            </div>
          )
        })}
      </div>

      <div className="rounded-md border bg-background px-3 py-2.5">
        <div className="flex items-center justify-between gap-3">
          <span className="eyebrow">Most likely class</span>
          <span className={cn('num text-xs font-semibold', classTone[prediction.predictionClass].text)}>{prediction.predictionClass}</span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-3">
          <span className="eyebrow">Decision</span>
          <span className={cn('num text-xs font-semibold', prediction.decision === 'WAIT' ? 'text-primary' : classTone[prediction.decision].text)}>
            {prediction.decision}
          </span>
        </div>
        {prediction.decisionReasons.length > 0 && (
          <ul className="mt-2 space-y-1 border-t pt-2">
            {prediction.decisionReasons.map((reason) => (
              <li key={reason} className="text-[11px] leading-4 text-muted-foreground">{reason}</li>
            ))}
          </ul>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {meta.map(({ label, value }) => (
          <div key={label} className="min-w-0">
            <dt className="eyebrow">{label}</dt>
            <dd className="num mt-1 truncate text-xs text-foreground" title={value}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** Newest model prediction from the backend. Shows an explicit state — never a placeholder forecast. */
export function PredictionPanel({ className }: { className?: string }) {
  const { phase, latest, error, generating, generate } = usePredictionStore()
  const view = presentPredictionState(phase === 'error' ? null : (latest?.state ?? null))
  const prediction = latest?.prediction ?? null

  return (
    <Panel
      title="Model Prediction"
      className={className}
      bodyClassName="flex flex-col gap-3.5"
      actions={
        <>
          {phase !== 'loading' && (
            <span className={cn('rounded-sm border px-1.5 py-0.5 text-[10px] font-medium uppercase leading-4 tracking-wider', predictionToneClass[view.tone])}>
              {view.label}
            </span>
          )}
          <Button variant="ghost" size="icon-sm" onClick={() => void generate()} disabled={generating || phase === 'loading'}
            aria-label="Generate prediction" title="Generate a prediction for the newest completed 15m candle">
            {generating ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
          </Button>
        </>
      }
    >
      {phase === 'loading' ? (
        <div className="space-y-3" role="status" aria-label="Loading prediction">
          {[70, 45, 55].map((width, i) => <div key={i} className="h-4 animate-pulse rounded-sm bg-muted" style={{ width: `${width}%` }} />)}
        </div>
      ) : (
        <>
          <p className="text-[11px] leading-4 text-muted-foreground">
            {phase === 'error' ? error : latest?.message}
            {prediction && !view.current && ' The last stored prediction is shown below for reference only.'}
          </p>
          {prediction ? (
            <PredictionBody prediction={prediction} current={view.current} />
          ) : (
            <EmptyState
              icon={BrainCircuit}
              title={view.label}
              description="No model output is shown, because there is none to show. Nothing is substituted for it."
              className="flex-1 py-6"
              action={
                <Button variant="outline" size="sm" onClick={() => void generate()} disabled={generating}>
                  {generating ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />} Try to generate
                </Button>
              }
            />
          )}
          <p className="mt-auto text-[11px] leading-4 text-muted-foreground">
            A probability forecast of a volatility-scaled move over the horizon — not a trade recommendation.
          </p>
        </>
      )}
    </Panel>
  )
}
