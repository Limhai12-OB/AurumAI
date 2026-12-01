import { cn } from '@/lib/utils'
import { TIMEFRAMES, type Timeframe } from '@/types'

interface TimeframeSelectorProps {
  value: Timeframe
  onChange: (timeframe: Timeframe) => void
  className?: string
}

export function TimeframeSelector({ value, onChange, className }: TimeframeSelectorProps) {
  return (
    <div role="group" aria-label="Timeframe" className={cn('inline-flex rounded-md border bg-background p-0.5', className)}>
      {TIMEFRAMES.map((timeframe) => (
        <button
          key={timeframe}
          type="button"
          aria-pressed={value === timeframe}
          onClick={() => onChange(timeframe)}
          className={cn(
            'num h-6 min-w-9 rounded-[4px] px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2',
            value === timeframe && 'bg-accent text-primary hover:text-primary',
          )}
        >
          {timeframe}
        </button>
      ))}
    </div>
  )
}
