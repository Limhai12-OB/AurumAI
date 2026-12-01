import { Panel } from '@/components/shared/Panel'
import { ToneText } from '@/components/shared/ToneBadge'
import { capitalise } from '@/lib/tone'
import { cn } from '@/lib/utils'
import { getMarketBias, getMultiTimeframeAnalysis } from '@/services/market-data'
import { useMarketVersion } from '@/store/market-store'
import { useAppStore } from '@/store/app-store'
import type { Strength } from '@/types'

const STRENGTH_LEVEL: Record<Strength, number> = { weak: 1, moderate: 2, strong: 3 }

function MomentumMeter({ strength }: { strength: Strength }) {
  return (
    <span className="flex items-center gap-2">
      <span className="flex items-end gap-0.5" aria-hidden>
        {[1, 2, 3].map((level) => (
          <span
            key={level}
            className={cn('w-1 rounded-[1px]', level <= STRENGTH_LEVEL[strength] ? 'bg-foreground/80' : 'bg-input')}
            style={{ height: 3 + level * 3 }}
          />
        ))}
      </span>
      {capitalise(strength)}
    </span>
  )
}

export function MultiTimeframePanel({ className }: { className?: string }) {
  useMarketVersion()
  const rows = getMultiTimeframeAnalysis()
  const { bias, aligned, total } = getMarketBias()
  const timeframe = useAppStore((s) => s.timeframe)
  const setTimeframe = useAppStore((s) => s.setTimeframe)

  return (
    <Panel title="Multi-Timeframe Analysis" tag="Rule-based · unvalidated" className={className} bodyClassName="flex flex-col p-0">
      <div className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>TF</th>
              <th>Trend</th>
              <th>Momentum</th>
              <th>Bias</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.timeframe} className={cn(row.timeframe === timeframe && 'bg-accent/60')}>
                <td>
                  <button
                    type="button"
                    onClick={() => setTimeframe(row.timeframe)}
                    title={`Show ${row.timeframe} on the chart`}
                    className={cn(
                      'num rounded-sm px-1 font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50',
                      row.timeframe === timeframe ? 'text-primary' : 'text-foreground',
                    )}
                  >
                    {row.timeframe}
                  </button>
                </td>
                <td><ToneText tone={row.trend} /></td>
                <td><MomentumMeter strength={row.momentum} /></td>
                <td><ToneText tone={row.bias} /></td>
                <td className="text-muted-foreground">{row.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-auto border-t px-3.5 py-2.5 text-[11px] leading-4 text-muted-foreground">
        Weighted bias is <span className="text-foreground">{bias}</span>; {aligned} of {total} timeframes agree.
        Select a timeframe to load it on the chart.
      </p>
    </Panel>
  )
}
