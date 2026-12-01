import type { ReactNode } from 'react'
import { toneText } from '@/lib/tone'
import { cn } from '@/lib/utils'
import type { Direction } from '@/types'

interface StatCardProps {
  label: string
  value: ReactNode
  hint?: ReactNode
  tone?: Direction
  className?: string
}

export function StatCard({ label, value, hint, tone, className }: StatCardProps) {
  return (
    <div className={cn('rounded-md border bg-card px-3.5 py-3', className)}>
      <div className="eyebrow">{label}</div>
      <div className={cn('num mt-1.5 text-xl font-medium leading-7', tone ? toneText[tone] : 'text-foreground')}>{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  )
}
