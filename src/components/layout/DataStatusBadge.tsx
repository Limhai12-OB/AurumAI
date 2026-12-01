import { Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { formatAge, presentDataStatus, type StatusTone } from '@/lib/data-status'
import { cn, formatLocalDateTime, formatUtcDateTime } from '@/lib/utils'
import { useMarketStore } from '@/store/market-store'

const dotStyle: Record<Exclude<StatusTone, 'busy'>, string> = {
  live: 'bg-bull',
  warn: 'bg-primary',
  error: 'bg-bear',
  // Hollow ring: demo data must never look like a live connection.
  demo: 'border border-primary bg-transparent',
}
const labelStyle: Record<StatusTone, string> = {
  live: 'text-foreground',
  warn: 'text-primary',
  error: 'text-bear',
  demo: 'text-primary',
  busy: 'text-muted-foreground',
}
const noticeStyle = { ok: 'text-muted-foreground', warn: 'text-primary', error: 'text-bear' }

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="eyebrow shrink-0">{label}</dt>
      <dd className="num min-w-0 text-right text-xs text-foreground">{value}</dd>
    </div>
  )
}

/** Header indicator for where market data comes from, how fresh it is, and a manual refresh. */
export function DataStatusBadge() {
  const { status, phase, error, backendUnreachable, refreshing, notice, refresh } = useMarketStore()
  const view = presentDataStatus(status, { loading: phase === 'loading', refreshing, backendUnreachable })
  const lastUpdate = status?.lastSuccessfulUpdate ? Date.parse(status.lastSuccessfulUpdate) : null
  const latestCandle = status?.latestCandleTime ? Date.parse(status.latestCandleTime) / 1000 : null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Market data status: ${view.label}`}
        className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {view.tone === 'busy' ? (
          <Loader2 className="size-3 animate-spin text-muted-foreground" aria-hidden />
        ) : (
          <span className={cn('size-2 rounded-full', dotStyle[view.tone])} aria-hidden />
        )}
        <span className={labelStyle[view.tone]}>{view.label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80 p-3.5">
        <div className="mb-1 text-xs font-semibold text-foreground">Market data</div>
        <p className="mb-2.5 text-[11px] leading-4 text-muted-foreground">
          {backendUnreachable
            ? `${error ?? 'The backend is not reachable.'}${status ? ' Showing the data loaded earlier.' : ''}`
            : (status?.message ?? error ?? 'Waiting for the backend.')}
        </p>
        {status && (
          <dl className="divide-y border-y">
            <Row label="Provider" value={status.provider} />
            <Row label="Mode" value={status.mode === 'DEMO' ? 'Demo (simulated)' : 'Provider data, polled'} />
            <Row label="Status" value={view.label} />
            <Row label="Last update" value={lastUpdate === null ? '—' : formatLocalDateTime(lastUpdate)} />
            {status.mode === 'LIVE' && <Row label="Freshness" value={formatAge(status.ageSeconds)} />}
            <Row label="Latest candle" value={latestCandle === null ? '—' : formatUtcDateTime(latestCandle)} />
            {status.marketOpen !== null && <Row label="Market" value={status.marketOpen ? 'Open (approx.)' : 'Closed (approx.)'} />}
          </dl>
        )}
        <div className="mt-3 flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={refreshing}>
            {refreshing ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
            {refreshing ? 'Refreshing…' : 'Refresh data'}
          </Button>
          {notice && <span className={cn('min-w-0 text-[11px] leading-4', noticeStyle[notice.tone])} role="status">{notice.text}</span>}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
