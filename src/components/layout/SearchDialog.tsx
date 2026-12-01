import { CornerDownLeft, Lock, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { NAV_ITEMS } from '@/app/navigation'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

interface SearchDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

const OTHER_MARKETS = ['XAGUSD', 'EURUSD', 'DXY', 'BTCUSD']

/** Quick navigation and market search. XAUUSD is the only market in Phase 1. */
export function SearchDialog({ open, onOpenChange }: SearchDialogProps) {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [highlighted, setHighlighted] = useState(0)

  useEffect(() => {
    if (open) {
      setQuery('')
      setHighlighted(0)
    }
  }, [open])

  const term = query.trim().toLowerCase()
  const results = useMemo(() => {
    const pages = NAV_ITEMS.map((item) => ({ ...item, group: 'Pages' }))
    const market = { path: '/analysis', label: 'XAUUSD', description: 'Gold / US Dollar — open Market Analysis', icon: Search, group: 'Markets' }
    return [market, ...pages].filter((r) => !term || `${r.label} ${r.description}`.toLowerCase().includes(term))
  }, [term])
  const lockedMarkets = term ? OTHER_MARKETS.filter((m) => m.toLowerCase().includes(term)) : []

  const go = (path: string) => {
    navigate(path)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="top-[18%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">Search pages and markets</DialogDescription>
        <div className="flex items-center gap-2.5 border-b px-3.5">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setHighlighted(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setHighlighted((i) => Math.min(i + 1, results.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setHighlighted((i) => Math.max(i - 1, 0))
              } else if (e.key === 'Enter' && results[highlighted]) {
                go(results[highlighted].path)
              }
            }}
            placeholder="Search pages or markets…"
            aria-label="Search pages or markets"
            className="h-11 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5">
          {results.length === 0 && lockedMarkets.length === 0 && (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">No matches for “{query}”.</p>
          )}
          {results.map((result, index) => (
            <button
              key={`${result.group}-${result.label}`}
              type="button"
              onClick={() => go(result.path)}
              onMouseEnter={() => setHighlighted(index)}
              className={cn(
                'flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left outline-none',
                index === highlighted && 'bg-accent',
              )}
            >
              <result.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium text-foreground">{result.label}</span>
                <span className="block truncate text-[11px] text-muted-foreground">{result.description}</span>
              </span>
              <span className="eyebrow">{result.group}</span>
              {index === highlighted && <CornerDownLeft className="size-3.5 text-muted-foreground" aria-hidden />}
            </button>
          ))}
          {lockedMarkets.map((symbol) => (
            <div key={symbol} className="flex items-center gap-3 px-2.5 py-2 opacity-60">
              <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="flex-1 text-[13px] text-foreground">{symbol}</span>
              <span className="text-[11px] text-muted-foreground">Not available — XAUUSD only in Phase 1</span>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
