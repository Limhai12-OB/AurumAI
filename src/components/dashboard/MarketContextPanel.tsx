import { Panel } from '@/components/shared/Panel'
import { ToneBadge } from '@/components/shared/ToneBadge'
import { cn } from '@/lib/utils'
import { getMarketContext } from '@/services/mock-analysis'
import { useMarketVersion } from '@/store/market-store'

const impactStyle = {
  High: 'border-bear/30 bg-bear/10 text-bear',
  Medium: 'border-primary/30 bg-primary/10 text-primary',
  Low: 'border-border bg-muted text-muted-foreground',
}

export function MarketContextPanel({ className }: { className?: string }) {
  useMarketVersion()
  const context = getMarketContext()
  return (
    <Panel title="Market Activity" tag="Demo context" className={className} bodyClassName="flex flex-col gap-3.5">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="eyebrow mb-1">Session</div>
          <div className="text-xs font-medium text-foreground">{context.session}</div>
          <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{context.sessionNote}</p>
        </div>
        <div>
          <div className="eyebrow mb-1">Volatility</div>
          <div className="text-xs font-medium text-foreground">{context.volatility}</div>
          <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{context.volatilityNote}</p>
        </div>
      </div>

      <div className="border-t pt-3">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="eyebrow">USD context (placeholder)</span>
          <ToneBadge tone={context.usdContext.tone} label={context.usdContext.label} />
        </div>
        <p className="text-[11px] leading-4 text-muted-foreground">{context.usdContext.note}</p>
      </div>

      <div className="border-t pt-3">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="eyebrow">Gold sentiment (placeholder)</span>
          <span className="text-xs text-foreground">{context.sentiment.label}</span>
        </div>
        <div className="flex h-1.5 overflow-hidden rounded-full" role="img" aria-label={`${context.sentiment.bullishPercent} percent bullish`}>
          <div className="bg-bull" style={{ width: `${context.sentiment.bullishPercent}%` }} />
          <div className="flex-1 bg-bear" />
        </div>
        <div className="num mt-1 flex justify-between text-[11px]">
          <span className="text-bull">{context.sentiment.bullishPercent}% bullish</span>
          <span className="text-bear">{100 - context.sentiment.bullishPercent}% bearish</span>
        </div>
        <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{context.sentiment.note}</p>
      </div>

      <div className="border-t pt-3">
        <div className="eyebrow mb-1.5">Placeholder economic events</div>
        <ul className="divide-y rounded-md border">
          {context.events.map((event) => (
            <li key={event.id} className="flex items-center gap-3 px-3 py-2">
              <span className="num w-20 shrink-0 text-[11px] text-muted-foreground">{event.when}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs text-foreground">{event.name}</span>
                <span className="block truncate text-[11px] text-muted-foreground">{event.currency} · {event.note}</span>
              </span>
              <span className={cn('rounded-sm border px-1.5 py-0.5 text-[10px] font-medium leading-3', impactStyle[event.impact])}>{event.impact}</span>
            </li>
          ))}
        </ul>
        <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">
          Placeholder events with relative offsets (T = latest candle). These are not real scheduled releases.
        </p>
      </div>
    </Panel>
  )
}
