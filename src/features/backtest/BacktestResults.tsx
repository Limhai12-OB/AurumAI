import { useEffect, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartTooltip } from '@/components/shared/ChartTooltip'
import { Pagination } from '@/components/shared/Pagination'
import { Panel } from '@/components/shared/Panel'
import { StatCard } from '@/components/shared/StatCard'
import { toneOfNumber } from '@/lib/tone'
import { cn, formatCompact, formatCurrency, formatIsoDate, formatLocalDateTime, formatPercent, formatPrice } from '@/lib/utils'
import type { BacktestResult } from '@/types'

const PAGE_SIZE = 12
const axisTick = { fontSize: 10, fill: 'var(--muted-foreground)', fontFamily: 'var(--font-mono)' }

export function BacktestResults({ result }: { result: BacktestResult }) {
  const [page, setPage] = useState(1)
  useEffect(() => setPage(1), [result])

  const { params } = result
  const positive = result.totalReturnPercent >= 0
  const stroke = positive ? 'var(--bull)' : 'var(--bear)'
  const trades = result.trades.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  return (
    <div className="space-y-3 xl:space-y-4">
      <div className="rounded-md border border-primary/30 bg-primary/[0.06] px-3.5 py-2.5 text-xs leading-5 text-foreground">
        <span className="font-medium text-primary">Simulated demo result.</span>{' '}
        {result.strategyName} · {params.timeframe} · {formatIsoDate(params.from)} – {formatIsoDate(params.to)}. Generated{' '}
        {formatLocalDateTime(result.generatedAt)} from a seeded random process — not real strategy performance.
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-5 xl:gap-4">
        <StatCard label="Total return" value={formatPercent(result.totalReturnPercent)} tone={toneOfNumber(result.totalReturnPercent)} hint={`Ending ${formatCurrency(result.endingBalance)}`} />
        <StatCard label="Win rate" value={`${result.winRate.toFixed(1)}%`} />
        <StatCard label="Profit factor" value={Number.isFinite(result.profitFactor) ? result.profitFactor.toFixed(2) : '∞'} hint="Gross profit ÷ gross loss" />
        <StatCard label="Max drawdown" value={`−${result.maxDrawdownPercent.toFixed(1)}%`} tone="bearish" />
        <StatCard label="Trades" value={result.tradeCount} className="col-span-2 md:col-span-1" />
      </div>

      <Panel title="Equity Curve" tag="Simulated">
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={result.equityCurve} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="equity-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={stroke} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={stroke} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border)" strokeOpacity={0.6} vertical={false} />
              <XAxis dataKey="index" tick={axisTick} axisLine={false} tickLine={false} minTickGap={40} tickFormatter={(v) => `#${v}`} />
              <YAxis
                domain={['auto', 'auto']} width={48} tick={axisTick} axisLine={false} tickLine={false}
                tickFormatter={(v: number) => `$${formatCompact(v)}`}
              />
              <ReferenceLine y={params.startingBalance} stroke="var(--muted-foreground)" strokeDasharray="3 3" strokeOpacity={0.6} />
              <Tooltip
                cursor={{ stroke: 'var(--input)' }}
                content={({ active, payload }) =>
                  active && payload?.[0] ? (
                    <ChartTooltip
                      title={`Trade #${payload[0].payload.index} · ${formatIsoDate(payload[0].payload.date)}`}
                      rows={[{ label: 'Equity', value: formatCurrency(payload[0].payload.equity), color: stroke }]}
                    />
                  ) : null
                }
              />
              <Area type="monotone" dataKey="equity" stroke={stroke} strokeWidth={1.5} fill="url(#equity-fill)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Panel>

      <Panel title="Trade History" tag="Simulated" bodyClassName="p-0">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Date</th>
                <th>Direction</th>
                <th className="text-right">Entry</th>
                <th className="text-right">Exit</th>
                <th className="text-right">R</th>
                <th className="text-right">P/L</th>
                <th className="text-right">Balance</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((trade) => (
                <tr key={trade.id}>
                  <td className="num text-muted-foreground">{trade.id}</td>
                  <td className="num text-muted-foreground">{formatIsoDate(trade.date)}</td>
                  <td className={cn('num font-medium', trade.direction === 'LONG' ? 'text-bull' : 'text-bear')}>{trade.direction}</td>
                  <td className="num text-right">{formatPrice(trade.entry)}</td>
                  <td className="num text-right">{formatPrice(trade.exit)}</td>
                  <td className={cn('num text-right', trade.rMultiple >= 0 ? 'text-bull' : 'text-bear')}>{trade.rMultiple.toFixed(2)}R</td>
                  <td className={cn('num text-right', trade.pnl >= 0 ? 'text-bull' : 'text-bear')}>{formatCurrency(trade.pnl, true)}</td>
                  <td className="num text-right">{formatCurrency(trade.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pageSize={PAGE_SIZE} total={result.trades.length} onPageChange={setPage} />
      </Panel>
    </div>
  )
}
