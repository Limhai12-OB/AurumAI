import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { NavLink } from 'react-router'
import { NAV_ITEMS } from '@/app/navigation'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/store/app-store'
import { useMarketStore } from '@/store/market-store'
import { Logo } from './Logo'
import { UserMenu } from './UserMenu'

interface SidebarContentProps {
  collapsed?: boolean
  onNavigate?: () => void
}

/** Navigation body shared by the desktop sidebar and the mobile drawer. */
export function SidebarContent({ collapsed = false, onNavigate }: SidebarContentProps) {
  const mode = useMarketStore((s) => (s.status && s.status.status !== 'UNAVAILABLE' ? s.status.mode : null))
  const unreachable = useMarketStore((s) => s.backendUnreachable)
  return (
    <div className="flex h-full flex-col">
      <div className={cn('flex h-14 shrink-0 items-center border-b', collapsed ? 'justify-center' : 'px-4')}>
        <Logo compact={collapsed} />
      </div>
      <nav aria-label="Primary" className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {!collapsed && <div className="eyebrow px-2 pt-2 pb-1.5">Workspace</div>}
        {NAV_ITEMS.map(({ path, label, icon: Icon }) => {
          const link = (
            <NavLink
              to={path}
              end={path === '/'}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'group relative flex h-8 items-center gap-2.5 rounded-md text-[13px] text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50',
                  collapsed ? 'justify-center' : 'px-2.5',
                  isActive && 'bg-accent font-medium text-foreground',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-primary" aria-hidden />}
                  <Icon className={cn('size-4 shrink-0', isActive && 'text-primary')} aria-hidden />
                  {collapsed ? <span className="sr-only">{label}</span> : <span className="truncate">{label}</span>}
                </>
              )}
            </NavLink>
          )
          return collapsed ? (
            <Tooltip key={path}>
              <TooltipTrigger asChild>{link}</TooltipTrigger>
              <TooltipContent side="right" sideOffset={8}>{label}</TooltipContent>
            </Tooltip>
          ) : (
            <div key={path}>{link}</div>
          )
        })}
      </nav>
      {!collapsed && (
        <div className="mx-3 mb-3 rounded-md border border-dashed px-3 py-2.5">
          <div className="eyebrow text-primary">{mode === 'LIVE' ? 'Phase 3 · Market data' : mode === 'DEMO' ? 'Phase 3 · Demo mode' : 'Phase 3 · No data'}</div>
          <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
            {mode === 'LIVE'
              ? 'Candles and indicators come from the market data provider. Model predictions carry their own status; scenarios and AI analysis are unvalidated demos.'
              : mode === 'DEMO'
                ? 'No provider key is configured, so prices are simulated and any model output is a demo.'
                : unreachable
                  ? 'The backend is not reachable, so no market data can be shown.'
                  : 'No market data is available yet. Open the status indicator in the header for details.'}
          </p>
        </div>
      )}
      <div className="border-t p-2">
        <UserMenu variant="row" collapsed={collapsed} />
      </div>
    </div>
  )
}

/** Desktop sidebar. Hidden below the `lg` breakpoint, where the header opens a drawer instead. */
export function Sidebar() {
  const collapsed = useAppStore((s) => s.sidebarCollapsed)
  const toggleSidebar = useAppStore((s) => s.toggleSidebar)
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose
  return (
    <aside
      className={cn(
        'relative hidden shrink-0 border-r bg-surface transition-[width] duration-200 lg:block',
        collapsed ? 'w-14' : 'w-56',
      )}
    >
      <SidebarContent collapsed={collapsed} />
      <button
        type="button"
        onClick={toggleSidebar}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        className="absolute top-[18px] -right-2.5 z-10 flex size-5 items-center justify-center rounded-sm border bg-card text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <ToggleIcon className="size-3" aria-hidden />
      </button>
    </aside>
  )
}
