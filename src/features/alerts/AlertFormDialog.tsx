import { useEffect, useState } from 'react'
import { Field } from '@/components/shared/Field'
import { NativeSelect } from '@/components/shared/NativeSelect'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { Alert, AlertDraft, AlertIndicator, AlertType, PriceOperator } from '@/types'
import { ALERT_INDICATORS, INDICATOR_OPERATORS, PRICE_OPERATOR_LABELS } from './alert-utils'

interface AlertFormDialogProps {
  open: boolean
  alert: Alert | null
  /** Prefills the price field for new alerts; null when no market data is loaded. */
  referencePrice: number | null
  onOpenChange: (open: boolean) => void
  onSubmit: (draft: AlertDraft) => void
}

interface FormValues {
  name: string
  type: AlertType
  priceOperator: PriceOperator
  price: string
  indicator: AlertIndicator
  indicatorOperator: string
  indicatorValue: string
  note: string
}

const toValues = (alert: Alert | null, referencePrice: number | null): FormValues => ({
  name: alert?.name ?? '',
  type: alert?.type ?? 'price',
  priceOperator: alert?.price?.operator ?? 'crosses_above',
  price: String(alert?.price?.price ?? referencePrice ?? ''),
  indicator: alert?.indicator?.indicator ?? 'RSI (14)',
  indicatorOperator: alert?.indicator?.operator ?? 'above',
  indicatorValue: alert?.indicator?.value == null ? '70' : String(alert.indicator.value),
  note: alert?.note ?? '',
})

export function AlertFormDialog({ open, alert, referencePrice, onOpenChange, onSubmit }: AlertFormDialogProps) {
  const [values, setValues] = useState<FormValues>(() => toValues(alert, referencePrice))
  const [errors, setErrors] = useState<{ name?: string; price?: string; indicatorValue?: string }>({})

  useEffect(() => {
    if (open) {
      setValues(toValues(alert, referencePrice))
      setErrors({})
    }
  }, [open, alert, referencePrice])

  const set = (patch: Partial<FormValues>) => {
    setValues((v) => ({ ...v, ...patch }))
    setErrors({})
  }
  const operators = INDICATOR_OPERATORS[values.indicator]
  const operator = operators.find((o) => o.label === values.indicatorOperator) ?? operators[0]

  const submit = () => {
    const nextErrors: typeof errors = {}
    if (!values.name.trim()) nextErrors.name = 'Give the alert a name.'
    const price = Number(values.price)
    if (values.type === 'price' && !(price > 0)) nextErrors.price = 'Enter a positive price.'
    const threshold = Number(values.indicatorValue)
    if (values.type === 'indicator' && operator.needsValue && (values.indicatorValue.trim() === '' || !Number.isFinite(threshold))) {
      nextErrors.indicatorValue = 'Enter a threshold value.'
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    onSubmit({
      name: values.name.trim(),
      type: values.type,
      price: values.type === 'price' ? { operator: values.priceOperator, price } : null,
      indicator: values.type === 'indicator'
        ? { indicator: values.indicator, operator: operator.label, value: operator.needsValue ? threshold : null }
        : null,
      // Editing a triggered alert re-arms it.
      status: alert && alert.status !== 'triggered' ? alert.status : 'active',
      note: values.note.trim(),
    })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{alert ? 'Edit alert' : 'New alert'}</DialogTitle>
          <DialogDescription>Mock alert stored locally. Alerts are not evaluated against market data yet.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3.5"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <Field label="Name" htmlFor="alert-name" error={errors.name}>
            <Input id="alert-name" placeholder="e.g. Range high break" value={values.name} aria-invalid={Boolean(errors.name)} onChange={(e) => set({ name: e.target.value })} />
          </Field>

          <Field label="Alert type">
            <div role="group" aria-label="Alert type" className="grid h-8 grid-cols-2 gap-1 rounded-md border p-0.5">
              {(['price', 'indicator'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  aria-pressed={values.type === type}
                  onClick={() => set({ type })}
                  className={cn(
                    'rounded-[4px] text-xs font-medium capitalize outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                    values.type === type ? 'bg-accent text-primary' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {type}
                </button>
              ))}
            </div>
          </Field>

          {values.type === 'price' ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="XAUUSD price" htmlFor="alert-operator">
                <NativeSelect id="alert-operator" value={values.priceOperator} onChange={(e) => set({ priceOperator: e.target.value as PriceOperator })}>
                  {Object.entries(PRICE_OPERATOR_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Level" htmlFor="alert-price" error={errors.price}>
                <Input id="alert-price" type="number" step="0.01" min="0" className="num" value={values.price} aria-invalid={Boolean(errors.price)} onChange={(e) => set({ price: e.target.value })} />
              </Field>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              <Field label="Indicator" htmlFor="alert-indicator">
                <NativeSelect
                  id="alert-indicator"
                  value={values.indicator}
                  onChange={(e) => {
                    const indicator = e.target.value as AlertIndicator
                    set({ indicator, indicatorOperator: INDICATOR_OPERATORS[indicator][0].label })
                  }}
                >
                  {ALERT_INDICATORS.map((indicator) => <option key={indicator} value={indicator}>{indicator}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Condition" htmlFor="alert-condition">
                <NativeSelect id="alert-condition" value={operator.label} onChange={(e) => set({ indicatorOperator: e.target.value })}>
                  {operators.map((o) => <option key={o.label} value={o.label}>{o.label}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Value" htmlFor="alert-value" error={errors.indicatorValue}>
                <Input
                  id="alert-value" type="number" step="0.1" className="num" disabled={!operator.needsValue}
                  value={operator.needsValue ? values.indicatorValue : ''} placeholder={operator.needsValue ? '' : 'n/a'}
                  aria-invalid={Boolean(errors.indicatorValue)} onChange={(e) => set({ indicatorValue: e.target.value })}
                />
              </Field>
            </div>
          )}

          <Field label="Note (optional)" htmlFor="alert-note">
            <Input id="alert-note" value={values.note} onChange={(e) => set({ note: e.target.value })} />
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit">{alert ? 'Save changes' : 'Create alert'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
