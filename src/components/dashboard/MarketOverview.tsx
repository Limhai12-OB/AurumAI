import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { SimTag } from '@/components/shared/SimTag'
import { formatAge } from '@/lib/data-status'
import { ToneBadge } from '@/components/shared/ToneBadge'
import { toneDot, toneOfNumber, toneText } from '@/lib/tone'
import { cn, formatLocalDateTime, formatPercent, formatPrice, formatSigned, formatUtcDateTime } from '@/lib/utils'
import { getMarketOverview } from '@/services/market-data'
import { useMarketStore, useMarketVersion, useSourceTag } from '@/store/market-store'
import type { Session } from '@/types'

const SESSIONS: Session[] = ['Asian', 'London', 'New York']

function Cell({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col justify-center gap-1.5 px-4 py-3', className)}>
      <div className="eyebrow">{label}</div>
      <div className="min-w-0 text-xs text-foreground">{children}</div>
    </div>
  )
}

export function MarketOverview() {
  useMarketVersion()
  const status = useMarketStore((s) => s.status)
  const tag = useSourceTag()
  const o = getMarketOverview()
  const tone = toneOfNumber(o.change ?? 0)
  const Arrow = (o.change ?? 0) >= 0 ? ArrowUpRight : ArrowDownRight
  const hasRange = o.dayHigh !== null && o.dayLow !== null
  const rangePosition = hasRange && o.dayHigh! > o.dayLow!
    ? Math.min(100, Math.max(0, ((o.price - o.dayLow!) / (o.dayHigh! - o.dayLow!)) * 100))
    : 50
  const lastUpdate = status?.lastSuccessfulUpdate ? Date.parse(status.lastSuccessfulUpdate) : null

  return (
    <section className="relative overflow-hidden rounded-md border bg-card" aria-label="Market overview">
      <span className={cn('absolute inset-y-0 left-0 w-0.5', toneDot[o.trend])} aria-hidden />
      <div className="grid grid-cols-2 divide-border sm:grid-cols-3 lg:grid-cols-[minmax(250px,1.3fr)_auto_auto_auto_minmax(215px,1fr)_auto] lg:divide-x">
        <div className="col-span-2 flex flex-wrap items-center gap-x-6 gap-y-2 border-b px-4 py-3 sm:col-span-3 lg:col-span-1 lg:border-b-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="num text-sm font-semibold text-primary">{o.symbol}</span>
              <SimTag label={tag} />
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">{o.name}</div>
          </div>
          <div>
            <div className="num text-[26px] font-medium leading-8 tracking-tight text-foreground">{formatPrice(o.price)}</div>
            {o.change !== null && o.changePercent !== null ? (
              <div className={cn('num flex items-center gap-1 text-xs', toneText[tone])}>
                <Arrow className="size-3.5" aria-hidden />
                {formatSigned(o.change)} <span className="opacity-80">({formatPercent(o.changePercent)})</span>
                <span className="ml-1 font-sans text-[11px] text-muted-foreground">vs prior daily close</span>
              </div>
            ) : (
              <div className="text-[11px] text-muted-foreground">Daily change unavailable</div>
            )}
          </div>
        </div>

        <Cell label="Trend"><ToneBadge tone={o.trend} /></Cell>
        <Cell label="Volatility">
          <span className="flex items-center gap-2">
            <span className="flex items-end gap-0.5" aria-hidden>
              {(['Low', 'Moderate', 'High'] as const).map((level, i) => (
                <span
                  key={level}
                  className={cn('w-1 rounded-[1px]', i <= ['Low', 'Moderate', 'High'].indexOf(o.volatility) ? 'bg-primary' : 'bg-input')}
                  style={{ height: 5 + i * 3 }}
                />
              ))}
            </span>
            {o.volatility}
          </span>
        </Cell>
        <Cell label="Session">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {o.session === 'Closed' ? (
              <span className="text-muted-foreground">Closed</span>
            ) : (
              SESSIONS.map((session) => (
                <span key={session} className={cn('flex items-center gap-1', session === o.session ? 'text-foreground' : 'text-muted-foreground/60')}>
                  <span className={cn('size-1.5 rounded-full', session === o.session ? 'bg-bull' : 'bg-input')} aria-hidden />
                  {session}
                </span>
              ))
            )}
          </span>
        </Cell>
        <Cell label="Day range" className="col-span-2 sm:col-span-1">
          {hasRange ? (
            <span className="num flex items-center gap-2 text-[11px]">
              {formatPrice(o.dayLow!)}
              <span className="relative h-1 min-w-10 flex-1 rounded-full bg-input" aria-hidden>
                <span className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary" style={{ left: `${rangePosition}%` }} />
              </span>
              {formatPrice(o.dayHigh!)}
            </span>
          ) : (
            <span className="text-[11px] text-muted-foreground">Unavailable</span>
          )}
        </Cell>
        <Cell label="Latest candle" className="col-span-2 sm:col-span-2 lg:col-span-1">
          <span className="num block text-[11px] text-foreground">{formatUtcDateTime(o.asOf)}</span>
          <span className="block text-[11px] text-muted-foreground">
            {status?.mode === 'DEMO'
              ? 'Frozen demo dataset'
              : lastUpdate !== null
                ? `Collected ${formatAge(status?.ageSeconds ?? null)} · ${formatLocalDateTime(lastUpdate).slice(-5)}`
                : 'Not collected yet'}
          </span>
        </Cell>
      </div>
    </section>
  )
}
