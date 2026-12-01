import { Menu, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { findNavItem } from '@/app/navigation'
import { Button } from '@/components/ui/button'
import { toneOfNumber, toneText } from '@/lib/tone'
import { cn, formatPercent, formatPrice } from '@/lib/utils'
import { getMarketOverview } from '@/services/market-data'
import { useMarketStore } from '@/store/market-store'
import { DataStatusBadge } from './DataStatusBadge'
import { NotificationsMenu } from './NotificationsMenu'
import { SearchDialog } from './SearchDialog'
import { UserMenu } from './UserMenu'

export function Header({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const { pathname } = useLocation()
  const [searchOpen, setSearchOpen] = useState(false)
  const page = findNavItem(pathname)
  // Subscribing to the version re-renders the header when a new dataset arrives.
  const hasData = useMarketStore((s) => s.version > 0)
  const overview = hasData ? getMarketOverview() : null

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b bg-surface px-3 sm:px-5">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenMobileNav} aria-label="Open navigation">
        <Menu aria-hidden />
      </Button>
      <h1 className="truncate text-[15px] font-semibold tracking-tight">{page?.label ?? 'Not found'}</h1>

      <div className="flex min-w-0 items-center gap-2.5 border-l pl-3">
        <span className="num hidden text-xs font-semibold text-primary md:block">XAUUSD</span>
        {overview && (
          <>
            <span className="num hidden text-xs text-foreground md:block">{formatPrice(overview.price)}</span>
            {overview.changePercent !== null && (
              <span className={cn('num hidden text-xs md:block', toneText[toneOfNumber(overview.changePercent)])}>
                {formatPercent(overview.changePercent)}
              </span>
            )}
          </>
        )}
        <DataStatusBadge />
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="hidden h-8 w-56 items-center gap-2 rounded-md border bg-background px-2.5 text-xs text-muted-foreground outline-none transition-colors hover:border-input hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 sm:flex"
        >
          <Search className="size-3.5" aria-hidden />
          <span className="flex-1 text-left">Search pages or markets</span>
          <kbd className="num rounded-sm border px-1 text-[10px]">⌘K</kbd>
        </button>
        <Button variant="ghost" size="icon" className="sm:hidden" onClick={() => setSearchOpen(true)} aria-label="Search">
          <Search aria-hidden />
        </Button>
        <NotificationsMenu />
        <div className="hidden sm:block">
          <UserMenu variant="avatar" />
        </div>
      </div>
      <SearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
    </header>
  )
}
