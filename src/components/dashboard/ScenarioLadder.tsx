import { cn, formatPrice } from '@/lib/utils'

export interface LadderLevel {
  label: string
  price: number
  tone: 'bull' | 'bear' | 'gold' | 'muted'
}

interface ScenarioLadderProps {
  levels: LadderLevel[]
  /** Shaded bands, e.g. the entry zone, risk area and reward area. */
  bands?: { from: number; to: number; tone: 'bull' | 'bear' | 'gold' }[]
  currentPrice: number
}

const lineTone = { bull: 'border-bull', bear: 'border-bear', gold: 'border-primary', muted: 'border-muted-foreground/60' }
const textTone = { bull: 'text-bull', bear: 'text-bear', gold: 'text-primary', muted: 'text-muted-foreground' }
const bandTone = { bull: 'bg-bull/10', bear: 'bg-bear/10', gold: 'bg-primary/25' }

/** Vertical price ladder showing where entry, stop and targets sit relative to each other. */
export function ScenarioLadder({ levels, bands = [], currentPrice }: ScenarioLadderProps) {
  const prices = [...levels.map((l) => l.price), ...bands.flatMap((b) => [b.from, b.to]), currentPrice]
  const max = Math.max(...prices)
  const min = Math.min(...prices)
  const span = max - min || 1
  // Leave 8% padding at each end so edge labels are not clipped.
  const position = (price: number) => `${8 + ((max - price) / span) * 84}%`

  return (
    <div className="relative h-52 rounded-md border bg-background" role="img" aria-label="Scenario price levels">
      {bands.map((band) => (
        <div
          key={`${band.from}-${band.to}`}
          className={cn('absolute right-0 left-0', bandTone[band.tone])}
          style={{ top: position(Math.max(band.from, band.to)), bottom: `calc(100% - ${position(Math.min(band.from, band.to))})` }}
        />
      ))}
      {levels.map((level) => (
        <div key={level.label} className="absolute right-0 left-0 -translate-y-1/2" style={{ top: position(level.price) }}>
          <div className={cn('border-t border-dashed', lineTone[level.tone])} />
          <div className={cn('num absolute right-2 -top-2 flex items-center gap-2 bg-background px-1.5 text-[11px] leading-4', textTone[level.tone])}>
            <span className="font-sans font-medium">{level.label}</span>
            {formatPrice(level.price)}
          </div>
        </div>
      ))}
      <div className="absolute right-0 left-0 -translate-y-1/2" style={{ top: position(currentPrice) }}>
        <div className="border-t border-foreground/50" />
        <div className="num absolute -top-2 left-2 flex items-center gap-1.5 rounded-sm bg-foreground px-1.5 text-[11px] leading-4 text-background">
          <span className="font-sans">Price</span>
          {formatPrice(currentPrice)}
        </div>
      </div>
    </div>
  )
}
