import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { SimTag } from './SimTag'

interface PanelProps {
  title: string
  /** Label for the simulated-data tag; pass null for panels that hold only user data. */
  tag?: string | null
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}

/** Standard bordered panel with a compact header. */
export function Panel({ title, tag = 'Simulated', actions, children, className, bodyClassName }: PanelProps) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-md border bg-card', className)}>
      <header className="flex min-h-10 items-center justify-between gap-3 border-b px-3.5 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-xs font-semibold tracking-wide text-foreground">{title}</h2>
          {tag && <SimTag label={tag} />}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
      </header>
      <div className={cn('min-w-0 flex-1 p-3.5', bodyClassName)}>{children}</div>
    </section>
  )
}
