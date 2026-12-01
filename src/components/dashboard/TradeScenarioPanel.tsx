import { CircleCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Panel } from '@/components/shared/Panel'
import { signalSurface } from '@/lib/tone'
import { cn, formatPrice } from '@/lib/utils'
import { getTradeScenarios } from '@/services/mock-analysis'
import { getMarketOverview } from '@/services/market-data'
import { useMarketVersion } from '@/store/market-store'
import { useSettingsStore } from '@/store/settings-store'
import type { Signal, TradeScenario } from '@/types'
import { ScenarioLadder, type LadderLevel } from './ScenarioLadder'

function buildLadder(scenario: TradeScenario): { levels: LadderLevel[]; bands: { from: number; to: number; tone: 'bull' | 'bear' | 'gold' }[] } {
  if (scenario.levels) {
    const l = scenario.levels
    const entryMid = (l.entryLow + l.entryHigh) / 2
    return {
      levels: [
        { label: 'TP2', price: l.takeProfit2, tone: 'bull' },
        { label: 'TP1', price: l.takeProfit1, tone: 'bull' },
        { label: 'Entry', price: entryMid, tone: 'gold' },
        { label: 'SL', price: l.stopLoss, tone: 'bear' },
      ],
      bands: [
        { from: entryMid, to: l.takeProfit2, tone: 'bull' },
        { from: entryMid, to: l.stopLoss, tone: 'bear' },
        { from: l.entryLow, to: l.entryHigh, tone: 'gold' },
      ],
    }
  }
  const t = scenario.triggers
  return {
    levels: t ? [
      { label: 'Range high', price: t.upper, tone: 'muted' },
      { label: 'Range low', price: t.lower, tone: 'muted' },
    ] : [],
    bands: [],
  }
}

export function TradeScenarioPanel({ className }: { className?: string }) {
  const preferredRiskReward = useSettingsStore((s) => s.risk.preferredRiskReward)
  const version = useMarketVersion()
  const scenarios = useMemo(() => getTradeScenarios(preferredRiskReward), [preferredRiskReward, version])
  const [selected, setSelected] = useState<Signal>(() => scenarios.find((s) => s.isActive)?.signal ?? 'WAIT')
  const scenario = scenarios.find((s) => s.signal === selected) ?? scenarios[0]
  const price = getMarketOverview().price
  const ladder = buildLadder(scenario)
  const l = scenario.levels

  const rows = l
    ? [
        { label: 'Entry zone', value: `${formatPrice(l.entryLow)} – ${formatPrice(l.entryHigh)}`, tone: 'text-primary' },
        { label: 'Stop loss', value: formatPrice(l.stopLoss), tone: 'text-bear' },
        { label: 'Take profit 1', value: `${formatPrice(l.takeProfit1)}  ·  ${l.riskReward1}R`, tone: 'text-bull' },
        { label: 'Take profit 2', value: `${formatPrice(l.takeProfit2)}  ·  ${l.riskReward2}R`, tone: 'text-bull' },
        { label: 'Risk / reward', value: `1 : ${l.riskReward2}`, tone: 'text-foreground' },
      ]
    : [
        { label: 'Entry zone', value: 'None — no scenario favoured', tone: 'text-muted-foreground' },
        { label: 'Upper trigger', value: scenario.triggers ? formatPrice(scenario.triggers.upper) : '—', tone: 'text-foreground' },
        { label: 'Lower trigger', value: scenario.triggers ? formatPrice(scenario.triggers.lower) : '—', tone: 'text-foreground' },
      ]

  return (
    <Panel title="Trade Scenarios" tag="Simulated · not advice" className={className} bodyClassName="flex flex-col gap-3.5">
      <div role="tablist" aria-label="Scenario" className="grid grid-cols-3 gap-1.5">
        {scenarios.map((s) => (
          <button
            key={s.signal}
            type="button"
            role="tab"
            aria-selected={selected === s.signal}
            onClick={() => setSelected(s.signal)}
            className={cn(
              'num relative h-8 rounded-md border text-xs font-semibold tracking-wide outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
              selected === s.signal ? signalSurface[s.signal] : 'border-border text-muted-foreground hover:text-foreground',
            )}
          >
            {s.signal}
            {s.isActive && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-current" aria-label="current assessment" />}
          </button>
        ))}
      </div>

      <div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-[13px] font-medium text-foreground">{scenario.title}</h3>
          {scenario.isActive && (
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <CircleCheck className="size-3" aria-hidden /> matches current demo assessment
            </span>
          )}
        </div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{scenario.rationale}</p>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
        <ScenarioLadder levels={ladder.levels} bands={ladder.bands} currentPrice={price} />
        <dl className="divide-y self-start rounded-md border">
          {rows.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-3 px-3 py-2">
              <dt className="eyebrow">{row.label}</dt>
              <dd className={cn('num text-xs whitespace-pre', row.tone)}>{row.value}</dd>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 px-3 py-2">
            <dt className="eyebrow">Validity</dt>
            <dd className="text-right text-xs text-foreground">{scenario.validity}</dd>
          </div>
        </dl>
      </div>

      <div>
        <div className="eyebrow mb-1.5">{scenario.signal === 'WAIT' ? 'What would change this' : 'Invalidation conditions'}</div>
        <ul className="space-y-1">
          {scenario.invalidation.map((item) => (
            <li key={item} className="flex gap-2 text-xs leading-5 text-muted-foreground">
              <span className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground/60" aria-hidden />
              {item}
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  )
}
