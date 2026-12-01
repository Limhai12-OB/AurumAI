import {
  ColorType, CrosshairMode, LineStyle,
  type CandlestickData, type ChartOptions, type DeepPartial, type HistogramData, type LineData, type UTCTimestamp,
} from 'lightweight-charts'
import { bollinger, ema, type Series } from '@/lib/indicators'
import type { Candle, Theme } from '@/types'

export interface ChartPalette {
  background: string
  text: string
  grid: string
  border: string
  crosshair: string
  up: string
  down: string
  volumeUp: string
  volumeDown: string
  support: string
  resistance: string
}

export const CHART_PALETTES: Record<Theme, ChartPalette> = {
  dark: {
    background: '#151A20', text: '#8B95A5', grid: '#1D232B', border: '#252B33', crosshair: '#5A6473',
    up: '#22C55E', down: '#EF4444', volumeUp: 'rgba(34,197,94,0.28)', volumeDown: 'rgba(239,68,68,0.28)',
    support: 'rgba(34,197,94,0.75)', resistance: 'rgba(239,68,68,0.75)',
  },
  light: {
    background: '#FFFFFF', text: '#586273', grid: '#EEF0F3', border: '#D5DAE1', crosshair: '#8792A2',
    up: '#15803D', down: '#DC2626', volumeUp: 'rgba(21,128,61,0.25)', volumeDown: 'rgba(220,38,38,0.25)',
    support: 'rgba(21,128,61,0.8)', resistance: 'rgba(220,38,38,0.8)',
  },
}

export const OVERLAY_COLORS = {
  ema20: '#D6A85C',
  ema50: '#5B9CF5',
  ema200: '#B07CF0',
  bollinger: '#7C8798',
} as const

export function baseChartOptions(palette: ChartPalette): DeepPartial<ChartOptions> {
  return {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: palette.background },
      textColor: palette.text,
      fontFamily: "'IBM Plex Mono', ui-monospace, monospace",
      fontSize: 11,
    },
    grid: { vertLines: { color: palette.grid }, horzLines: { color: palette.grid } },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { color: palette.crosshair, style: LineStyle.Dashed, labelBackgroundColor: palette.border },
      horzLine: { color: palette.crosshair, style: LineStyle.Dashed, labelBackgroundColor: palette.border },
    },
    rightPriceScale: { borderColor: palette.border },
    timeScale: { borderColor: palette.border, rightOffset: 6, secondsVisible: false },
  }
}

const asTime = (unixSeconds: number) => unixSeconds as UTCTimestamp

export function toCandleData(candles: Candle[]): CandlestickData[] {
  return candles.map((c) => ({ time: asTime(c.time), open: c.open, high: c.high, low: c.low, close: c.close }))
}

export function toVolumeData(candles: Candle[], palette: ChartPalette): HistogramData[] {
  return candles.map((c) => ({
    time: asTime(c.time),
    value: c.volume,
    color: c.close >= c.open ? palette.volumeUp : palette.volumeDown,
  }))
}

/** Converts an indicator series to line points, skipping warm-up positions. */
export function toLineData(candles: Candle[], series: Series): LineData[] {
  const out: LineData[] = []
  for (let i = 0; i < candles.length; i++) {
    const value = series[i]
    if (value !== null) out.push({ time: asTime(candles[i].time), value })
  }
  return out
}

export type OverlayLineKey = 'ema20' | 'ema50' | 'ema200' | 'bbUpper' | 'bbMiddle' | 'bbLower'

/** Calculates every chart overlay from the candle series. */
export function buildOverlaySeries(candles: Candle[]): Record<OverlayLineKey, Series> {
  const closes = candles.map((c) => c.close)
  const bands = bollinger(closes, 20, 2)
  return {
    ema20: ema(closes, 20),
    ema50: ema(closes, 50),
    ema200: ema(closes, 200),
    bbUpper: bands.upper,
    bbMiddle: bands.middle,
    bbLower: bands.lower,
  }
}
