import type { PredictionClass, PredictionState } from '@/types'

export type PredictionTone = 'ok' | 'warn' | 'demo' | 'muted' | 'error'

export interface PredictionStatePresentation {
  label: string
  tone: PredictionTone
  /** Whether a stored prediction shown in this state can be read as current. */
  current: boolean
}

/** How each backend prediction state is labelled. Only VALID is presented as a current model output. */
export function presentPredictionState(state: PredictionState | null): PredictionStatePresentation {
  switch (state) {
    case 'VALID': return { label: 'Model prediction', tone: 'ok', current: true }
    case 'DEMO': return { label: 'Demo model', tone: 'demo', current: true }
    case 'STALE': return { label: 'Stale', tone: 'warn', current: false }
    case 'NOT_GENERATED': return { label: 'Not generated', tone: 'muted', current: false }
    case 'MODEL_UNAVAILABLE': return { label: 'Model unavailable', tone: 'error', current: false }
    case 'INSUFFICIENT_DATA': return { label: 'Insufficient data', tone: 'warn', current: false }
    case 'SERVICE_UNAVAILABLE': return { label: 'ML service unavailable', tone: 'error', current: false }
    default: return { label: 'Unavailable', tone: 'error', current: false }
  }
}

export const predictionToneClass: Record<PredictionTone, string> = {
  ok: 'border-bull/30 bg-bull/10 text-bull',
  warn: 'border-primary/30 bg-primary/10 text-primary',
  demo: 'border-primary/40 text-primary',
  muted: 'border-border bg-muted text-muted-foreground',
  error: 'border-bear/30 bg-bear/10 text-bear',
}

export const classTone: Record<PredictionClass, { text: string; bar: string }> = {
  UP: { text: 'text-bull', bar: 'bg-bull' },
  DOWN: { text: 'text-bear', bar: 'bg-bear' },
  SIDEWAYS: { text: 'text-neutral', bar: 'bg-neutral' },
}

export function formatHorizon(candles: number, minutes: number, timeframe: string): string {
  const hours = minutes / 60
  return `${candles} × ${timeframe} (${Number.isInteger(hours) ? hours : hours.toFixed(1)} h)`
}

export function formatProbability(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}
