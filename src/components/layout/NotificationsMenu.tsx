import { Bell } from 'lucide-react'
import { useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { describeAlertCondition } from '@/features/alerts/alert-utils'
import { useAlertStore } from '@/store/alert-store'

/** Header bell: lists alerts in the "triggered" state from the local alert store. */
export function NotificationsMenu() {
  const navigate = useNavigate()
  const alerts = useAlertStore((s) => s.alerts)
  const triggered = alerts.filter((a) => a.status === 'triggered')
  const activeCount = alerts.filter((a) => a.status === 'active').length

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications, ${triggered.length} triggered alerts`}>
          <Bell aria-hidden />
          {triggered.length > 0 && <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary" aria-hidden />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="flex items-center justify-between text-xs">
          <span className="font-medium text-foreground">Notifications</span>
          <span className="font-normal text-muted-foreground">{activeCount} active alerts</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {triggered.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-muted-foreground">
            No triggered alerts. Alerts are not evaluated against market data yet.
          </p>
        ) : (
          triggered.map((alert) => (
            <DropdownMenuItem key={alert.id} onSelect={() => navigate('/alerts')} className="flex-col items-start gap-0.5">
              <span className="text-xs font-medium text-foreground">{alert.name}</span>
              <span className="text-[11px] text-muted-foreground">{describeAlertCondition(alert)} · sample state</span>
            </DropdownMenuItem>
          ))
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/alerts')}>Manage alerts</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
