import { Panel } from '@/components/shared/Panel'
import type { ModelInfo } from '@/types'

const TOP = 12

/** Model-level explanation: which inputs the fitted model leaned on most. */
export function FeatureImportancePanel({ model, className }: { model: ModelInfo; className?: string }) {
  const top = model.featureImportance.slice(0, TOP)
  const max = Math.max(...top.map((item) => item.importance), 1e-9)
  const descriptions = new Map(model.features.map((f) => [f.name, f]))

  return (
    <Panel title="Feature Importance" tag={model.featureImportanceKind} className={className} bodyClassName="flex flex-col gap-3.5">
      <ul className="space-y-2">
        {top.map((item) => {
          const feature = descriptions.get(item.feature)
          return (
            <li key={item.feature} title={feature?.description}>
              <div className="mb-1 flex items-baseline justify-between gap-3">
                <span className="num min-w-0 truncate text-xs text-foreground">
                  {item.feature} <span className="font-sans text-[11px] text-muted-foreground">{feature?.group.replace('_', ' ')}</span>
                </span>
                <span className="num text-[11px] text-muted-foreground">{(item.importance * 100).toFixed(1)}%</span>
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div className="h-full rounded-full bg-primary" style={{ width: `${(item.importance / max) * 100}%` }} />
              </div>
            </li>
          )
        })}
      </ul>
      <p className="text-[11px] leading-4 text-muted-foreground">
        Top {TOP} of {model.featureCount} features. Importance describes what this fitted model used; it does not show that a feature
        causes price moves, and it is a property of the whole model, not an explanation of any single prediction.
      </p>
      <div className="border-t pt-3">
        <div className="eyebrow mb-1.5">Limitations</div>
        <ul className="space-y-1">
          {model.limitations.map((item) => (
            <li key={item} className="flex gap-2 text-[11px] leading-4 text-muted-foreground">
              <span className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/60" aria-hidden />
              {item}
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  )
}
