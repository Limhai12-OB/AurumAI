import { cn } from '@/lib/utils'

export function Logo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 28 28" className="size-7 shrink-0" role="img" aria-label="AurumAI">
        <rect width="28" height="28" rx="5" className="fill-primary/12 stroke-primary/40" strokeWidth="1" />
        <path d="M14 5.5 22 22h-4.1l-1.4-3.1h-5L10.1 22H6L14 5.5Zm0 7.4-1.3 3h2.6l-1.3-3Z" className="fill-primary" />
      </svg>
      {!compact && (
        <div className="leading-none">
          <div className="text-[15px] font-semibold tracking-tight text-foreground">
            Aurum<span className="text-primary">AI</span>
          </div>
          <div className="eyebrow mt-1 text-[9px]">XAUUSD Intelligence</div>
        </div>
      )}
    </div>
  )
}
