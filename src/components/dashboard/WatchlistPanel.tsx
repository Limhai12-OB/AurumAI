import { Lock } from 'lucide-react'
import { Link } from 'react-router'
import { Panel } from '@/components/shared/Panel'
import { Sparkline } from '@/components/shared/Sparkline'
import { toneOfNumber, toneText } from '@/lib/tone'
import { cn, formatPercent, formatPrice } from '@/lib/utils'
import { getWatchlist } from '@/services/market-data'
import { useMarketVersion } from '@/store/market-store'

export function WatchlistPanel({ className }: { className?: string }) {
  useMarketVersion()
  const items = getWatchlist()
  return (
    <Panel title="Watchlist" tag="Locked rows are placeholders" className={className} bodyClassName="flex flex-col p-0">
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
                <span className={cn('num block text-[11px]', item.changePercent === null ? 'text-muted-foreground' : toneText[toneOfNumber(item.changePercent)])}>
                  {item.changePercent === null ? '—' : formatPercent(item.changePercent)}
                </span>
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
        XAUUSD is the only connected instrument. Locked rows are static placeholder values, not market data.
      </p>
    </Panel>
  )
}
