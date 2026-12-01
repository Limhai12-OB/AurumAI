import type { Direction, Signal } from '@/types'

/** Shared colour mapping so bullish/bearish/neutral look the same everywhere. */
export const toneText: Record<Direction, string> = {
  bullish: 'text-bull',
  bearish: 'text-bear',
  neutral: 'text-neutral',
}

export const toneSurface: Record<Direction, string> = {
  bullish: 'border-bull/30 bg-bull/10 text-bull',
  bearish: 'border-bear/30 bg-bear/10 text-bear',
  neutral: 'border-border bg-muted text-neutral',
}

export const toneDot: Record<Direction, string> = {
  bullish: 'bg-bull',
  bearish: 'bg-bear',
  neutral: 'bg-neutral',
}

export const signalSurface: Record<Signal, string> = {
  BUY: 'border-bull/30 bg-bull/10 text-bull',
  SELL: 'border-bear/30 bg-bear/10 text-bear',
  WAIT: 'border-primary/30 bg-primary/10 text-primary',
}

export function capitalise<T extends string>(value: T): Capitalize<T> {
  return (value.charAt(0).toUpperCase() + value.slice(1)) as Capitalize<T>
}

export function toneOfNumber(value: number): Direction {
  return value > 0 ? 'bullish' : value < 0 ? 'bearish' : 'neutral'
}
