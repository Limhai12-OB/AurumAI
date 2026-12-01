import { Panel } from '@/components/shared/Panel'
import { ToneBadge } from '@/components/shared/ToneBadge'
import { cn } from '@/lib/utils'
import { getIndicatorReadings } from '@/services/market-data'
import { useMarketVersion, useSourceTag } from '@/store/market-store'
import type { Timeframe } from '@/types'

interface IndicatorPanelProps {
  timeframe: Timeframe
  /** Two-column grid for wide placements. */
  columns?: 1 | 2
  className?: string
}

export function IndicatorPanel({ timeframe, columns = 1, className }: IndicatorPanelProps) {
  useMarketVersion()
  const tag = useSourceTag()
  const readings = getIndicatorReadings(timeframe)
  return (
    <Panel
      title="Technical Indicators"
      tag={tag}
      className={className}
      bodyClassName="p-0"
      actions={<span className="num text-[11px] text-muted-foreground">{timeframe}</span>}
    >
      <ul className={cn('grid', columns === 2 && 'md:grid-cols-2')}>
        {readings.map((reading) => (
          <li key={reading.id} className="border-b px-3.5 py-2.5 last:border-b-0 md:[&:nth-last-child(2)]:data-[cols=2]:border-b-0" data-cols={columns}>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-foreground">{reading.name}</span>
              <ToneBadge tone={reading.status} label={reading.statusLabel} />
            </div>
            <div className="num mt-1 text-sm text-foreground">{reading.value}</div>
            <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{reading.interpretation}</p>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
