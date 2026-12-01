import { Lock, RotateCcw } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { Field } from '@/components/shared/Field'
import { NativeSelect } from '@/components/shared/NativeSelect'
import { NumberInput } from '@/components/shared/NumberInput'
import { Panel } from '@/components/shared/Panel'
import { TimeframeSelector } from '@/components/shared/TimeframeSelector'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { cn, formatCurrency } from '@/lib/utils'
import { useAppStore } from '@/store/app-store'
import { useMarketStore } from '@/store/market-store'
import { DEFAULT_SETTINGS, useSettingsStore } from '@/store/settings-store'
import type { RiskBasis, SizingMethod, Theme } from '@/types'

function SettingRow({ label, description, children }: { label: string; description?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
      <div className="min-w-0 flex-1 basis-56">
        <div className="text-xs font-medium text-foreground">{label}</div>
        {description && <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function Placeholder({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <SettingRow label={label} description={note}>
      <div className="flex h-8 w-56 items-center justify-between gap-2 rounded-md border border-dashed px-2.5 text-xs text-muted-foreground" aria-disabled>
        <span className="truncate">{value}</span>
        <Lock className="size-3.5 shrink-0" aria-hidden />
      </div>
    </SettingRow>
  )
}

export default function SettingsPage() {
  const settings = useSettingsStore()
  const setTimeframe = useAppStore((s) => s.setTimeframe)
  const { hash } = useLocation()
  const dataStatus = useMarketStore((s) => s.status)
  const [stopDistance, setStopDistance] = useState(8)

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [hash])

  const { risk } = settings
  const riskAmount = risk.sizing === 'fixed_fractional' ? (risk.accountBalance * risk.defaultRiskPercent) / 100 : risk.defaultRiskPercent * 100
  // 1 lot = 100 oz, so a $1 move is $100 per lot.
  const lots = riskAmount / (stopDistance * 100)

  return (
    <div className="mx-auto max-w-4xl space-y-3 xl:space-y-4">
      <Panel title="General" tag={null} bodyClassName="divide-y py-0">
        <SettingRow label="Theme" description="AurumAI is designed dark-first; a light theme is available.">
          <div role="group" aria-label="Theme" className="inline-flex rounded-md border bg-background p-0.5">
            {(['dark', 'light'] as Theme[]).map((theme) => (
              <button
                key={theme}
                type="button"
                aria-pressed={settings.theme === theme}
                onClick={() => settings.setTheme(theme)}
                className={cn(
                  'h-6 rounded-[4px] px-3 text-[11px] font-medium capitalize text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50',
                  settings.theme === theme && 'bg-accent text-primary hover:text-primary',
                )}
              >
                {theme}
              </button>
            ))}
          </div>
        </SettingRow>
        <SettingRow label="Default timeframe" description="Timeframe the chart opens with. Changing it also switches the current chart.">
          <TimeframeSelector
            value={settings.defaultTimeframe}
            onChange={(timeframe) => {
              settings.setDefaultTimeframe(timeframe)
              setTimeframe(timeframe)
            }}
          />
        </SettingRow>
        <SettingRow label="Show volume" description="Volume histogram beneath the candles.">
          <Switch checked={settings.chart.showVolume} onCheckedChange={(showVolume) => settings.updateChart({ showVolume })} aria-label="Show volume" />
        </SettingRow>
        <SettingRow label="Show OHLC legend" description="Candle values at the crosshair position.">
          <Switch checked={settings.chart.showCrosshairLegend} onCheckedChange={(showCrosshairLegend) => settings.updateChart({ showCrosshairLegend })} aria-label="Show OHLC legend" />
        </SettingRow>
        <SettingRow label="Dashboard: market structure" description="Support, resistance and swing points panel.">
          <Switch checked={settings.dashboard.showMarketStructure} onCheckedChange={(showMarketStructure) => settings.updateDashboard({ showMarketStructure })} aria-label="Show market structure panel" />
        </SettingRow>
        <SettingRow label="Dashboard: market activity" description="Demo session, sentiment and event context panel.">
          <Switch checked={settings.dashboard.showMarketContext} onCheckedChange={(showMarketContext) => settings.updateDashboard({ showMarketContext })} aria-label="Show market activity panel" />
        </SettingRow>
        <SettingRow label="Dashboard: watchlist" description="XAUUSD and static context instruments.">
          <Switch checked={settings.dashboard.showWatchlist} onCheckedChange={(showWatchlist) => settings.updateDashboard({ showWatchlist })} aria-label="Show watchlist panel" />
        </SettingRow>
      </Panel>

      <Panel title="Risk Preferences" tag={null}>
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Account balance ($)" htmlFor="risk-balance" hint="Used for sizing previews and backtest defaults.">
            <NumberInput id="risk-balance" className="num" value={risk.accountBalance} min={100} max={100_000_000} step={100} onCommit={(accountBalance) => settings.updateRisk({ accountBalance })} />
          </Field>
          <Field label="Default risk per trade (%)" htmlFor="risk-percent" hint="Between 0.1% and 10%.">
            <NumberInput id="risk-percent" className="num" value={risk.defaultRiskPercent} min={0.1} max={10} step={0.1} onCommit={(defaultRiskPercent) => settings.updateRisk({ defaultRiskPercent })} />
          </Field>
          <Field label="Preferred risk/reward (1 : x)" htmlFor="risk-rr" hint="Sets the TP2 distance in trade scenarios.">
            <NumberInput id="risk-rr" className="num" value={risk.preferredRiskReward} min={1} max={10} step={0.5} onCommit={(preferredRiskReward) => settings.updateRisk({ preferredRiskReward })} />
          </Field>
          <Field label="Risk calculated on" htmlFor="risk-basis">
            <NativeSelect id="risk-basis" value={risk.basis} onChange={(e) => settings.updateRisk({ basis: e.target.value as RiskBasis })}>
              <option value="balance">Account balance</option>
              <option value="equity">Account equity</option>
            </NativeSelect>
          </Field>
          <Field label="Position sizing" htmlFor="risk-sizing" hint={risk.sizing === 'fixed_amount' ? 'Risks $100 per 1% setting, regardless of balance.' : 'Risks a fixed percentage of the account.'}>
            <NativeSelect id="risk-sizing" value={risk.sizing} onChange={(e) => settings.updateRisk({ sizing: e.target.value as SizingMethod })}>
              <option value="fixed_fractional">Fixed fractional (%)</option>
              <option value="fixed_amount">Fixed amount ($)</option>
            </NativeSelect>
          </Field>
        </div>

        <div className="mt-4 rounded-md border bg-background p-3.5">
          <div className="eyebrow mb-2.5">Position size preview</div>
          <div className="grid items-end gap-3.5 sm:grid-cols-3">
            <Field label="Stop distance ($ per oz)" htmlFor="risk-stop">
              <NumberInput id="risk-stop" className="num" value={stopDistance} min={0.1} max={500} step={0.5} onCommit={setStopDistance} />
            </Field>
            <div>
              <div className="eyebrow">Risk amount</div>
              <div className="num mt-1 text-lg text-foreground">{formatCurrency(riskAmount)}</div>
            </div>
            <div>
              <div className="eyebrow">Position size</div>
              <div className="num mt-1 text-lg text-primary">{lots.toFixed(2)} lots</div>
            </div>
          </div>
          <p className="mt-2.5 text-[11px] leading-4 text-muted-foreground">
            Arithmetic only (1 lot = 100 oz){risk.basis === 'equity' ? '; equity equals balance in Phase 1 because no account is connected' : ''}. Not a recommendation.
          </p>
        </div>
      </Panel>

      <div id="application" className="scroll-mt-4">
        <Panel title="Application" tag="Read-only" bodyClassName="divide-y py-0">
          <Placeholder
            label="Market data provider"
            value={dataStatus ? `${dataStatus.provider}${dataStatus.mode === 'DEMO' ? '' : ' · polled'}` : 'Backend not reachable'}
            note="Chosen on the backend with MARKET_DATA_PROVIDER and MARKET_DATA_API_KEY. Credentials are never sent to or stored in the browser."
          />
          <Placeholder label="AI provider" value="None — template-based mock" note="No AI API is connected and no credentials are stored." />
          <Placeholder label="Prediction model" value="Demo Model (rule-based)" note="Model selection and parameters will be configurable once a trained model exists." />
        </Panel>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card px-3.5 py-3">
        <p className="text-xs text-muted-foreground">Settings are saved automatically in this browser.</p>
        <Button
          variant="outline" size="sm"
          onClick={() => {
            settings.reset()
            setTimeframe(DEFAULT_SETTINGS.defaultTimeframe)
          }}
        >
          <RotateCcw aria-hidden /> Reset to defaults
        </Button>
      </div>
    </div>
  )
}
