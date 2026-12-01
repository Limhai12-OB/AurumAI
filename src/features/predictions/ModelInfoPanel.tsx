import { Panel } from '@/components/shared/Panel'
import { formatHorizon } from '@/lib/prediction-status'
import { cn, formatLocalDateTime, formatUtcDate } from '@/lib/utils'
import type { ModelInfo } from '@/types'

const utcSeconds = (iso: string) => Date.parse(iso) / 1000

/** Identity and provenance of the active model. */
export function ModelInfoPanel({ model, className }: { model: ModelInfo; className?: string }) {
  const beats = model.evaluationVerdict === 'BEATS_BASELINE'
  const total = Object.values(model.classDistribution).reduce((sum, n) => sum + n, 0)
  const rows = [
    { label: 'Model type', value: model.modelLabel },
    { label: 'Version', value: model.modelVersion },
    { label: 'Trained', value: formatLocalDateTime(Date.parse(model.trainedAt)) },
    { label: 'Training data', value: model.isDemoData ? 'Demo dataset (simulated)' : model.dataSource },
    { label: 'Dataset range', value: `${formatUtcDate(utcSeconds(model.datasetRange.start))} – ${formatUtcDate(utcSeconds(model.datasetRange.end))}` },
    { label: 'Dataset', value: `${model.datasetRows.toLocaleString('en-US')} rows · v ${model.datasetVersion}` },
    { label: 'Timeframe', value: model.timeframe },
    { label: 'Horizon', value: formatHorizon(model.horizonCandles, model.horizonMinutes, model.timeframe) },
    { label: 'Features', value: `${model.featureCount} · schema ${model.featureSchemaVersion}` },
    { label: 'Calibration', value: `${model.calibration.method} · ${model.calibration.quality.toLowerCase()}` },
  ]
  return (
    <Panel title="Model Information" tag={model.isDemoData ? 'Trained on demo data' : model.dataSource} className={className} bodyClassName="flex flex-col gap-3.5">
      {model.isDemoData && (
        <p className="rounded-md border border-primary/30 bg-primary/[0.06] px-3 py-2 text-[11px] leading-4 text-foreground">
          This model was trained on the simulated demo dataset. Its metrics show that the pipeline works; they say nothing
          about real XAUUSD.
        </p>
      )}
      <dl className="divide-y rounded-md border">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-4 px-3 py-1.5">
            <dt className="eyebrow shrink-0">{row.label}</dt>
            <dd className="num min-w-0 truncate text-right text-xs text-foreground" title={row.value}>{row.value}</dd>
          </div>
        ))}
      </dl>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="eyebrow">Validation status</span>
          <span className={cn('rounded-sm border px-1.5 py-0.5 text-[11px] font-medium', beats && !model.isDemoData ? 'border-bull/30 bg-bull/10 text-bull' : 'border-primary/30 bg-primary/10 text-primary')}>
            {beats ? (model.isDemoData ? 'Beats baseline on demo data only' : 'Beats baseline') : 'No skill demonstrated'}
          </span>
        </div>
        <ul className="space-y-1">
          {model.verdictReasons.map((reason) => (
            <li key={reason} className="text-[11px] leading-4 text-muted-foreground">{reason}</li>
          ))}
        </ul>
      </div>

      <div>
        <div className="eyebrow mb-1.5">Target definition</div>
        <p className="text-[11px] leading-4 text-muted-foreground">{model.target.rule}.</p>
        <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
          Threshold: {model.target.threshold} (multiple {model.target.thresholdAtrMultiple}). Reference: {model.target.referencePrice.toLowerCase()}.
        </p>
        <div className="mt-2 flex h-1.5 overflow-hidden rounded-full" role="img" aria-label="Class distribution of the dataset">
          <div className="bg-bear" style={{ width: `${(model.classDistribution.DOWN / total) * 100}%` }} />
          <div className="bg-neutral" style={{ width: `${(model.classDistribution.SIDEWAYS / total) * 100}%` }} />
          <div className="bg-bull" style={{ width: `${(model.classDistribution.UP / total) * 100}%` }} />
        </div>
        <div className="num mt-1 flex justify-between text-[11px] text-muted-foreground">
          <span>DOWN {((model.classDistribution.DOWN / total) * 100).toFixed(0)}%</span>
          <span>SIDEWAYS {((model.classDistribution.SIDEWAYS / total) * 100).toFixed(0)}%</span>
          <span>UP {((model.classDistribution.UP / total) * 100).toFixed(0)}%</span>
        </div>
      </div>
    </Panel>
  )
}
