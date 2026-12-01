import { useMemo } from 'react'
import { Bar, Cell, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartTooltip } from '@/components/shared/ChartTooltip'
import { Panel } from '@/components/shared/Panel'
import { formatUtcDateTime } from '@/lib/utils'
import { getCandles, getIndicatorSeries } from '@/services/market-data'
import { useMarketVersion, useSourceTag } from '@/store/market-store'
import type { Timeframe } from '@/types'

const VISIBLE_BARS = 120
const axisTick = { fontSize: 10, fill: 'var(--muted-foreground)', fontFamily: 'var(--font-mono)' }

/** RSI and MACD sub-charts, plotted from the backend-calculated indicator series. */
export function OscillatorPanel({ timeframe, className }: { timeframe: Timeframe; className?: string }) {
  const version = useMarketVersion()
  const tag = useSourceTag()
  const data = useMemo(() => {
    const candles = getCandles(timeframe)
    const series = getIndicatorSeries(timeframe)
    return candles
      .map((c, i) => ({
        time: c.time,
        rsi: series.rsi14?.[i] ?? null,
        macd: series.macd?.[i] ?? null,
        signal: series.macdSignal?.[i] ?? null,
        histogram: series.macdHistogram?.[i] ?? null,
      }))
      .slice(-VISIBLE_BARS)
  }, [timeframe, version])
  const latest = data[data.length - 1]

  return (
    <Panel
      title="Momentum Oscillators"
      tag={tag}
      className={className}
      bodyClassName="space-y-4"
      actions={<span className="num text-[11px] text-muted-foreground">{timeframe} · last {VISIBLE_BARS} candles</span>}
    >
      <div>
        <div className="mb-1 flex items-baseline justify-between">
          <span className="eyebrow">RSI (14)</span>
          <span className="num text-xs text-foreground">{latest.rsi?.toFixed(1) ?? '—'}</span>
        </div>
        <div className="h-32">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
              <XAxis dataKey="time" hide />
              <YAxis domain={[0, 100]} ticks={[30, 50, 70]} width={30} tick={axisTick} axisLine={false} tickLine={false} orientation="right" />
              <ReferenceLine y={70} stroke="var(--bear)" strokeDasharray="3 3" strokeOpacity={0.6} />
              <ReferenceLine y={50} stroke="var(--border)" />
              <ReferenceLine y={30} stroke="var(--bull)" strokeDasharray="3 3" strokeOpacity={0.6} />
              <Tooltip
                cursor={{ stroke: 'var(--input)' }}
                content={({ active, payload }) =>
                  active && payload?.[0] ? (
                    <ChartTooltip title={formatUtcDateTime(payload[0].payload.time)} rows={[{ label: 'RSI', value: Number(payload[0].payload.rsi).toFixed(1), color: 'var(--primary)' }]} />
                  ) : null
                }
              />
              <Line type="monotone" dataKey="rsi" stroke="var(--primary)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div>
        <div className="mb-1 flex items-baseline justify-between">
          <span className="eyebrow">MACD (12, 26, 9)</span>
          <span className="num text-xs text-foreground">
            {latest.macd?.toFixed(2) ?? '—'} <span className="text-muted-foreground">/ {latest.signal?.toFixed(2) ?? '—'}</span>
          </span>
        </div>
        <div className="h-32">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
              <XAxis dataKey="time" hide />
              <YAxis width={30} tick={axisTick} axisLine={false} tickLine={false} orientation="right" tickCount={3} />
              <ReferenceLine y={0} stroke="var(--border)" />
              <Tooltip
                cursor={{ stroke: 'var(--input)' }}
                content={({ active, payload }) =>
                  active && payload?.[0] ? (
                    <ChartTooltip
                      title={formatUtcDateTime(payload[0].payload.time)}
                      rows={[
                        { label: 'MACD', value: Number(payload[0].payload.macd).toFixed(2), color: 'var(--info)' },
                        { label: 'Signal', value: Number(payload[0].payload.signal).toFixed(2), color: 'var(--primary)' },
                        { label: 'Histogram', value: Number(payload[0].payload.histogram).toFixed(2) },
                      ]}
                    />
                  ) : null
                }
              />
              <Bar dataKey="histogram" isAnimationActive={false}>
                {data.map((point) => (
                  <Cell key={point.time} fill={(point.histogram ?? 0) >= 0 ? 'var(--bull)' : 'var(--bear)'} fillOpacity={0.55} />
                ))}
              </Bar>
              <Line type="monotone" dataKey="macd" stroke="var(--info)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="signal" stroke="var(--primary)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    </Panel>
  )
}
