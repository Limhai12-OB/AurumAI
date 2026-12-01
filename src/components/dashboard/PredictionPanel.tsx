import { Panel } from '@/components/shared/Panel'
import { cn, formatUtcDateTime } from '@/lib/utils'
import { getCurrentPrediction } from '@/services/mock-predictions'
import { useMarketVersion } from '@/store/market-store'
import type { PredictionDirection, Timeframe } from '@/types'

const OUTCOMES: { key: 'up' | 'down' | 'sideways'; label: PredictionDirection; bar: string; text: string }[] = [
  { key: 'up', label: 'UP', bar: 'bg-bull', text: 'text-bull' },
  { key: 'down', label: 'DOWN', bar: 'bg-bear', text: 'text-bear' },
  { key: 'sideways', label: 'SIDEWAYS', bar: 'bg-neutral', text: 'text-neutral' },
]

export function PredictionPanel({ timeframe, className }: { timeframe: Timeframe; className?: string }) {
  useMarketVersion()
  const prediction = getCurrentPrediction(timeframe)
  const meta = [
    { label: 'Model', value: prediction.model },
    { label: 'Horizon', value: prediction.horizon },
    { label: 'Status', value: prediction.status },
    { label: 'Timestamp', value: formatUtcDateTime(prediction.timestamp) },
  ]

  return (
    <Panel
      title="Prediction"
      tag="Mock probabilities"
      className={className}
      bodyClassName="flex flex-col gap-4"
      actions={<span className="num text-[11px] text-muted-foreground">{timeframe}</span>}
    >
      <div className="space-y-3">
        {OUTCOMES.map(({ key, label, bar, text }) => {
          const value = prediction.probabilities[key]
          const leading = prediction.direction === label
          return (
            <div key={key}>
              <div className="mb-1.5 flex items-baseline justify-between">
                <span className={cn('num text-[11px] font-medium tracking-wide', leading ? text : 'text-muted-foreground')}>{label}</span>
                <span className={cn('num text-sm font-medium', leading ? 'text-foreground' : 'text-muted-foreground')}>{value}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${label} ${value} percent`}>
                <div className={cn('h-full rounded-full transition-[width] duration-300', bar, !leading && 'opacity-55')} style={{ width: `${value}%` }} />
              </div>
            </div>
          )
        })}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-3.5">
        {meta.map(({ label, value }) => (
          <div key={label} className="min-w-0">
            <dt className="eyebrow">{label}</dt>
            <dd className="num mt-1 truncate text-xs text-foreground">{value}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-auto text-[11px] leading-4 text-muted-foreground">
        Illustrative values from a rule-based demo — not the output of a trained model.
      </p>
    </Panel>
  )
}
