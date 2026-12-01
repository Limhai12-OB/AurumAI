import { ChevronsUpDown, Database, LogOut, Settings } from 'lucide-react'
import { useNavigate } from 'react-router'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

const DEMO_USER = { name: 'Demo Trader', workspace: 'Demo workspace', initials: 'DT' }

function Avatar({ className }: { className?: string }) {
  return (
    <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-[11px] font-semibold text-primary', className)}>
      {DEMO_USER.initials}
    </span>
  )
}

/** Account menu. `variant="row"` renders the sidebar profile area, `"avatar"` the header button. */
export function UserMenu({ variant, collapsed = false }: { variant: 'row' | 'avatar'; collapsed?: boolean }) {
  const navigate = useNavigate()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Account menu"
        className={cn(
          'rounded-md outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50',
          variant === 'row' ? 'flex w-full items-center gap-2.5 p-1.5 text-left' : 'p-0.5',
        )}
      >
        <Avatar />
        {variant === 'row' && !collapsed && (
          <>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-xs font-medium text-foreground">{DEMO_USER.name}</span>
              <span className="block truncate text-[11px] text-muted-foreground">{DEMO_USER.workspace}</span>
            </span>
            <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={variant === 'row' ? 'start' : 'end'} side={variant === 'row' ? 'top' : 'bottom'} className="w-56">
        <DropdownMenuLabel className="leading-tight">
          <span className="block text-xs font-medium text-foreground">{DEMO_USER.name}</span>
          <span className="block text-[11px] font-normal text-muted-foreground">{DEMO_USER.workspace} · local only</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/settings')}>
          <Settings aria-hidden /> Settings
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate('/settings#application')}>
          <Database aria-hidden /> Data &amp; AI providers
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled>
          <LogOut aria-hidden /> Sign out — no accounts in Phase 1
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
