import { Panel } from '@/components/shared/Panel'
import { ToneBadge } from '@/components/shared/ToneBadge'
import { cn, formatPrice, formatSigned, formatUtcDateTime } from '@/lib/utils'
import { getMarketStructure } from '@/services/market-data'
import { useMarketVersion, useSourceTag } from '@/store/market-store'
import type { PriceZone, SwingPoint } from '@/types'

function ZoneRow({ zone, label, price, kind }: { zone: PriceZone; label: string; price: number; kind: 'support' | 'resistance' }) {
  const mid = (zone.low + zone.high) / 2
  return (
    <li className={cn('flex items-center gap-3 border-l-2 px-3 py-1.5', kind === 'resistance' ? 'border-bear bg-bear/[0.06]' : 'border-bull bg-bull/[0.06]')}>
      <span className={cn('num w-6 text-[11px] font-medium', kind === 'resistance' ? 'text-bear' : 'text-bull')}>{label}</span>
      <span className="num flex-1 text-xs text-foreground">{formatPrice(zone.low)} – {formatPrice(zone.high)}</span>
      <span className="num text-[11px] text-muted-foreground">{formatSigned(mid - price)}</span>
      <span className="w-14 text-right text-[11px] text-muted-foreground">{zone.touches} {zone.touches === 1 ? 'touch' : 'touches'}</span>
    </li>
  )
}

function SwingList({ title, points, tone }: { title: string; points: SwingPoint[]; tone: string }) {
  return (
    <div className="min-w-0">
      <div className="eyebrow mb-1.5">{title}</div>
      {points.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">None detected.</p>
      ) : (
        <ul className="space-y-1">
          {points.map((point) => (
            <li key={point.time} className="flex items-baseline justify-between gap-2">
              <span className={cn('num text-xs', tone)}>{formatPrice(point.price)}</span>
              <span className="num truncate text-[10.5px] text-muted-foreground">{formatUtcDateTime(point.time).slice(0, 6)} {formatUtcDateTime(point.time).slice(12, 17)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function MarketStructurePanel({ className }: { className?: string }) {
  useMarketVersion()
  const tag = useSourceTag()
  const s = getMarketStructure('1h')
  const breakoutTone = s.breakout.status === 'Breakout above' ? 'bullish' : s.breakout.status === 'Breakdown below' ? 'bearish' : 'neutral'

  return (
    <Panel
      title="Market Structure"
      tag={`${tag} · pivot rule`}
      className={className}
      bodyClassName="flex flex-col gap-3.5"
      actions={<span className="num text-[11px] text-muted-foreground">{s.timeframe}</span>}
    >
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="eyebrow mb-1.5">Structure trend</div>
          <ToneBadge tone={s.trend} />
          <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">{s.trendLabel}</p>
        </div>
        <div>
          <div className="eyebrow mb-1.5">Breakout status</div>
          <ToneBadge tone={breakoutTone} label={s.breakout.status} />
          <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">
            Range <span className="num">{formatPrice(s.breakout.rangeLow)} – {formatPrice(s.breakout.rangeHigh)}</span>
          </p>
        </div>
      </div>

      <div>
        <div className="eyebrow mb-1.5">Support &amp; resistance zones</div>
        <ul className="overflow-hidden rounded-md border">
          {s.resistance.length === 0 && <li className="px-3 py-1.5 text-[11px] text-muted-foreground">No resistance zone above price in the lookback.</li>}
          {[...s.resistance].reverse().map((zone, i, all) => (
            <ZoneRow key={zone.low} zone={zone} label={`R${all.length - i}`} price={s.price} kind="resistance" />
          ))}
          <li className="flex items-center gap-3 border-y border-l-2 border-l-foreground bg-accent px-3 py-1.5">
            <span className="w-6 text-[11px] text-muted-foreground">Now</span>
            <span className="num flex-1 text-xs font-medium text-foreground">{formatPrice(s.price)}</span>
            <span className="text-[11px] text-muted-foreground">latest price</span>
          </li>
          {s.support.map((zone, i) => (
            <ZoneRow key={zone.low} zone={zone} label={`S${i + 1}`} price={s.price} kind="support" />
          ))}
          {s.support.length === 0 && <li className="px-3 py-1.5 text-[11px] text-muted-foreground">No support zone below price in the lookback.</li>}
        </ul>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <SwingList title="Swing highs" points={s.swingHighs} tone="text-bear" />
        <SwingList title="Swing lows" points={s.swingLows} tone="text-bull" />
      </div>
    </Panel>
  )
}
