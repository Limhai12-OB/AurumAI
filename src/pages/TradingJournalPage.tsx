import { BookOpenText, Eye, FilterX, Pencil, Plus, Search, SearchX, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { EmptyState } from '@/components/shared/EmptyState'
import { NativeSelect } from '@/components/shared/NativeSelect'
import { Panel } from '@/components/shared/Panel'
import { SimTag } from '@/components/shared/SimTag'
import { StatCard } from '@/components/shared/StatCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { JournalDetailSheet } from '@/features/journal/JournalDetailSheet'
import { JournalFormDialog } from '@/features/journal/JournalFormDialog'
import { computePnl, computeRisk, getOutcome, type TradeOutcome } from '@/features/journal/journal-utils'
import { toneOfNumber } from '@/lib/tone'
import { cn, formatCurrency, formatIsoDate, formatPrice } from '@/lib/utils'
import { useJournalStore } from '@/store/journal-store'
import type { JournalEntry, TradeDirection } from '@/types'

const outcomeStyle: Record<TradeOutcome, string> = {
  win: 'border-bull/30 bg-bull/10 text-bull',
  loss: 'border-bear/30 bg-bear/10 text-bear',
  breakeven: 'border-border bg-muted text-muted-foreground',
  open: 'border-primary/30 bg-primary/10 text-primary',
}

export default function TradingJournalPage() {
  const { entries, addEntry, updateEntry, removeEntry, restoreSamples } = useJournalStore()
  const [query, setQuery] = useState('')
  const [direction, setDirection] = useState<TradeDirection | 'all'>('all')
  const [outcome, setOutcome] = useState<TradeOutcome | 'all'>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<JournalEntry | null>(null)
  const [viewingId, setViewingId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<JournalEntry | null>(null)

  const sorted = useMemo(() => [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt), [entries])
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    return sorted.filter(
      (e) =>
        (direction === 'all' || e.direction === direction) &&
        (outcome === 'all' || getOutcome(e) === outcome) &&
        (!term || e.notes.toLowerCase().includes(term) || e.date.includes(term)),
    )
  }, [sorted, query, direction, outcome])

  const stats = useMemo(() => {
    const closed = entries.filter((e) => e.exitPrice !== null)
    const wins = closed.filter((e) => (computePnl(e) ?? 0) > 0).length
    return {
      total: entries.length,
      open: entries.length - closed.length,
      winRate: closed.length ? (wins / closed.length) * 100 : null,
      netPnl: closed.reduce((sum, e) => sum + (computePnl(e) ?? 0), 0),
    }
  }, [entries])

  const viewing = entries.find((e) => e.id === viewingId) ?? null
  const isFiltered = query !== '' || direction !== 'all' || outcome !== 'all'
  const clearFilters = () => {
    setQuery('')
    setDirection('all')
    setOutcome('all')
  }
  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }
  const openEdit = (entry: JournalEntry) => {
    setViewingId(null)
    setEditing(entry)
    setFormOpen(true)
  }

  return (
    <div className="space-y-3 xl:space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:gap-4">
        <StatCard label="Journal entries" value={stats.total} hint={`${stats.open} open`} />
        <StatCard label="Win rate" value={stats.winRate === null ? '—' : `${stats.winRate.toFixed(0)}%`} hint="Closed trades" />
        <StatCard label="Net profit / loss" value={formatCurrency(stats.netPnl, true)} tone={toneOfNumber(stats.netPnl)} hint="Closed trades" />
        <StatCard label="Storage" value={<span className="font-sans text-base">This browser</span>} hint="localStorage · no backend" />
      </div>

      <Panel
        title="Trades"
        tag={null}
        bodyClassName="p-0"
        actions={<Button size="sm" onClick={openCreate}><Plus aria-hidden /> New entry</Button>}
      >
        <div className="flex flex-wrap items-center gap-2 border-b p-3.5">
          <div className="relative min-w-40 flex-1 sm:max-w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Search notes or date" placeholder="Search notes or date" className="pl-8 text-xs md:text-xs" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <NativeSelect aria-label="Filter by direction" className="w-36" value={direction} onChange={(e) => setDirection(e.target.value as typeof direction)}>
            <option value="all">All directions</option>
            <option value="LONG">Long</option>
            <option value="SHORT">Short</option>
          </NativeSelect>
          <NativeSelect aria-label="Filter by outcome" className="w-36" value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}>
            <option value="all">All outcomes</option>
            <option value="win">Win</option>
            <option value="loss">Loss</option>
            <option value="breakeven">Breakeven</option>
            <option value="open">Open</option>
          </NativeSelect>
          {isFiltered && <Button variant="ghost" size="sm" onClick={clearFilters}><FilterX aria-hidden /> Clear</Button>}
          <span className="num ml-auto text-[11px] text-muted-foreground">{filtered.length} of {entries.length}</span>
        </div>

        {entries.length === 0 ? (
          <EmptyState
            icon={BookOpenText}
            title="Your journal is empty"
            description="Record a trade to start tracking results, or restore the sample entries."
            action={
              <div className="flex gap-2">
                <Button size="sm" onClick={openCreate}><Plus aria-hidden /> New entry</Button>
                <Button size="sm" variant="outline" onClick={restoreSamples}>Restore samples</Button>
              </div>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No entries match these filters"
            action={<Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Instrument</th>
                  <th>Direction</th>
                  <th className="text-right">Entry</th>
                  <th className="text-right">Exit</th>
                  <th className="text-right">Stop</th>
                  <th className="text-right">Target</th>
                  <th className="text-right">Size</th>
                  <th className="text-right">Risk</th>
                  <th className="text-right">P/L</th>
                  <th>Outcome</th>
                  <th>Notes</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((entry) => {
                  const pnl = computePnl(entry)
                  const entryOutcome = getOutcome(entry)
                  return (
                    <tr key={entry.id}>
                      <td className="num text-muted-foreground">{formatIsoDate(entry.date)}</td>
                      <td className="num">
                        <span className="flex items-center gap-1.5">{entry.instrument}{entry.sample && <SimTag label="Sample" />}</span>
                      </td>
                      <td className={cn('num font-medium', entry.direction === 'LONG' ? 'text-bull' : 'text-bear')}>{entry.direction}</td>
                      <td className="num text-right">{formatPrice(entry.entryPrice)}</td>
                      <td className="num text-right">{entry.exitPrice === null ? '—' : formatPrice(entry.exitPrice)}</td>
                      <td className="num text-right text-muted-foreground">{formatPrice(entry.stopLoss)}</td>
                      <td className="num text-right text-muted-foreground">{formatPrice(entry.takeProfit)}</td>
                      <td className="num text-right">{entry.size}</td>
                      <td className="num text-right text-muted-foreground">{formatCurrency(computeRisk(entry))}</td>
                      <td className={cn('num text-right', pnl === null ? 'text-muted-foreground' : pnl >= 0 ? 'text-bull' : 'text-bear')}>
                        {pnl === null ? '—' : formatCurrency(pnl, true)}
                      </td>
                      <td>
                        <span className={cn('rounded-sm border px-1.5 py-0.5 text-[11px] font-medium capitalize', outcomeStyle[entryOutcome])}>{entryOutcome}</span>
                      </td>
                      <td className="max-w-44 truncate text-muted-foreground" title={entry.notes}>{entry.notes || '—'}</td>
                      <td className="col-actions">
                        <div className="flex justify-end gap-0.5">
                          <Button variant="ghost" size="icon-sm" aria-label="View details" title="View details" onClick={() => setViewingId(entry.id)}><Eye aria-hidden /></Button>
                          <Button variant="ghost" size="icon-sm" aria-label="Edit entry" title="Edit" onClick={() => openEdit(entry)}><Pencil aria-hidden /></Button>
                          <Button variant="ghost" size="icon-sm" aria-label="Delete entry" title="Delete" onClick={() => setDeleting(entry)}><Trash2 aria-hidden /></Button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <JournalFormDialog
        open={formOpen}
        entry={editing}
        onOpenChange={setFormOpen}
        onSubmit={(draft) => (editing ? updateEntry(editing.id, draft) : addEntry(draft))}
      />
      <JournalDetailSheet
        entry={viewing}
        onOpenChange={(open) => !open && setViewingId(null)}
        onEdit={openEdit}
        onDelete={(entry) => {
          setViewingId(null)
          setDeleting(entry)
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        title="Delete journal entry?"
        description={deleting ? `The ${deleting.direction} trade from ${formatIsoDate(deleting.date)} will be removed from this browser. This cannot be undone.` : ''}
        onConfirm={() => deleting && removeEntry(deleting.id)}
        onOpenChange={(open) => !open && setDeleting(null)}
      />
    </div>
  )
}
