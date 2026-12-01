import { BrainCircuit, CloudOff, FilterX, Loader2, SearchX } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { PredictionPanel } from '@/components/dashboard/PredictionPanel'
import { EmptyState } from '@/components/shared/EmptyState'
import { Field } from '@/components/shared/Field'
import { NativeSelect } from '@/components/shared/NativeSelect'
import { Pagination } from '@/components/shared/Pagination'
import { Panel } from '@/components/shared/Panel'
import { StatCard } from '@/components/shared/StatCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FeatureImportancePanel } from '@/features/predictions/FeatureImportancePanel'
import { ModelInfoPanel } from '@/features/predictions/ModelInfoPanel'
import { ModelPerformancePanel } from '@/features/predictions/ModelPerformancePanel'
import { classTone, formatProbability } from '@/lib/prediction-status'
import { cn, formatUtcDateTime } from '@/lib/utils'
import { ApiError } from '@/services/http'
import { predictionApi, type HistoryFilters } from '@/services/prediction-api'
import { usePredictionStore } from '@/store/prediction-store'
import type { ModelPrediction, PredictionHistoryResponse } from '@/types'

const PAGE_SIZE = 15
const EMPTY_FILTERS: Required<HistoryFilters> = { predictionClass: '', outcomeStatus: '', from: '', to: '' }
const utcSeconds = (iso: string) => Date.parse(iso) / 1000

const statusStyle: Record<ModelPrediction['predictionStatus'], string> = {
  VALID: 'border-bull/30 bg-bull/10 text-bull',
  STALE: 'border-primary/30 bg-primary/10 text-primary',
  DEMO: 'border-primary/40 text-primary',
}

function ProbabilityBar({ prediction }: { prediction: ModelPrediction }) {
  const { up, down, sideways } = prediction.probabilities
  const pct = (v: number) => (v * 100).toFixed(0)
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-1.5 w-24 overflow-hidden rounded-full" role="img" aria-label={`Up ${pct(up)}%, down ${pct(down)}%, sideways ${pct(sideways)}%`}>
        <div className="bg-bull" style={{ width: `${up * 100}%` }} />
        <div className="bg-bear" style={{ width: `${down * 100}%` }} />
        <div className="bg-neutral" style={{ width: `${sideways * 100}%` }} />
      </div>
      <span className="num text-[11px] text-muted-foreground">{pct(up)} / {pct(down)} / {pct(sideways)}</span>
    </div>
  )
}

function OutcomeCell({ prediction }: { prediction: ModelPrediction }) {
  const { outcome } = prediction
  if (outcome.status === 'PENDING') return <span className="text-muted-foreground">Pending</span>
  if (outcome.status === 'UNAVAILABLE') return <span className="text-muted-foreground" title={outcome.note ?? undefined}>Not evaluable</span>
  return (
    <span className="flex items-center gap-2">
      <span className={cn('num font-medium', outcome.actualClass ? classTone[outcome.actualClass].text : '')}>{outcome.actualClass}</span>
      <span className={cn('rounded-sm border px-1.5 py-0.5 text-[11px] font-medium', outcome.correct ? 'border-bull/30 bg-bull/10 text-bull' : 'border-bear/30 bg-bear/10 text-bear')}>
        {outcome.correct ? 'Matched' : 'Missed'}
      </span>
    </span>
  )
}

export default function PredictionsPage() {
  const model = usePredictionStore((s) => s.model)
  const latest = usePredictionStore((s) => s.latest)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [page, setPage] = useState(1)
  const [history, setHistory] = useState<PredictionHistoryResponse | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const loadHistory = useCallback(async () => {
    setLoading(true)
    try {
      setHistory(await predictionApi.getHistory(filters))
      setHistoryError(null)
    } catch (cause) {
      setHistory(null)
      setHistoryError(cause instanceof ApiError ? cause.message : 'Prediction history could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [filters])

  // Reload when the filters change or a new prediction has been stored.
  const latestId = latest?.prediction?.id ?? null
  useEffect(() => {
    void loadHistory()
  }, [loadHistory, latestId])

  const update = (patch: Partial<typeof EMPTY_FILTERS>) => {
    setFilters((f) => ({ ...f, ...patch }))
    setPage(1)
  }
  const isFiltered = JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS)
  const summary = history?.summary
  const rows = history?.predictions.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) ?? []
  const activeModel = model?.modelStatus === 'ACTIVE' ? model : null

  return (
    <div className="space-y-3 xl:space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:gap-4">
        <StatCard label="Stored predictions" value={summary ? summary.total : '—'} hint={history ? `Data source ${history.dataSource}` : undefined} />
        <StatCard label="Evaluated" value={summary ? summary.evaluated : '—'} hint="Horizon elapsed and target candle stored" />
        <StatCard
          label="Class hit rate"
          value={summary?.hitRate === null || summary?.hitRate === undefined ? '—' : `${(summary.hitRate * 100).toFixed(1)}%`}
          hint={summary && summary.evaluated > 0 ? `${summary.correct} of ${summary.evaluated} · not trading performance` : 'No evaluated predictions yet'}
        />
        <StatCard label="Pending outcome" value={summary ? summary.pending : '—'} hint="Waiting for the horizon to elapse" />
      </div>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)_minmax(0,1fr)] xl:gap-4">
        <PredictionPanel />
        {activeModel ? (
          <>
            <ModelInfoPanel model={activeModel} />
            <FeatureImportancePanel model={activeModel} className="lg:col-span-2 xl:col-span-1" />
          </>
        ) : (
          <div className="rounded-md border bg-card lg:col-span-1 xl:col-span-2">
            <EmptyState
              icon={BrainCircuit}
              title={model?.modelStatus === 'SERVICE_UNAVAILABLE' ? 'ML service unavailable' : 'No active model'}
              description={model && model.modelStatus !== 'ACTIVE' ? model.message : 'Model information could not be loaded.'}
              className="min-h-72"
            />
          </div>
        )}
      </div>

      {activeModel && <ModelPerformancePanel model={activeModel} />}

      <Panel
        title="Prediction History"
        tag="Stored model output"
        bodyClassName="p-0"
        actions={isFiltered && <Button variant="ghost" size="xs" onClick={() => update(EMPTY_FILTERS)}><FilterX aria-hidden /> Clear filters</Button>}
      >
        <div className="grid grid-cols-2 gap-3 border-b p-3.5 md:grid-cols-4">
          <Field label="Predicted class" htmlFor="filter-class">
            <NativeSelect id="filter-class" value={filters.predictionClass} onChange={(e) => update({ predictionClass: e.target.value })}>
              <option value="">All classes</option>
              <option value="UP">Up</option>
              <option value="DOWN">Down</option>
              <option value="SIDEWAYS">Sideways</option>
            </NativeSelect>
          </Field>
          <Field label="Outcome" htmlFor="filter-outcome">
            <NativeSelect id="filter-outcome" value={filters.outcomeStatus} onChange={(e) => update({ outcomeStatus: e.target.value })}>
              <option value="">All outcomes</option>
              <option value="EVALUATED">Evaluated</option>
              <option value="PENDING">Pending</option>
              <option value="UNAVAILABLE">Not evaluable</option>
            </NativeSelect>
          </Field>
          <Field label="From (UTC)" htmlFor="filter-from">
            <Input id="filter-from" type="date" className="num text-xs md:text-xs" value={filters.from} max={filters.to || undefined} onChange={(e) => update({ from: e.target.value })} />
          </Field>
          <Field label="To (UTC)" htmlFor="filter-to">
            <Input id="filter-to" type="date" className="num text-xs md:text-xs" value={filters.to} min={filters.from || undefined} onChange={(e) => update({ to: e.target.value })} />
          </Field>
        </div>

        {loading && !history ? (
          <div className="flex h-40 items-center justify-center gap-2 text-xs text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Loading prediction history…
          </div>
        ) : historyError ? (
          <EmptyState icon={CloudOff} title="Prediction history unavailable" description={historyError}
            action={<Button variant="outline" size="sm" onClick={() => void loadHistory()}>Try again</Button>} />
        ) : history && history.predictions.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title={isFiltered ? 'No predictions match these filters' : 'No predictions stored yet'}
            description={isFiltered ? undefined : 'Predictions appear here once the model has produced them. Each one is stored with its model version and data timestamp.'}
            action={isFiltered ? <Button variant="outline" size="sm" onClick={() => update(EMPTY_FILTERS)}>Clear filters</Button> : undefined}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Market data to (UTC)</th>
                    <th>Class</th>
                    <th>Decision</th>
                    <th>Probabilities (up / down / side)</th>
                    <th className="text-right">Top</th>
                    <th>Horizon</th>
                    <th>Model</th>
                    <th>Status</th>
                    <th>Actual outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id}>
                      <td className="num text-muted-foreground">{formatUtcDateTime(utcSeconds(p.marketDataTimestamp)).replace(' UTC', '')}</td>
                      <td className={cn('num font-medium', classTone[p.predictionClass].text)}>{p.predictionClass}</td>
                      <td className={cn('num', p.decision === 'WAIT' ? 'text-primary' : classTone[p.decision].text)}>{p.decision}</td>
                      <td><ProbabilityBar prediction={p} /></td>
                      <td className="num text-right">{formatProbability(Math.max(p.probabilities.up, p.probabilities.down, p.probabilities.sideways))}</td>
                      <td className="num text-muted-foreground">{p.horizonCandles} × {p.timeframe}</td>
                      <td className="num text-muted-foreground">{p.modelVersion}</td>
                      <td><span className={cn('rounded-sm border px-1.5 py-0.5 text-[11px] font-medium', statusStyle[p.predictionStatus])}>{p.predictionStatus}</span></td>
                      <td><OutcomeCell prediction={p} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageSize={PAGE_SIZE} total={history?.predictions.length ?? 0} onPageChange={setPage} />
          </>
        )}
        <p className="border-t px-3.5 py-2.5 text-[11px] leading-4 text-muted-foreground">
          An outcome is recorded once the forecast horizon has elapsed, using the same target rule the model was trained on (the close
          {' '}12 candles later against the stored ATR-based threshold). “Matched” means the predicted class occurred — it is not a trade result.
        </p>
      </Panel>
    </div>
  )
}
