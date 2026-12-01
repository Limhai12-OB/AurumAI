import { Menu, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { findNavItem } from '@/app/navigation'
import { SimTag } from '@/components/shared/SimTag'
import { Button } from '@/components/ui/button'
import { toneOfNumber, toneText } from '@/lib/tone'
import { cn, formatPercent, formatPrice } from '@/lib/utils'
import { getMarketOverview } from '@/services/mock-market-data'
import { NotificationsMenu } from './NotificationsMenu'
import { SearchDialog } from './SearchDialog'
import { UserMenu } from './UserMenu'

export function Header({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const { pathname } = useLocation()
  const [searchOpen, setSearchOpen] = useState(false)
  const page = findNavItem(pathname)
  const overview = getMarketOverview()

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

      <div className="hidden items-center gap-2.5 border-l pl-3 md:flex">
        <span className="num text-xs font-semibold text-primary">{overview.symbol}</span>
        <span className="num text-xs text-foreground">{formatPrice(overview.price)}</span>
        <span className={cn('num text-xs', toneText[toneOfNumber(overview.change)])}>{formatPercent(overview.changePercent)}</span>
        <SimTag />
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
