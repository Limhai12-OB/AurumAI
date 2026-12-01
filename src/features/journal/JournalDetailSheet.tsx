import { Pencil, Trash2 } from 'lucide-react'
import { SimTag } from '@/components/shared/SimTag'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { cn, formatCurrency, formatIsoDate, formatLocalDateTime, formatPrice } from '@/lib/utils'
import type { JournalEntry } from '@/types'
import { computePnl, computeRMultiple, computeRisk, getOutcome } from './journal-utils'

interface JournalDetailSheetProps {
  entry: JournalEntry | null
  onOpenChange: (open: boolean) => void
  onEdit: (entry: JournalEntry) => void
  onDelete: (entry: JournalEntry) => void
}

export function JournalDetailSheet({ entry, onOpenChange, onEdit, onDelete }: JournalDetailSheetProps) {
  const pnl = entry ? computePnl(entry) : null
  const rMultiple = entry ? computeRMultiple(entry) : null
  const rows = entry
    ? [
        { label: 'Trade date', value: formatIsoDate(entry.date) },
        { label: 'Instrument', value: entry.instrument },
        { label: 'Entry price', value: formatPrice(entry.entryPrice) },
        { label: 'Exit price', value: entry.exitPrice === null ? 'Open' : formatPrice(entry.exitPrice) },
        { label: 'Stop loss', value: formatPrice(entry.stopLoss) },
        { label: 'Take profit', value: formatPrice(entry.takeProfit) },
        { label: 'Position size', value: `${entry.size} lots` },
        { label: 'Risk', value: formatCurrency(computeRisk(entry)) },
        { label: 'R multiple', value: rMultiple === null ? '—' : `${rMultiple.toFixed(2)}R` },
        { label: 'Last updated', value: formatLocalDateTime(entry.updatedAt) },
      ]
    : []

  return (
    <Sheet open={entry !== null} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 sm:max-w-md">
        {entry && (
          <>
            <SheetHeader className="border-b">
              <SheetTitle className="flex items-center gap-2">
                <span className={cn('num', entry.direction === 'LONG' ? 'text-bull' : 'text-bear')}>{entry.direction}</span>
                XAUUSD
                {entry.sample && <SimTag label="Sample" />}
              </SheetTitle>
              <SheetDescription>{formatIsoDate(entry.date)} · {getOutcome(entry)}</SheetDescription>
            </SheetHeader>
            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              <div className="rounded-md border bg-background px-3.5 py-3">
                <div className="eyebrow">Profit / loss</div>
                <div className={cn('num mt-1 text-2xl font-medium', pnl === null ? 'text-muted-foreground' : pnl >= 0 ? 'text-bull' : 'text-bear')}>
                  {pnl === null ? 'Open' : formatCurrency(pnl, true)}
                </div>
              </div>
              <dl className="divide-y rounded-md border">
                {rows.map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-3 px-3 py-2">
                    <dt className="eyebrow">{row.label}</dt>
                    <dd className="num text-xs text-foreground">{row.value}</dd>
                  </div>
                ))}
              </dl>
              <div>
                <div className="eyebrow mb-1.5">Notes</div>
                <p className="whitespace-pre-wrap text-xs leading-5 text-foreground">{entry.notes || <span className="text-muted-foreground">No notes recorded.</span>}</p>
              </div>
            </div>
            <SheetFooter className="flex-row border-t">
              <Button variant="outline" className="flex-1" onClick={() => onEdit(entry)}><Pencil aria-hidden /> Edit</Button>
              <Button variant="destructive" className="flex-1" onClick={() => onDelete(entry)}><Trash2 aria-hidden /> Delete</Button>
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
