import type { ReactNode } from 'react'

/** Shared tooltip shell for Recharts charts. */
export function ChartTooltip({ title, rows }: { title: ReactNode; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="rounded-md border bg-popover px-2.5 py-2 text-[11px] shadow-lg">
      <div className="num mb-1 text-muted-foreground">{title}</div>
      {rows.map((row) => (
        <div key={row.label} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            {row.color && <span className="size-1.5 rounded-full" style={{ backgroundColor: row.color }} aria-hidden />}
            {row.label}
          </span>
          <span className="num text-foreground">{row.value}</span>
        </div>
      ))}
    </div>
  )
}
