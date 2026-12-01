import { CloudOff, Loader2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useMarketStore } from '@/store/market-store'
import { EmptyState } from './EmptyState'

/**
 * Renders market-data pages only once a dataset is loaded. While loading or when the backend
 * cannot provide data it shows that state instead — the app never substitutes made-up prices.
 */
export function MarketDataGate({ children }: { children: ReactNode }) {
  const phase = useMarketStore((s) => s.phase)
  const error = useMarketStore((s) => s.error)
  const backendUnreachable = useMarketStore((s) => s.backendUnreachable)
  const load = useMarketStore((s) => s.load)

  if (phase === 'ready') return <>{children}</>

  if (phase === 'loading') {
    return (
      <div className="space-y-3 xl:space-y-4" role="status" aria-label="Loading market data">
        <div className="h-[86px] animate-pulse rounded-md border bg-card" />
        <div className="flex h-[440px] items-center justify-center gap-2 rounded-md border bg-card text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Loading XAUUSD market data…
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-md border bg-card">
      <EmptyState
        icon={CloudOff}
        title="Market data unavailable"
        description={error ?? 'Market data could not be loaded.'}
        className="min-h-[440px]"
        action={
          <div className="flex flex-col items-center gap-3">
            <Button variant="outline" size="sm" onClick={() => void load()}>Try again</Button>
            {backendUnreachable && (
              <p className="max-w-md text-[11px] leading-4 text-muted-foreground">
                The AurumAI backend is not responding. Start it with{' '}
                <code className="num text-foreground">docker compose up -d</code> or run it from{' '}
                <code className="num text-foreground">backend/</code> (see the README). No prices are shown
                rather than showing invented ones.
              </p>
            )}
          </div>
        }
      />
    </div>
  )
}
