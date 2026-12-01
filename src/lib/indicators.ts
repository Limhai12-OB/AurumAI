import type { Candle } from '@/types'

/** All series are aligned to the input; warm-up positions are null. */
export type Series = (number | null)[]

export function sma(values: number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null)
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    if (i >= period) sum -= values[i - period]
    if (i >= period - 1) out[i] = sum / period
  }
  return out
}

/** Exponential moving average, seeded with the SMA of the first `period` values. */
export function ema(values: number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null)
  if (values.length < period) return out
  const k = 2 / (period + 1)
  let prev = 0
  for (let i = 0; i < period; i++) prev += values[i]
  prev /= period
  out[period - 1] = prev
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k)
    out[i] = prev
  }
  return out
}

export interface BollingerBands {
  upper: Series
  middle: Series
  lower: Series
}

export function bollinger(values: number[], period = 20, multiplier = 2): BollingerBands {
  const middle = sma(values, period)
  const upper: Series = new Array(values.length).fill(null)
  const lower: Series = new Array(values.length).fill(null)
  for (let i = period - 1; i < values.length; i++) {
    const mean = middle[i] as number
    let variance = 0
    for (let j = i - period + 1; j <= i; j++) variance += (values[j] - mean) ** 2
    const deviation = Math.sqrt(variance / period) * multiplier
    upper[i] = mean + deviation
    lower[i] = mean - deviation
  }
  return { upper, middle, lower }
}

/** Relative Strength Index with Wilder smoothing. */
export function rsi(values: number[], period = 14): Series {
  const out: Series = new Array(values.length).fill(null)
  if (values.length <= period) return out
  let gain = 0
  let loss = 0
  for (let i = 1; i <= period; i++) {
    const delta = values[i] - values[i - 1]
    if (delta >= 0) gain += delta
    else loss -= delta
  }
  gain /= period
  loss /= period
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss)
  for (let i = period + 1; i < values.length; i++) {
    const delta = values[i] - values[i - 1]
    gain = (gain * (period - 1) + Math.max(delta, 0)) / period
    loss = (loss * (period - 1) + Math.max(-delta, 0)) / period
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss)
  }
  return out
}

export interface Macd {
  macd: Series
  signal: Series
  histogram: Series
}

export function macd(values: number[], fast = 12, slow = 26, signalPeriod = 9): Macd {
  const fastEma = ema(values, fast)
  const slowEma = ema(values, slow)
  const line: Series = values.map((_, i) =>
    fastEma[i] !== null && slowEma[i] !== null ? (fastEma[i] as number) - (slowEma[i] as number) : null,
  )
  const start = line.findIndex((v) => v !== null)
  const signal: Series = new Array(values.length).fill(null)
  if (start >= 0) {
    const signalValues = ema(line.slice(start) as number[], signalPeriod)
    signalValues.forEach((v, i) => (signal[start + i] = v))
  }
  const histogram: Series = line.map((v, i) => (v !== null && signal[i] !== null ? v - (signal[i] as number) : null))
  return { macd: line, signal, histogram }
}

/** Average True Range with Wilder smoothing. */
export function atr(candles: Candle[], period = 14): Series {
  const out: Series = new Array(candles.length).fill(null)
  if (candles.length <= period) return out
  const trueRange = (i: number) => {
    const c = candles[i]
    const prevClose = candles[i - 1].close
    return Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose))
  }
  let value = 0
  for (let i = 1; i <= period; i++) value += trueRange(i)
  value /= period
  out[period] = value
  for (let i = period + 1; i < candles.length; i++) {
    value = (value * (period - 1) + trueRange(i)) / period
    out[i] = value
  }
  return out
}

/** Volume-weighted average price, re-anchored at the start of each UTC day. */
export function vwap(candles: Candle[]): Series {
  const out: Series = new Array(candles.length).fill(null)
  let day = -1
  let cumulativePv = 0
  let cumulativeVolume = 0
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]
    const candleDay = Math.floor(c.time / 86_400)
    if (candleDay !== day) {
      day = candleDay
      cumulativePv = 0
      cumulativeVolume = 0
    }
    cumulativePv += ((c.high + c.low + c.close) / 3) * c.volume
    cumulativeVolume += c.volume
    out[i] = cumulativeVolume > 0 ? cumulativePv / cumulativeVolume : c.close
  }
  return out
}

export function lastValue(series: Series): number | null {
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i] !== null) return series[i]
  }
  return null
}
