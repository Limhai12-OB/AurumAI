import { useEffect, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartTooltip } from '@/components/shared/ChartTooltip'
import { Pagination } from '@/components/shared/Pagination'
import { Panel } from '@/components/shared/Panel'
import { StatCard } from '@/components/shared/StatCard'
import { toneOfNumber } from '@/lib/tone'
import { cn, formatCompact, formatCurrency, formatLocalDateTime, formatPercent, formatPrice, formatUtcDate, formatUtcDateTime } from '@/lib/utils'
import type { BacktestResult } from '@/types'

const PAGE_SIZE = 12
const axisTick = { fontSize: 10, fill: 'var(--muted-foreground)', fontFamily: 'var(--font-mono)' }
const utcSeconds = (iso: string) => Date.parse(iso) / 1000
const dash = (value: number | null, format: (v: number) => string) => (value === null ? '—' : format(value))

export function BacktestResults({ result }: { result: BacktestResult }) {
  const [page, setPage] = useState(1)
  useEffect(() => setPage(1), [result.id])

  const { metrics: m, data, execution } = result
  const stroke = m.totalReturnPercent >= 0 ? 'var(--bull)' : 'var(--bear)'
  const tag = data.isDemoData ? 'Demo data' : data.dataSource
  const curve = result.equityCurve.map((point) => ({ ...point, t: Date.parse(point.time) }))
  const trades = result.trades.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  return (
    <div className="space-y-3 xl:space-y-4">
      <div className={cn('rounded-md border px-3.5 py-2.5 text-xs leading-5', data.isDemoData ? 'border-primary/30 bg-primary/[0.06]' : 'bg-card')}>
        <div className="text-foreground">
          <span className="font-medium">{result.strategy.name}</span> · {data.timeframe} ·{' '}
          <span className="num">{formatUtcDate(utcSeconds(data.actualFrom))} – {formatUtcDate(utcSeconds(data.actualTo))}</span> ·{' '}
          {data.candles.toLocaleString('en-US')} candles · run #{result.id} at {formatLocalDateTime(Date.parse(result.createdAt))}
        </div>
        {result.model && (
          <div className="text-muted-foreground">
            Model <span className="num text-foreground">{result.model.modelVersion}</span>, out-of-sample from{' '}
            <span className="num">{formatUtcDate(utcSeconds(result.model.outOfSampleFrom))}</span>
          </div>
        )}
        {result.warnings.length > 0 && (
          <ul className="mt-1 space-y-0.5">
            {result.warnings.map((warning) => (
              <li key={warning} className={cn('text-[11px] leading-4', data.isDemoData ? 'text-primary' : 'text-muted-foreground')}>{warning}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:gap-4">
        <StatCard label="Total return" value={formatPercent(m.totalReturnPercent)} tone={toneOfNumber(m.totalReturnPercent)}
          hint={`Ending ${formatCurrency(m.endingBalance)}`} />
        <StatCard label="Buy & hold" value={dash(m.buyAndHoldReturnPercent, formatPercent)} hint="Same period, no costs" />
        <StatCard label="Max drawdown" value={`−${m.maxDrawdownPercent.toFixed(1)}%`} tone={m.maxDrawdownPercent > 0 ? 'bearish' : undefined} hint="Marked to market each candle" />
        <StatCard label="Trades" value={m.tradeCount} hint={m.averageHoldingCandles === null ? undefined : `Avg hold ${m.averageHoldingCandles.toFixed(1)} candles`} />
        <StatCard label="Win rate" value={dash(m.winRate, (v) => `${v.toFixed(1)}%`)} />
        <StatCard label="Profit factor" value={dash(m.profitFactor, (v) => v.toFixed(2))} hint="Gross profit ÷ gross loss" />
        <StatCard label="Average R" value={dash(m.averageR, (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}R`)} hint={dash(m.sharpeRatio, (v) => `Sharpe ${v.toFixed(2)} (daily)`)} />
        <StatCard label="Costs paid" value={formatCurrency(m.totalCosts)} hint={`Before costs ${formatCurrency(m.grossPnlBeforeCosts, true)}`} />
      </div>

      <Panel title="Equity Curve" tag={tag}>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={curve} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="equity-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={stroke} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={stroke} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border)" strokeOpacity={0.6} vertical={false} />
              <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tick={axisTick} axisLine={false} tickLine={false}
                minTickGap={60} tickFormatter={(v: number) => formatUtcDate(v / 1000).slice(0, 6)} />
              <YAxis domain={['auto', 'auto']} width={52} tick={axisTick} axisLine={false} tickLine={false} tickFormatter={(v: number) => `$${formatCompact(v)}`} />
              <ReferenceLine y={m.startingBalance} stroke="var(--muted-foreground)" strokeDasharray="3 3" strokeOpacity={0.6} />
              <Tooltip
                cursor={{ stroke: 'var(--input)' }}
                content={({ active, payload }) =>
                  active && payload?.[0] ? (
                    <ChartTooltip title={formatUtcDateTime(payload[0].payload.t / 1000)}
                      rows={[{ label: 'Equity', value: formatCurrency(payload[0].payload.equity), color: stroke }]} />
                  ) : null
                }
              />
              <Area type="linear" dataKey="equity" stroke={stroke} strokeWidth={1.5} fill="url(#equity-fill)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
          Risk {execution.riskPercent}% per trade · stop {execution.stopAtrMultiple} × ATR · target {execution.rewardRisk}R · spread ${execution.spread.toFixed(2)} ·
          slippage ${execution.slippage.toFixed(2)} per fill · direction {execution.direction}
          {execution.maxHoldingCandles !== null && ` · time stop ${execution.maxHoldingCandles} candles`} · exposure {m.exposurePercent.toFixed(0)}% of candles.
        </p>
      </Panel>

      <Panel title="Trade History" tag={tag} bodyClassName="p-0"
        actions={<span className="num text-[11px] text-muted-foreground">{Object.entries(m.exitReasons).map(([reason, count]) => `${count} ${reason}`).join(' · ')}</span>}>
        {result.trades.length === 0 ? (
          <p className="px-3.5 py-8 text-center text-xs text-muted-foreground">The strategy produced no trades in this range.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>#</th><th>Entry (UTC)</th><th>Exit (UTC)</th><th>Direction</th>
                    <th className="text-right">Entry</th><th className="text-right">Exit</th><th className="text-right">Lots</th>
                    <th className="text-right">R</th><th className="text-right">P/L</th><th className="text-right">Balance</th><th>Exit reason</th>
                  </tr>
                </thead>
                <tbody>
                  {trades.map((trade) => (
                    <tr key={trade.id}>
                      <td className="num text-muted-foreground">{trade.id}</td>
                      <td className="num text-muted-foreground">{formatUtcDateTime(utcSeconds(trade.entryTime)).replace(' UTC', '')}</td>
                      <td className="num text-muted-foreground">{formatUtcDateTime(utcSeconds(trade.exitTime)).replace(' UTC', '')}</td>
                      <td className={cn('num font-medium', trade.direction === 'LONG' ? 'text-bull' : 'text-bear')}>{trade.direction}</td>
                      <td className="num text-right">{formatPrice(trade.entryPrice)}</td>
                      <td className="num text-right">{formatPrice(trade.exitPrice)}</td>
                      <td className="num text-right text-muted-foreground">{trade.lots.toFixed(2)}</td>
                      <td className={cn('num text-right', trade.rMultiple >= 0 ? 'text-bull' : 'text-bear')}>{trade.rMultiple.toFixed(2)}R</td>
                      <td className={cn('num text-right', trade.pnl >= 0 ? 'text-bull' : 'text-bear')}>{formatCurrency(trade.pnl, true)}</td>
                      <td className="num text-right">{formatCurrency(trade.balance)}</td>
                      <td className="text-muted-foreground">{trade.exitReason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageSize={PAGE_SIZE} total={result.trades.length} onPageChange={setPage} />
          </>
        )}
        {result.tradesTruncated && <p className="border-t px-3.5 py-2 text-[11px] text-muted-foreground">Only the first 1,000 trades are listed; the statistics cover all of them.</p>}
      </Panel>

      <div className="rounded-md border bg-card px-3.5 py-3">
        <div className="eyebrow mb-1.5">How this simulation executes trades</div>
        <ul className="space-y-1">
          {result.assumptions.map((item) => (
            <li key={item} className="flex gap-2 text-[11px] leading-4 text-muted-foreground">
              <span className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/60" aria-hidden />
              {item}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
          A backtest shows what fixed rules would have done on past candles. It is not a forecast and not a recommendation.
        </p>
      </div>
    </div>
  )
}
