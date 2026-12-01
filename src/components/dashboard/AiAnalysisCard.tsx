import { History, Loader2, Sparkles, Trash2, TriangleAlert } from 'lucide-react'
import { EmptyState } from '@/components/shared/EmptyState'
import { Panel } from '@/components/shared/Panel'
import { ToneBadge } from '@/components/shared/ToneBadge'
import { Button } from '@/components/ui/button'
import { cn, formatLocalDateTime, formatUtcDateTime } from '@/lib/utils'
import { useAnalysisStore } from '@/store/analysis-store'
import type { AiAnalysis, Timeframe } from '@/types'

function BulletList({ title, items, dot }: { title: string; items: string[]; dot: string }) {
  return (
    <div className="min-w-0">
      <div className="eyebrow mb-1.5">{title}</div>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">None in the demo dataset.</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((item) => (
            <li key={item} className="flex gap-2 text-xs leading-5 text-foreground">
              <span className={cn('mt-2 size-1.5 shrink-0 rounded-full', dot)} aria-hidden />
              {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function AnalysisBody({ analysis }: { analysis: AiAnalysis }) {
  const neutral = analysis.bias === 'neutral'
  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium text-foreground">{analysis.title}</h3>
          <ToneBadge tone={analysis.bias} />
        </div>
        <p className="mt-1.5 max-w-3xl text-xs leading-5 text-muted-foreground">{analysis.summary}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <BulletList title={neutral ? 'Bullish evidence' : 'Supporting evidence'} items={analysis.supporting} dot={analysis.bias === 'bearish' ? 'bg-bear' : 'bg-bull'} />
        <BulletList title={neutral ? 'Bearish evidence' : 'Conflicting evidence'} items={analysis.conflicting} dot={analysis.bias === 'bearish' ? 'bg-bull' : 'bg-bear'} />
        <BulletList title="Risk factors" items={analysis.risks} dot="bg-primary" />
        <BulletList title="Scenario invalidation" items={analysis.invalidation} dot="bg-neutral" />
      </div>
      <div className="num flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-[11px] text-muted-foreground">
        <span>Generated {formatLocalDateTime(analysis.generatedAt)}</span>
        <span>Dataset snapshot {formatUtcDateTime(analysis.dataAsOf)}</span>
        <span className="font-sans">Template-based mock — no AI model was called</span>
      </div>
    </div>
  )
}

function LoadingSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-label="Generating mock analysis">
      {[40, 92, 78, 85, 60].map((width, i) => (
        <div key={i} className="h-3 animate-pulse rounded-sm bg-muted" style={{ width: `${width}%` }} />
      ))}
    </div>
  )
}

interface AiAnalysisCardProps {
  timeframe: Timeframe
  /** Shows previously generated analyses (persisted locally). */
  showHistory?: boolean
  className?: string
}

export function AiAnalysisCard({ timeframe, showHistory = false, className }: AiAnalysisCardProps) {
  const { status, error, current, history, generate, show, clearHistory } = useAnalysisStore()
  const loading = status === 'loading'

  return (
    <Panel
      title="AI Market Analysis"
      tag="Mock AI"
      className={className}
      actions={
        <Button size="sm" onClick={() => generate(timeframe)} disabled={loading}>
          {loading ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
          {loading ? 'Generating…' : 'Generate Analysis'}
        </Button>
      }
    >
      {loading ? (
        <LoadingSkeleton />
      ) : status === 'error' ? (
        <EmptyState
          icon={TriangleAlert}
          title="Analysis could not be generated"
          description={error ?? undefined}
          action={<Button variant="outline" size="sm" onClick={() => generate(timeframe)}>Try again</Button>}
        />
      ) : current ? (
        <AnalysisBody analysis={current} />
      ) : (
        <EmptyState
          icon={Sparkles}
          title="No analysis generated yet"
          description={`Generate a predefined mock analysis of the simulated ${timeframe} series. No AI service is connected in Phase 1.`}
        />
      )}

      {showHistory && (
        <div className="mt-4 border-t pt-3.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="eyebrow flex items-center gap-1.5"><History className="size-3" aria-hidden /> Analysis history</span>
            {history.length > 0 && (
              <Button variant="ghost" size="xs" onClick={clearHistory}>
                <Trash2 aria-hidden /> Clear
              </Button>
            )}
          </div>
          {history.length === 0 ? (
            <p className="text-xs text-muted-foreground">Generated analyses are stored in this browser and listed here.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {history.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => show(item.id)}
                    className={cn(
                      'flex w-full items-center gap-3 px-3 py-2 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50',
                      current?.id === item.id && 'bg-accent/60',
                    )}
                  >
                    <span className="num w-8 text-[11px] font-medium text-primary">{item.timeframe}</span>
                    <span className="min-w-0 flex-1 truncate text-xs text-foreground">{item.title}</span>
                    <span className="num hidden text-[11px] text-muted-foreground sm:block">{formatLocalDateTime(item.generatedAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Panel>
  )
}
