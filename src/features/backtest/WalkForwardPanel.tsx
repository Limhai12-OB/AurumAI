import { Check, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Panel } from '@/components/shared/Panel'
import { cn, formatLocalDateTime, formatPercent, formatUtcDate } from '@/lib/utils'
import { backtestApi } from '@/services/backtest-api'
import { ApiError } from '@/services/http'
import type { WalkForwardResponse, WalkForwardVariant, WalkForwardVerdict } from '@/types'

const utcSeconds = (iso: string) => Date.parse(iso) / 1000
const verdictLabel: Record<WalkForwardVerdict, string> = {
  CONSISTENT_EDGE: 'Consistent edge',
  NO_CONSISTENT_EDGE: 'No consistent edge',
  INSUFFICIENT_TRADES: 'Too few trades to judge',
}
const tone = (value: number) => (value > 0 ? 'text-bull' : value < 0 ? 'text-bear' : 'text-muted-foreground')

function Summary({ variant, folds }: { variant: WalkForwardVariant; folds: number }) {
  const m = variant.metrics
  const items = [
    { label: 'Total return', value: formatPercent(m.totalReturnPercent), className: tone(m.totalReturnPercent) },
    { label: 'Buy & hold', value: m.buyAndHoldReturnPercent === null ? '—' : formatPercent(m.buyAndHoldReturnPercent), className: 'text-foreground' },
    { label: 'Trades', value: String(m.tradeCount), className: 'text-foreground' },
    { label: 'Profit factor', value: m.profitFactor === null ? '—' : m.profitFactor.toFixed(2), className: 'text-foreground' },
    { label: 'Max drawdown', value: `−${m.maxDrawdownPercent.toFixed(1)}%`, className: 'text-foreground' },
    { label: 'Profitable blocks', value: `${variant.profitableFolds} of ${folds}`, className: 'text-foreground' },
  ]
  return (
    <dl className="grid grid-cols-3 gap-x-4 gap-y-3 md:grid-cols-6">
      {items.map((item) => (
        <div key={item.label}>
          <dt className="eyebrow">{item.label}</dt>
          <dd className={cn('num mt-1 text-sm font-medium', item.className)}>{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * The model's out-of-sample track record: retrained before each block, then traded through it.
 * Produced by the ML CLI and shown read-only, with the pass criteria that were fixed beforehand.
 */
export function WalkForwardPanel({ className }: { className?: string }) {
  const [report, setReport] = useState<WalkForwardResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    backtestApi.getWalkForward()
      .then((data) => !cancelled && setReport(data))
      .catch((cause) => !cancelled && setError(cause instanceof ApiError ? cause.message : 'The walk-forward report could not be loaded.'))
    return () => {
      cancelled = true
    }
  }, [])

  if (error || !report || report.status === 'NOT_RUN') {
    const notRun = !error && report?.status === 'NOT_RUN' ? report.message : null
    return (
      <Panel title="Walk-Forward Model Test" tag={null} className={className}>
        <p className="text-xs leading-5 text-muted-foreground">{error ?? notRun ?? 'Loading the walk-forward report…'}</p>
        {notRun && (
          <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
            It retrains the model before each block of history and trades the next, unseen block, which is the fairest test of whether
            the model's calls are worth acting on.
          </p>
        )}
      </Panel>
    )
  }

  const primary = report.variants.find((v) => v.isPrimary) ?? report.variants[0]
  const secondary = report.variants.filter((v) => !v.isPrimary)
  const passed = primary.verdict === 'CONSISTENT_EDGE'

  return (
    <Panel
      title="Walk-Forward Model Test"
      tag={report.isDemoData ? 'Demo data' : report.dataSource}
      className={className}
      bodyClassName="space-y-4 p-0 py-3.5"
      actions={
        <span className={cn('rounded-sm border px-1.5 py-0.5 text-[11px] font-medium',
          passed && !report.isDemoData ? 'border-bull/30 bg-bull/10 text-bull' : 'border-primary/30 bg-primary/10 text-primary')}>
          {verdictLabel[primary.verdict]}
        </span>
      }
    >
      <p className="px-3.5 text-xs leading-5 text-muted-foreground">
        {report.modelLabel}, retrained before each of {report.folds} consecutive blocks and traded through the next one with a rule fixed in
        advance (probability ≥ {primary.threshold.toFixed(2)}). <span className="num">{formatUtcDate(utcSeconds(report.range.start))} –{' '}
        {formatUtcDate(utcSeconds(report.range.end))}</span> · run {formatLocalDateTime(Date.parse(report.createdAt))}.
      </p>

      <div className="px-3.5"><Summary variant={primary} folds={report.folds} /></div>

      <div className="grid gap-4 px-3.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
        <div className="min-w-0">
          <div className="eyebrow mb-1.5">Criteria fixed before the run</div>
          <ul className="divide-y rounded-md border">
            {primary.checks.map((check) => (
              <li key={check.criterion} className="flex items-start gap-2.5 px-3 py-2">
                {check.passed
                  ? <Check className="mt-0.5 size-3.5 shrink-0 text-bull" aria-label="Passed" />
                  : <X className="mt-0.5 size-3.5 shrink-0 text-bear" aria-label="Not passed" />}
                <span className="min-w-0">
                  <span className="block text-xs text-foreground">{check.criterion}</span>
                  <span className="num block text-[11px] text-muted-foreground">Observed: {check.observed}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="min-w-0">
          <div className="eyebrow mb-1.5">Block by block</div>
          <div className="overflow-x-auto rounded-md border">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Block</th><th>Period</th><th className="text-right">Gold</th><th className="text-right">Trades (L / S)</th>
                  <th className="text-right">Return</th><th className="text-right">Profit factor</th>
                </tr>
              </thead>
              <tbody>
                {primary.folds.map((fold) => (
                  <tr key={fold.fold}>
                    <td className="num">{fold.fold}</td>
                    <td className="num text-muted-foreground">{formatUtcDate(utcSeconds(fold.start))} – {formatUtcDate(utcSeconds(fold.end))}</td>
                    <td className={cn('num text-right', tone(fold.marketReturnPercent))}>{formatPercent(fold.marketReturnPercent, 1)}</td>
                    <td className="num text-right">{fold.trades} <span className="text-muted-foreground">({fold.longTrades} / {fold.shortTrades})</span></td>
                    <td className={cn('num text-right font-medium', tone(fold.returnPercent))}>{fold.trades === 0 ? '—' : formatPercent(fold.returnPercent, 1)}</td>
                    <td className="num text-right">{fold.profitFactor === null ? '—' : fold.profitFactor.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {secondary.map((variant) => (
        <p key={variant.threshold} className="px-3.5 text-[11px] leading-4 text-muted-foreground">
          For reference only, not judged: at probability ≥ {variant.threshold.toFixed(2)} the same procedure returned{' '}
          <span className={cn('num', tone(variant.metrics.totalReturnPercent))}>{formatPercent(variant.metrics.totalReturnPercent, 1)}</span> over{' '}
          <span className="num">{variant.metrics.tradeCount}</span> trades (profit factor{' '}
          <span className="num">{variant.metrics.profitFactor === null ? '—' : variant.metrics.profitFactor.toFixed(2)}</span>,{' '}
          {variant.profitableFolds} of {report.folds} blocks profitable).
        </p>
      ))}

      <ul className="space-y-1 px-3.5">
        {report.notes.map((note) => (
          <li key={note} className="flex gap-2 text-[11px] leading-4 text-muted-foreground">
            <span className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/60" aria-hidden />
            {note}
          </li>
        ))}
      </ul>
    </Panel>
  )
}
