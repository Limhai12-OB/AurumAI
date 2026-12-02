import { CloudOff, FlaskConical, Loader2, Play, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { EmptyState } from '@/components/shared/EmptyState'
import { Field } from '@/components/shared/Field'
import { NativeSelect } from '@/components/shared/NativeSelect'
import { Panel } from '@/components/shared/Panel'
import { TimeframeSelector } from '@/components/shared/TimeframeSelector'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { BacktestResults } from '@/features/backtest/BacktestResults'
import { WalkForwardPanel } from '@/features/backtest/WalkForwardPanel'
import { toneOfNumber, toneText } from '@/lib/tone'
import { cn, formatLocalDateTime, formatPercent } from '@/lib/utils'
import { backtestApi, buildBacktestRequest, type BacktestForm } from '@/services/backtest-api'
import { ApiError } from '@/services/http'
import { useMarketStore } from '@/store/market-store'
import { useSettingsStore } from '@/store/settings-store'
import type { BacktestDirection, BacktestResult, BacktestRunSummary, BacktestStrategy, Timeframe } from '@/types'

const DAY_MS = 86_400_000
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const describe = (cause: unknown, fallback: string) => (cause instanceof ApiError ? cause.message : fallback)
const defaults = (strategy: BacktestStrategy | undefined) =>
  Object.fromEntries((strategy?.parameters ?? []).map((p) => [p.key, String(p.defaultValue)]))

export default function BacktestingPage() {
  const risk = useSettingsStore((s) => s.risk)
  const defaultTimeframe = useSettingsStore((s) => s.defaultTimeframe)
  const latestCandle = useMarketStore((s) => s.status?.latestCandleTime ?? null)

  const [strategies, setStrategies] = useState<BacktestStrategy[] | null>(null)
  const [catalogueError, setCatalogueError] = useState<string | null>(null)
  const [recent, setRecent] = useState<BacktestRunSummary[]>([])
  const [status, setStatus] = useState<'idle' | 'running' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<BacktestResult | null>(null)

  // Default range: the six months up to the newest stored candle.
  const end = latestCandle ? Date.parse(latestCandle) : Date.now()
  const [form, setForm] = useState<BacktestForm>(() => ({
    strategyId: '', timeframe: defaultTimeframe, from: isoDay(end - 180 * DAY_MS), to: isoDay(end),
    startingBalance: String(risk.accountBalance), riskPercent: String(risk.defaultRiskPercent), stopAtrMultiple: '1.5',
    rewardRisk: String(risk.preferredRiskReward), spread: '0.30', slippage: '0.05', direction: 'both', parameters: {},
  }))
  const set = (patch: Partial<BacktestForm>) => setForm((f) => ({ ...f, ...patch }))

  const loadCatalogue = useCallback(async () => {
    try {
      const { strategies: list } = await backtestApi.getStrategies()
      setStrategies(list)
      setCatalogueError(null)
      setForm((f) => (f.strategyId ? f : { ...f, strategyId: list[0]?.id ?? '', parameters: defaults(list[0]) }))
    } catch (cause) {
      setCatalogueError(describe(cause, 'The backtest engine could not be reached.'))
    }
  }, [])
  const loadRecent = useCallback(async () => {
    try {
      setRecent(await backtestApi.getRecent())
    } catch {
      setRecent([])
    }
  }, [])
  useEffect(() => {
    void loadCatalogue()
    void loadRecent()
  }, [loadCatalogue, loadRecent])
  // Once the market status arrives, move an untouched default range onto the stored data.
  useEffect(() => {
    if (latestCandle) setForm((f) => (result ? f : { ...f, from: isoDay(Date.parse(latestCandle) - 180 * DAY_MS), to: isoDay(Date.parse(latestCandle)) }))
  }, [latestCandle])

  const strategy = strategies?.find((s) => s.id === form.strategyId)
  const { body, error: validationError } = useMemo(() => buildBacktestRequest(form, strategy), [form, strategy])

  const run = async () => {
    if (!body) return
    setStatus('running')
    setError(null)
    try {
      setResult(await backtestApi.run(body))
      setStatus('idle')
      void loadRecent()
    } catch (cause) {
      setError(describe(cause, 'The backtest could not be run.'))
      setStatus('error')
    }
  }
  const open = async (id: number) => {
    setStatus('running')
    setError(null)
    try {
      setResult(await backtestApi.get(id))
      setStatus('idle')
    } catch (cause) {
      setError(describe(cause, 'The stored run could not be loaded.'))
      setStatus('error')
    }
  }
  const number = (key: 'startingBalance' | 'riskPercent' | 'stopAtrMultiple' | 'rewardRisk' | 'spread' | 'slippage', label: string, step: number) => (
    <Field label={label} htmlFor={`bt-${key}`}>
      <Input id={`bt-${key}`} type="number" step={step} min={0} className="num" value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />
    </Field>
  )

  if (catalogueError) {
    return (
      <div className="rounded-md border bg-card">
        <EmptyState icon={CloudOff} title="Backtesting unavailable" description={catalogueError} className="min-h-72"
          action={<Button variant="outline" size="sm" onClick={() => void loadCatalogue()}>Try again</Button>} />
      </div>
    )
  }

  return (
    <div className="space-y-3 xl:space-y-4">
    <WalkForwardPanel />
    <div className="grid items-start gap-3 lg:grid-cols-[340px_minmax(0,1fr)] xl:gap-4">
      <div className="space-y-3 xl:space-y-4">
        <Panel title="Backtest Setup" tag="Runs on stored candles">
          {!strategies ? (
            <div className="flex h-40 items-center justify-center gap-2 text-xs text-muted-foreground" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Loading strategies…
            </div>
          ) : (
            <form
              className="space-y-3.5"
              onSubmit={(event) => {
                event.preventDefault()
                void run()
              }}
            >
              <Field label="Strategy" htmlFor="bt-strategy" hint={strategy?.description}>
                <NativeSelect
                  id="bt-strategy"
                  value={form.strategyId}
                  onChange={(e) => {
                    const next = strategies.find((s) => s.id === e.target.value)
                    const keepsTimeframe = next?.timeframes.includes(form.timeframe.toLowerCase())
                    set({ strategyId: e.target.value, parameters: defaults(next), timeframe: keepsTimeframe ? form.timeframe : '15m' })
                  }}
                >
                  {strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </NativeSelect>
              </Field>

              <Field label="Timeframe" hint={strategy && strategy.timeframes.length === 1 ? `This strategy runs on ${strategy.timeframes[0]} only.` : undefined}>
                <TimeframeSelector value={form.timeframe as Timeframe} onChange={(timeframe) => set({ timeframe })} className="self-start" />
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="From (UTC)" htmlFor="bt-from">
                  <Input id="bt-from" type="date" className="num text-xs md:text-xs" value={form.from} onChange={(e) => set({ from: e.target.value })} />
                </Field>
                <Field label="To (UTC)" htmlFor="bt-to">
                  <Input id="bt-to" type="date" className="num text-xs md:text-xs" value={form.to} onChange={(e) => set({ to: e.target.value })} />
                </Field>
                {number('startingBalance', 'Starting balance ($)', 100)}
                {number('riskPercent', 'Risk per trade (%)', 0.1)}
                {number('stopAtrMultiple', 'Stop (× ATR 14)', 0.1)}
                {number('rewardRisk', 'Target (R multiple)', 0.1)}
                {number('spread', 'Spread ($/oz)', 0.05)}
                {number('slippage', 'Slippage ($/oz per fill)', 0.01)}
              </div>

              <Field label="Direction" htmlFor="bt-direction">
                <NativeSelect id="bt-direction" value={form.direction} onChange={(e) => set({ direction: e.target.value as BacktestDirection })}>
                  <option value="both">Long and short</option>
                  <option value="long">Long only</option>
                  <option value="short">Short only</option>
                </NativeSelect>
              </Field>

              {strategy && strategy.parameters.length > 0 && (
                <fieldset className="space-y-3 border-t pt-3.5">
                  <legend className="eyebrow float-left mb-3 w-full">Strategy parameters</legend>
                  <div className="clear-both grid grid-cols-2 gap-3">
                    {strategy.parameters.map((p) => (
                      <Field key={p.key} label={p.label} htmlFor={`bt-param-${p.key}`}>
                        <Input id={`bt-param-${p.key}`} type="number" min={p.min} max={p.max} step={p.step} className="num"
                          value={form.parameters[p.key] ?? ''}
                          onChange={(e) => set({ parameters: { ...form.parameters, [p.key]: e.target.value } })} />
                      </Field>
                    ))}
                  </div>
                </fieldset>
              )}

              {validationError && <p className="text-[11px] text-bear" role="alert">{validationError}</p>}

              <Button type="submit" className="w-full" disabled={status === 'running' || body === null}>
                {status === 'running' ? <Loader2 className="animate-spin" aria-hidden /> : <Play aria-hidden />}
                {status === 'running' ? 'Running…' : 'Run Backtest'}
              </Button>
              <p className="text-[11px] leading-4 text-muted-foreground">
                Simulates the strategy candle by candle on the stored market data, with spread and slippage on every fill. Results are saved.
              </p>
            </form>
          )}
        </Panel>

        <Panel title="Recent Runs" tag={null} bodyClassName="p-0">
          {recent.length === 0 ? (
            <p className="px-3.5 py-6 text-center text-xs text-muted-foreground">Runs are stored and listed here.</p>
          ) : (
            <ul className="divide-y">
              {recent.map((run) => (
                <li key={run.id}>
                  <button type="button" onClick={() => void open(run.id)}
                    className={cn('flex w-full items-center gap-3 px-3.5 py-2 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50', result?.id === run.id && 'bg-accent/60')}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs text-foreground">{run.strategyName} · {run.timeframe}</span>
                      <span className="num block truncate text-[11px] text-muted-foreground">#{run.id} · {formatLocalDateTime(Date.parse(run.createdAt))} · {run.tradeCount} trades</span>
                    </span>
                    <span className={cn('num text-xs', toneText[toneOfNumber(run.totalReturnPercent)])}>{formatPercent(run.totalReturnPercent)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="min-w-0">
        {status === 'running' ? (
          <div className="flex h-72 items-center justify-center gap-2 rounded-md border bg-card text-xs text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Running the simulation…
          </div>
        ) : status === 'error' ? (
          <div className="rounded-md border bg-card">
            <EmptyState icon={TriangleAlert} title="Backtest could not be run" description={error ?? undefined} className="min-h-72"
              action={<Button variant="outline" size="sm" onClick={() => setStatus('idle')}>Dismiss</Button>} />
          </div>
        ) : result ? (
          <BacktestResults result={result} />
        ) : (
          <div className="rounded-md border bg-card">
            <EmptyState icon={FlaskConical} title="No backtest run yet" className="min-h-72"
              description="Choose a strategy and range, then run it on the stored candles to see performance after costs, the equity curve and every trade." />
          </div>
        )}
      </div>
    </div>
    </div>
  )
}
