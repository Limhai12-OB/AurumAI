import { Lock } from 'lucide-react'
import { Link } from 'react-router'
import { Panel } from '@/components/shared/Panel'
import { Sparkline } from '@/components/shared/Sparkline'
import { toneOfNumber, toneText } from '@/lib/tone'
import { cn, formatPercent, formatPrice } from '@/lib/utils'
import { getWatchlist } from '@/services/mock-market-data'

export function WatchlistPanel({ className }: { className?: string }) {
  const items = getWatchlist()
  return (
    <Panel title="Watchlist" tag="Demo values" className={className} bodyClassName="flex flex-col p-0">
      <ul className="divide-y">
        {items.map((item) => {
          const row = (
            <>
              <span className="min-w-0 flex-1">
                <span className={cn('num flex items-center gap-1.5 text-xs font-medium', item.active ? 'text-primary' : 'text-foreground')}>
                  {item.symbol}
                  {!item.active && <Lock className="size-3 text-muted-foreground" aria-label="Context only" />}
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">{item.name}</span>
              </span>
              <Sparkline values={item.sparkline} className={cn(!item.active && 'opacity-60')} />
              <span className="w-20 text-right">
                <span className="num block text-xs text-foreground">{formatPrice(item.price, item.decimals)}</span>
                <span className={cn('num block text-[11px]', toneText[toneOfNumber(item.changePercent)])}>{formatPercent(item.changePercent)}</span>
              </span>
            </>
          )
          return (
            <li key={item.symbol}>
              {item.active ? (
                <Link to="/analysis" className="flex items-center gap-3 px-3.5 py-2.5 outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50">
                  {row}
                </Link>
              ) : (
                <div className="flex items-center gap-3 px-3.5 py-2.5">{row}</div>
              )}
            </li>
          )
        })}
      </ul>
      <p className="mt-auto border-t px-3.5 py-2.5 text-[11px] leading-4 text-muted-foreground">
        XAUUSD is the only analysable instrument in Phase 1. Locked rows are static context values.
      </p>
    </Panel>
  )
}
