import { capitalise, signalSurface, toneDot, toneSurface, toneText } from '@/lib/tone'
import { cn } from '@/lib/utils'
import type { Direction, Signal } from '@/types'

const pill = 'inline-flex items-center gap-1.5 rounded-sm border px-1.5 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap'

/** Bullish / bearish / neutral pill. */
export function ToneBadge({ tone, label, className }: { tone: Direction; label?: string; className?: string }) {
  return <span className={cn(pill, toneSurface[tone], className)}>{label ?? capitalise(tone)}</span>
}

/** Compact dot + text used inside dense tables. */
export function ToneText({ tone, label, className }: { tone: Direction; label?: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', toneText[tone], className)}>
      <span className={cn('size-1.5 rounded-full', toneDot[tone])} aria-hidden />
      {label ?? capitalise(tone)}
    </span>
  )
}

export function SignalBadge({ signal, className }: { signal: Signal; className?: string }) {
  return <span className={cn(pill, 'num font-semibold tracking-wide', signalSurface[signal], className)}>{signal}</span>
}
