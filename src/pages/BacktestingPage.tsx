import { FlaskConical, Loader2, Play, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { EmptyState } from '@/components/shared/EmptyState'
import { Field } from '@/components/shared/Field'
import { NativeSelect } from '@/components/shared/NativeSelect'
import { Panel } from '@/components/shared/Panel'
import { TimeframeSelector } from '@/components/shared/TimeframeSelector'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { BacktestResults } from '@/features/backtest/BacktestResults'
import { runMockBacktest, STRATEGIES, validateBacktestParams } from '@/services/mock-backtest'
import { useSettingsStore } from '@/store/settings-store'
import type { BacktestParams, BacktestResult } from '@/types'

const defaultParameters = (strategyId: string) =>
  Object.fromEntries((STRATEGIES.find((s) => s.id === strategyId)?.parameters ?? []).map((p) => [p.key, String(p.defaultValue)]))

export default function BacktestingPage() {
  const risk = useSettingsStore((s) => s.risk)
  const defaultTimeframe = useSettingsStore((s) => s.defaultTimeframe)

  const [strategyId, setStrategyId] = useState(STRATEGIES[0].id)
  const [timeframe, setTimeframe] = useState(defaultTimeframe)
  const [from, setFrom] = useState('2024-07-01')
  const [to, setTo] = useState('2024-12-31')
  const [startingBalance, setStartingBalance] = useState(String(risk.accountBalance))
  const [riskPercent, setRiskPercent] = useState(String(risk.defaultRiskPercent))
  const [parameters, setParameters] = useState<Record<string, string>>(() => defaultParameters(STRATEGIES[0].id))

  const [status, setStatus] = useState<'idle' | 'running' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<BacktestResult | null>(null)

  const strategy = STRATEGIES.find((s) => s.id === strategyId) ?? STRATEGIES[0]
  const params: BacktestParams = {
    strategyId, timeframe, from, to,
    startingBalance: Number(startingBalance),
    riskPercent: Number(riskPercent),
    parameters: Object.fromEntries(Object.entries(parameters).map(([key, value]) => [key, Number(value)])),
  }
  const validationError = validateBacktestParams(params)

  const run = async () => {
    setStatus('running')
    setError(null)
    try {
      setResult(await runMockBacktest(params))
      setStatus('idle')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The simulated backtest failed.')
      setStatus('error')
    }
  }

  return (
    <div className="grid items-start gap-3 lg:grid-cols-[340px_minmax(0,1fr)] xl:gap-4">
      <Panel title="Backtest Setup" tag="Demo engine">
        <form
          className="space-y-3.5"
          onSubmit={(event) => {
            event.preventDefault()
            if (!validationError) void run()
          }}
        >
          <Field label="Strategy" htmlFor="bt-strategy" hint={strategy.description}>
            <NativeSelect
              id="bt-strategy"
              value={strategyId}
              onChange={(e) => {
                setStrategyId(e.target.value)
                setParameters(defaultParameters(e.target.value))
              }}
            >
              {STRATEGIES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </NativeSelect>
          </Field>

          <Field label="Timeframe">
            <TimeframeSelector value={timeframe} onChange={setTimeframe} className="self-start" />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="From" htmlFor="bt-from">
              <Input id="bt-from" type="date" className="num text-xs md:text-xs" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="To" htmlFor="bt-to">
              <Input id="bt-to" type="date" className="num text-xs md:text-xs" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <Field label="Starting balance ($)" htmlFor="bt-balance">
              <Input id="bt-balance" type="number" min={100} step={100} className="num" value={startingBalance} onChange={(e) => setStartingBalance(e.target.value)} />
            </Field>
            <Field label="Risk per trade (%)" htmlFor="bt-risk">
              <Input id="bt-risk" type="number" min={0.1} max={10} step={0.1} className="num" value={riskPercent} onChange={(e) => setRiskPercent(e.target.value)} />
            </Field>
          </div>

          <fieldset className="space-y-3 border-t pt-3.5">
            <legend className="eyebrow float-left mb-3 w-full">Strategy parameters</legend>
            <div className="clear-both grid grid-cols-2 gap-3">
              {strategy.parameters.map((p) => (
                <Field key={p.key} label={p.label} htmlFor={`bt-param-${p.key}`}>
                  <Input
                    id={`bt-param-${p.key}`} type="number" min={p.min} max={p.max} step={p.step} className="num"
                    value={parameters[p.key] ?? ''}
                    onChange={(e) => setParameters((current) => ({ ...current, [p.key]: e.target.value }))}
                  />
                </Field>
              ))}
            </div>
          </fieldset>

          {validationError && <p className="text-[11px] text-bear" role="alert">{validationError}</p>}

          <Button type="submit" className="w-full" disabled={status === 'running' || validationError !== null}>
            {status === 'running' ? <Loader2 className="animate-spin" aria-hidden /> : <Play aria-hidden />}
            {status === 'running' ? 'Running simulation…' : 'Run Backtest'}
          </Button>
          <p className="text-[11px] leading-4 text-muted-foreground">
            There is no backtesting engine yet. Results are generated from a seeded random process, do not use the market data, and are identical for identical inputs.
          </p>
        </form>
      </Panel>

      <div className="min-w-0">
        {status === 'running' ? (
          <div className="flex h-72 items-center justify-center gap-2 rounded-md border bg-card text-xs text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Generating simulated result…
          </div>
        ) : status === 'error' ? (
          <div className="rounded-md border bg-card">
            <EmptyState
              icon={TriangleAlert}
              title="Backtest could not be run"
              description={error ?? undefined}
              action={<Button variant="outline" size="sm" onClick={() => void run()}>Try again</Button>}
            />
          </div>
        ) : result ? (
          <BacktestResults result={result} />
        ) : (
          <div className="rounded-md border bg-card">
            <EmptyState
              icon={FlaskConical}
              title="No backtest run yet"
              description="Choose a strategy and parameters, then run a simulated backtest to see demo metrics, an equity curve and a trade list."
              className="min-h-72"
            />
          </div>
        )}
      </div>
    </div>
  )
}
