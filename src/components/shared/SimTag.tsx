import { cn } from '@/lib/utils'

/** Marks content as simulated so mock values are never mistaken for real data. */
export function SimTag({ label = 'Simulated', className }: { label?: string; className?: string }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-sm border border-border px-1.5 py-px text-[9.5px] font-medium uppercase leading-4 tracking-[0.08em] text-muted-foreground',
        className,
      )}
    >
      {label}
    </span>
  )
}
