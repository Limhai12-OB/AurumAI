import { FilterX, SearchX } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState } from '@/components/shared/EmptyState'
import { Field } from '@/components/shared/Field'
import { NativeSelect } from '@/components/shared/NativeSelect'
import { Pagination } from '@/components/shared/Pagination'
import { Panel } from '@/components/shared/Panel'
import { SimTag } from '@/components/shared/SimTag'
import { StatCard } from '@/components/shared/StatCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn, formatUtcDateTime } from '@/lib/utils'
import { getPredictionHistory, summarisePredictions } from '@/services/mock-predictions'
import { TIMEFRAMES, type PredictionDirection, type PredictionOutcome, type PredictionRecord, type Timeframe } from '@/types'

const PAGE_SIZE = 15
const directionTone: Record<PredictionDirection, string> = { UP: 'text-bull', DOWN: 'text-bear', SIDEWAYS: 'text-neutral' }
const outcomeStyle: Record<PredictionOutcome, string> = {
  correct: 'border-bull/30 bg-bull/10 text-bull',
  incorrect: 'border-bear/30 bg-bear/10 text-bear',
  pending: 'border-border bg-muted text-muted-foreground',
}

interface Filters {
  timeframe: Timeframe | 'all'
  direction: PredictionDirection | 'all'
  status: PredictionOutcome | 'all'
  from: string
  to: string
}
const EMPTY_FILTERS: Filters = { timeframe: 'all', direction: 'all', status: 'all', from: '', to: '' }

function ProbabilityBar({ record }: { record: PredictionRecord }) {
  const { up, down, sideways } = record.probabilities
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-1.5 w-24 overflow-hidden rounded-full" role="img" aria-label={`Up ${up}%, down ${down}%, sideways ${sideways}%`}>
        <div className="bg-bull" style={{ width: `${up}%` }} />
        <div className="bg-bear" style={{ width: `${down}%` }} />
        <div className="bg-neutral" style={{ width: `${sideways}%` }} />
      </div>
      <span className="num text-[11px] text-muted-foreground">{up} / {down} / {sideways}</span>
    </div>
  )
}

export default function PredictionsPage() {
  const history = useMemo(() => getPredictionHistory(), [])
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)
  const [page, setPage] = useState(1)

  const filtered = useMemo(() => {
    const from = filters.from ? Date.parse(`${filters.from}T00:00:00Z`) / 1000 : -Infinity
    const to = filters.to ? Date.parse(`${filters.to}T23:59:59Z`) / 1000 : Infinity
    return history.filter(
      (r) =>
        (filters.timeframe === 'all' || r.timeframe === filters.timeframe) &&
        (filters.direction === 'all' || r.direction === filters.direction) &&
        (filters.status === 'all' || r.outcome === filters.status) &&
        r.timestamp >= from && r.timestamp <= to,
    )
  }, [history, filters])

  const stats = summarisePredictions(filtered)
  const isFiltered = JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS)
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const update = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }))
    setPage(1)
  }

  return (
    <div className="space-y-3 xl:space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <SimTag label="Demo metrics" />
        <span>Seeded mock prediction log. These figures do not describe the performance of any real model.</span>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:gap-4">
        <StatCard label="Total predictions" value={stats.total} hint={isFiltered ? 'Matching current filters' : 'In the demo log'} />
        <StatCard label="Correct predictions" value={stats.correct} hint={`of ${stats.resolved} resolved`} />
        <StatCard label="Accuracy" value={stats.accuracy === null ? '—' : `${stats.accuracy.toFixed(1)}%`} hint="Correct ÷ resolved (demo)" />
        <StatCard label="Average confidence" value={stats.averageConfidence === null ? '—' : `${stats.averageConfidence.toFixed(1)}%`} hint="Mean leading probability" />
      </div>

      <Panel
        title="Prediction History"
        tag="Mock data"
        bodyClassName="p-0"
        actions={
          isFiltered && (
            <Button variant="ghost" size="xs" onClick={() => update(EMPTY_FILTERS)}>
              <FilterX aria-hidden /> Clear filters
            </Button>
          )
        }
      >
        <div className="grid grid-cols-2 gap-3 border-b p-3.5 md:grid-cols-5">
          <Field label="Timeframe" htmlFor="filter-timeframe">
            <NativeSelect id="filter-timeframe" value={filters.timeframe} onChange={(e) => update({ timeframe: e.target.value as Filters['timeframe'] })}>
              <option value="all">All timeframes</option>
              {TIMEFRAMES.map((tf) => <option key={tf} value={tf}>{tf}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Direction" htmlFor="filter-direction">
            <NativeSelect id="filter-direction" value={filters.direction} onChange={(e) => update({ direction: e.target.value as Filters['direction'] })}>
              <option value="all">All directions</option>
              <option value="UP">Up</option>
              <option value="DOWN">Down</option>
              <option value="SIDEWAYS">Sideways</option>
            </NativeSelect>
          </Field>
          <Field label="Status" htmlFor="filter-status">
            <NativeSelect id="filter-status" value={filters.status} onChange={(e) => update({ status: e.target.value as Filters['status'] })}>
              <option value="all">All statuses</option>
              <option value="correct">Correct</option>
              <option value="incorrect">Incorrect</option>
              <option value="pending">Pending</option>
            </NativeSelect>
          </Field>
          <Field label="From" htmlFor="filter-from">
            <Input id="filter-from" type="date" className="num text-xs md:text-xs" value={filters.from} max={filters.to || undefined} onChange={(e) => update({ from: e.target.value })} />
          </Field>
          <Field label="To" htmlFor="filter-to">
            <Input id="filter-to" type="date" className="num text-xs md:text-xs" value={filters.to} min={filters.from || undefined} onChange={(e) => update({ to: e.target.value })} />
          </Field>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No predictions match these filters"
            description="The demo log covers the weeks before the snapshot date (16 Jan 2025)."
            action={<Button variant="outline" size="sm" onClick={() => update(EMPTY_FILTERS)}>Clear filters</Button>}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>TF</th>
                    <th>Direction</th>
                    <th>Probabilities (up / down / side)</th>
                    <th className="text-right">Confidence</th>
                    <th>Horizon</th>
                    <th>Model</th>
                    <th>Actual</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((record) => (
                    <tr key={record.id}>
                      <td className="num text-muted-foreground">{formatUtcDateTime(record.timestamp)}</td>
                      <td className="num font-medium">{record.timeframe}</td>
                      <td className={cn('num font-medium', directionTone[record.direction])}>{record.direction}</td>
                      <td><ProbabilityBar record={record} /></td>
                      <td className="num text-right">{record.confidence}%</td>
                      <td className="text-muted-foreground">{record.horizon}</td>
                      <td className="num text-muted-foreground">{record.modelVersion}</td>
                      <td className={cn('num', record.actual ? directionTone[record.actual] : 'text-muted-foreground')}>{record.actual ?? '—'}</td>
                      <td>
                        <span className={cn('rounded-sm border px-1.5 py-0.5 text-[11px] font-medium capitalize', outcomeStyle[record.outcome])}>
                          {record.outcome}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
          </>
        )}
      </Panel>
    </div>
  )
}
