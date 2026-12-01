import {
  CandlestickSeries, HistogramSeries, LineSeries, LineStyle, createChart,
  type IChartApi, type IPriceLine, type ISeriesApi, type LineWidth,
} from 'lightweight-charts'
import { Maximize2, Minimize2, RotateCcw, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EmptyState } from '@/components/shared/EmptyState'
import { SimTag } from '@/components/shared/SimTag'
import { TimeframeSelector } from '@/components/shared/TimeframeSelector'
import { Button } from '@/components/ui/button'
import {
  CHART_PALETTES, OVERLAY_COLORS, baseChartOptions, toCandleData, toLineData, toVolumeData,
  type OverlayLineKey,
} from '@/lib/chart-utils'
import { cn, formatCompact, formatPercent, formatPrice, formatUtcDateTime, formatUtcDate } from '@/lib/utils'
import { getCandles, getIndicatorSeries, getMarketStructure } from '@/services/market-data'
import { useMarketVersion, useSourceTag } from '@/store/market-store'
import { useAppStore, type OverlayKey } from '@/store/app-store'
import { useSettingsStore } from '@/store/settings-store'

const INITIAL_VISIBLE_BARS = 150

const OVERLAY_CONTROLS: { key: OverlayKey; label: string; color: string }[] = [
  { key: 'ema20', label: 'EMA 20', color: OVERLAY_COLORS.ema20 },
  { key: 'ema50', label: 'EMA 50', color: OVERLAY_COLORS.ema50 },
  { key: 'ema200', label: 'EMA 200', color: OVERLAY_COLORS.ema200 },
  { key: 'bollinger', label: 'Bollinger', color: OVERLAY_COLORS.bollinger },
  { key: 'levels', label: 'S/R levels', color: '#9CA3AF' },
]

/** Which toggle controls each overlay line. */
const LINE_OWNERS: Record<OverlayLineKey, OverlayKey> = {
  ema20: 'ema20', ema50: 'ema50', ema200: 'ema200', bbUpper: 'bollinger', bbMiddle: 'bollinger', bbLower: 'bollinger',
}
const LINE_KEYS = Object.keys(LINE_OWNERS) as OverlayLineKey[]

interface ChartApi {
  chart: IChartApi
  candle: ISeriesApi<'Candlestick'>
  volume: ISeriesApi<'Histogram'>
  lines: Record<OverlayLineKey, ISeriesApi<'Line'>>
}

interface TradingChartProps {
  className?: string
  /** Tailwind height classes for the non-expanded chart. */
  heightClassName?: string
}

export function TradingChart({ className, heightClassName = 'h-[440px] lg:h-auto lg:min-h-[520px]' }: TradingChartProps) {
  const timeframe = useAppStore((s) => s.timeframe)
  const setTimeframe = useAppStore((s) => s.setTimeframe)
  const overlays = useAppStore((s) => s.overlays)
  const toggleOverlay = useAppStore((s) => s.toggleOverlay)
  const theme = useSettingsStore((s) => s.theme)
  const showVolume = useSettingsStore((s) => s.chart.showVolume)
  const showLegend = useSettingsStore((s) => s.chart.showCrosshairLegend)

  const [expanded, setExpanded] = useState(false)
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  // `version` changes when a refreshed dataset is installed.
  const version = useMarketVersion()
  const tag = useSourceTag()
  const candles = useMemo(() => getCandles(timeframe), [timeframe, version])
  const overlaySeries = useMemo(() => getIndicatorSeries(timeframe), [timeframe, version])
  const structure = useMemo(() => getMarketStructure('1h'), [version])
  const hasVolume = useMemo(() => candles.some((c) => c.volume !== null), [candles])

  const containerRef = useRef<HTMLDivElement>(null)
  const apiRef = useRef<ChartApi | null>(null)
  const priceLinesRef = useRef<IPriceLine[]>([])
  const indexByTimeRef = useRef(new Map<number, number>())
  /** Which chart instance/timeframe the view was last positioned for. */
  const viewKeyRef = useRef('')

  const resetView = useCallback(() => {
    const api = apiRef.current
    if (!api) return
    const count = api.candle.data().length
    api.chart.timeScale().setVisibleLogicalRange({ from: count - INITIAL_VISIBLE_BARS, to: count + 6 })
    api.chart.priceScale('right').applyOptions({ autoScale: true })
  }, [])

  // Create the chart once per theme; data and visibility are applied by the effects below.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const palette = CHART_PALETTES[theme]
    let chart: IChartApi | null = null
    try {
      chart = createChart(container, baseChartOptions(palette))
      const candle = chart.addSeries(CandlestickSeries, {
        upColor: palette.up, downColor: palette.down, borderUpColor: palette.up, borderDownColor: palette.down,
        wickUpColor: palette.up, wickDownColor: palette.down, priceLineColor: palette.crosshair,
      })
      candle.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.22 } })
      const volume = chart.addSeries(HistogramSeries, {
        priceScaleId: 'volume', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false,
      })
      chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } })

      const addLine = (color: string, lineWidth: LineWidth, lineStyle = LineStyle.Solid) =>
        (chart as IChartApi).addSeries(LineSeries, {
          color, lineWidth, lineStyle, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        })
      const lines: ChartApi['lines'] = {
        ema20: addLine(OVERLAY_COLORS.ema20, 2),
        ema50: addLine(OVERLAY_COLORS.ema50, 2),
        ema200: addLine(OVERLAY_COLORS.ema200, 2),
        bbUpper: addLine(OVERLAY_COLORS.bollinger, 1),
        bbMiddle: addLine(OVERLAY_COLORS.bollinger, 1, LineStyle.Dotted),
        bbLower: addLine(OVERLAY_COLORS.bollinger, 1),
      }

      chart.subscribeCrosshairMove((param) => {
        const index = param.time === undefined ? undefined : indexByTimeRef.current.get(param.time as number)
        setHoverIndex(index ?? null)
      })
      apiRef.current = { chart, candle, volume, lines }
      setError(null)
    } catch (cause) {
      chart?.remove()
      setError(cause instanceof Error ? cause.message : 'The chart could not be initialised.')
      return
    }
    return () => {
      chart?.remove()
      apiRef.current = null
      priceLinesRef.current = []
    }
  }, [theme, attempt])

  // Load candles and overlay values for the selected timeframe.
  useEffect(() => {
    const api = apiRef.current
    if (!api) return
    indexByTimeRef.current = new Map(candles.map((c, i) => [c.time, i]))
    api.chart.timeScale().applyOptions({ timeVisible: timeframe !== '1D' })
    api.candle.setData(toCandleData(candles))
    api.volume.setData(toVolumeData(candles, CHART_PALETTES[theme]))
    for (const key of LINE_KEYS) api.lines[key].setData(toLineData(candles, overlaySeries[key]))
    setHoverIndex(null)
    // Position the view when the timeframe or chart instance changes, but keep the user's
    // zoom and scroll position when the same timeframe is simply refreshed with new candles.
    const viewKey = `${timeframe}|${theme}|${attempt}`
    if (viewKeyRef.current !== viewKey) {
      viewKeyRef.current = viewKey
      resetView()
    }
  }, [candles, overlaySeries, timeframe, theme, attempt, resetView])

  // Overlay and volume visibility.
  useEffect(() => {
    const api = apiRef.current
    if (!api) return
    for (const key of LINE_KEYS) api.lines[key].applyOptions({ visible: overlays[LINE_OWNERS[key]] })
    api.volume.applyOptions({ visible: showVolume && hasVolume })
  }, [overlays, showVolume, hasVolume, theme, attempt])

  // Support / resistance price lines from the simulated market structure.
  useEffect(() => {
    const api = apiRef.current
    if (!api) return
    for (const line of priceLinesRef.current) api.candle.removePriceLine(line)
    priceLinesRef.current = []
    if (!overlays.levels) return
    const palette = CHART_PALETTES[theme]
    const add = (price: number, color: string, title: string) =>
      api.candle.createPriceLine({ price, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title })
    priceLinesRef.current = [
      ...structure.resistance.map((zone, i) => add((zone.low + zone.high) / 2, palette.resistance, `R${i + 1}`)),
      ...structure.support.map((zone, i) => add((zone.low + zone.high) / 2, palette.support, `S${i + 1}`)),
    ]
  }, [overlays.levels, structure, theme, attempt])

  // Plain wheel scrolls the page; Ctrl/⌘ + wheel (or trackpad pinch) zooms the chart.
  // In full-screen mode there is no page to scroll, so the wheel always zooms.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const onWheel = (event: WheelEvent) => {
      const zoom = expanded || event.ctrlKey || event.metaKey
      apiRef.current?.chart.applyOptions({ handleScale: { mouseWheel: zoom }, handleScroll: { mouseWheel: zoom } })
    }
    container.addEventListener('wheel', onWheel, { capture: true, passive: true })
    return () => container.removeEventListener('wheel', onWheel, { capture: true })
  }, [expanded])

  // Expanded mode: Escape closes it.
  useEffect(() => {
    if (!expanded) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [expanded])

  const index = hoverIndex ?? candles.length - 1
  const candle = candles[index]
  const previousClose = index > 0 ? candles[index - 1].close : candle.open
  const change = candle.close - previousClose
  const candleTone = candle.close >= candle.open ? 'text-bull' : 'text-bear'
  const activeLines = LINE_KEYS.filter((key) => overlays[LINE_OWNERS[key]] && key !== 'bbMiddle')
  const lineLabels: Record<OverlayLineKey, string> = {
    ema20: 'EMA20', ema50: 'EMA50', ema200: 'EMA200', bbUpper: 'BB↑', bbMiddle: 'BB', bbLower: 'BB↓',
  }

  return (
    <section
      className={cn(
        'flex min-w-0 flex-col border bg-card',
        expanded ? 'fixed inset-0 z-40 rounded-none' : cn('rounded-md', heightClassName),
        className,
      )}
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span className="num text-xs font-semibold text-foreground">XAUUSD</span>
          <SimTag label={tag} />
        </div>
        <TimeframeSelector value={timeframe} onChange={setTimeframe} />
        <div role="group" aria-label="Chart overlays" className="flex flex-wrap items-center gap-1">
          {OVERLAY_CONTROLS.map(({ key, label, color }) => (
            <button
              key={key}
              type="button"
              aria-pressed={overlays[key]}
              onClick={() => toggleOverlay(key)}
              className={cn(
                'flex h-6 items-center gap-1.5 rounded-[4px] border px-2 text-[11px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                overlays[key] ? 'border-input bg-accent text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="h-0.5 w-2.5 rounded-full" style={{ backgroundColor: color, opacity: overlays[key] ? 1 : 0.45 }} aria-hidden />
              {label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1">
          <span className="mr-1 hidden text-[11px] text-muted-foreground 2xl:block">
            {expanded ? 'Scroll to zoom' : 'Ctrl/⌘ + scroll to zoom'} · drag to pan
          </span>
          <Button variant="ghost" size="icon-sm" onClick={resetView} aria-label="Reset chart view" title="Reset view (Ctrl/⌘ + scroll zooms, drag pans)">
            <RotateCcw aria-hidden />
          </Button>
          <Button
            variant="ghost" size="icon-sm" onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Exit full screen' : 'Full-screen chart'} title={expanded ? 'Exit full screen (Esc)' : 'Full screen'}
          >
            {expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
          </Button>
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        {error ? (
          <EmptyState
            icon={TriangleAlert}
            title="Chart failed to render"
            description={error}
            action={<Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}
            className="h-full"
          />
        ) : (
          <>
            {showLegend && (
              <div className="num pointer-events-none absolute top-1.5 left-2 z-10 max-w-[calc(100%-5.5rem)] space-y-0.5 rounded-sm bg-card/75 px-1 py-0.5 text-[11px] leading-4">
                <div className="flex flex-wrap gap-x-3">
                  <span className="text-muted-foreground">
                    {timeframe === '1D' ? formatUtcDate(candle.time) : formatUtcDateTime(candle.time)}
                  </span>
                  {(['open', 'high', 'low', 'close'] as const).map((field) => (
                    <span key={field}>
                      <span className="text-muted-foreground">{field[0].toUpperCase()} </span>
                      <span className={candleTone}>{formatPrice(candle[field])}</span>
                    </span>
                  ))}
                  <span className={change >= 0 ? 'text-bull' : 'text-bear'}>
                    {formatPercent((change / previousClose) * 100)}
                  </span>
                  {showVolume && candle.volume !== null && (
                    <span>
                      <span className="text-muted-foreground">Vol </span>
                      <span className="text-foreground">{formatCompact(candle.volume)}</span>
                    </span>
                  )}
                  {!candle.complete && <span className="font-sans text-primary">forming</span>}
                </div>
                {activeLines.length > 0 && (
                  <div className="flex flex-wrap gap-x-3">
                    {activeLines.map((key) => {
                      const value = overlaySeries[key]?.[index] ?? null
                      return (
                        <span key={key} style={{ color: OVERLAY_COLORS[LINE_OWNERS[key] as keyof typeof OVERLAY_COLORS] }}>
                          {lineLabels[key]} {value === null ? '—' : formatPrice(value)}
                        </span>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
            <div ref={containerRef} className="absolute inset-0" />
          </>
        )}
      </div>
    </section>
  )
}
