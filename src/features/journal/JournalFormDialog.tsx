import { useEffect, useState } from 'react'
import { Field } from '@/components/shared/Field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn, formatCurrency, todayIso } from '@/lib/utils'
import type { JournalDraft, JournalEntry } from '@/types'
import { computePnl, computeRisk, parseJournalForm, type JournalFormErrors, type JournalFormValues } from './journal-utils'

interface JournalFormDialogProps {
  open: boolean
  /** Entry being edited; null creates a new one. */
  entry: JournalEntry | null
  onOpenChange: (open: boolean) => void
  onSubmit: (draft: JournalDraft) => void
}

const toValues = (entry: JournalEntry | null): JournalFormValues =>
  entry
    ? {
        date: entry.date, direction: entry.direction, entryPrice: String(entry.entryPrice),
        exitPrice: entry.exitPrice === null ? '' : String(entry.exitPrice), stopLoss: String(entry.stopLoss),
        takeProfit: String(entry.takeProfit), size: String(entry.size), notes: entry.notes,
      }
    : { date: todayIso(), direction: 'LONG', entryPrice: '', exitPrice: '', stopLoss: '', takeProfit: '', size: '0.1', notes: '' }

export function JournalFormDialog({ open, entry, onOpenChange, onSubmit }: JournalFormDialogProps) {
  const [values, setValues] = useState<JournalFormValues>(() => toValues(entry))
  const [errors, setErrors] = useState<JournalFormErrors>({})

  useEffect(() => {
    if (open) {
      setValues(toValues(entry))
      setErrors({})
    }
  }, [open, entry])

  const set = <K extends keyof JournalFormValues>(key: K, value: JournalFormValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
  }
  const preview = parseJournalForm(values).draft
  const previewPnl = preview ? computePnl(preview) : null

  const priceField = (key: 'entryPrice' | 'exitPrice' | 'stopLoss' | 'takeProfit', label: string, hint?: string) => (
    <Field label={label} htmlFor={`journal-${key}`} error={errors[key]} hint={hint}>
      <Input
        id={`journal-${key}`} type="number" step="0.01" min="0" inputMode="decimal" placeholder="0.00" className="num"
        value={values[key]} aria-invalid={Boolean(errors[key])} onChange={(e) => set(key, e.target.value)}
      />
    </Field>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{entry ? 'Edit journal entry' : 'New journal entry'}</DialogTitle>
          <DialogDescription>Entries are stored in this browser only. Nothing is sent to a broker or server.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3.5"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            const result = parseJournalForm(values)
            setErrors(result.errors)
            if (result.draft) {
              onSubmit(result.draft)
              onOpenChange(false)
            }
          }}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Trade date" htmlFor="journal-date" error={errors.date}>
              <Input id="journal-date" type="date" className="num" value={values.date} onChange={(e) => set('date', e.target.value)} />
            </Field>
            <Field label="Instrument" htmlFor="journal-instrument">
              <Input id="journal-instrument" value="XAUUSD" readOnly className="num text-muted-foreground" />
            </Field>
            <Field label="Direction" className="col-span-2 sm:col-span-1">
              <div role="group" aria-label="Direction" className="grid h-8 grid-cols-2 gap-1 rounded-md border p-0.5">
                {(['LONG', 'SHORT'] as const).map((direction) => (
                  <button
                    key={direction}
                    type="button"
                    aria-pressed={values.direction === direction}
                    onClick={() => set('direction', direction)}
                    className={cn(
                      'num rounded-[4px] text-[11px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                      values.direction === direction
                        ? direction === 'LONG' ? 'bg-bull/15 text-bull' : 'bg-bear/15 text-bear'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {direction}
                  </button>
                ))}
              </div>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {priceField('entryPrice', 'Entry price')}
            {priceField('exitPrice', 'Exit price', 'Leave empty while the trade is open.')}
            {priceField('stopLoss', 'Stop loss')}
            {priceField('takeProfit', 'Take profit')}
            <Field label="Position size (lots)" htmlFor="journal-size" error={errors.size} hint="1 lot = 100 oz">
              <Input
                id="journal-size" type="number" step="0.01" min="0" inputMode="decimal" className="num"
                value={values.size} aria-invalid={Boolean(errors.size)} onChange={(e) => set('size', e.target.value)}
              />
            </Field>
            <div className="flex flex-col justify-center gap-1 rounded-md border bg-background px-3 py-2">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Risk</span>
                <span className="num text-foreground">{preview ? formatCurrency(computeRisk(preview)) : '—'}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Profit / loss</span>
                <span className={cn('num', previewPnl === null ? 'text-muted-foreground' : previewPnl >= 0 ? 'text-bull' : 'text-bear')}>
                  {previewPnl === null ? (preview ? 'Open' : '—') : formatCurrency(previewPnl, true)}
                </span>
              </div>
            </div>
          </div>

          <Field label="Notes" htmlFor="journal-notes">
            <Textarea id="journal-notes" rows={3} placeholder="Setup, reasoning, what went well or badly…" value={values.notes} onChange={(e) => set('notes', e.target.value)} />
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit">{entry ? 'Save changes' : 'Add entry'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
