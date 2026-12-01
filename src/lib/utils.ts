export { cn } from 'cn'

const priceFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function formatPrice(value: number, decimals = 2): string {
  if (decimals === 2) return priceFormat.format(value)
  return value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

export function formatSigned(value: number, decimals = 2): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${formatPrice(Math.abs(value), decimals)}`
}

export function formatPercent(value: number, decimals = 2, signed = true): string {
  const sign = !signed ? '' : value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${Math.abs(value).toFixed(decimals)}%`
}

export function formatCurrency(value: number, signed = false): string {
  const sign = value < 0 ? '−' : signed && value > 0 ? '+' : ''
  return `${sign}$${formatPrice(Math.abs(value))}`
}

export function formatCompact(value: number): string {
  return Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

const utcDateTime = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC',
})
const utcDate = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
const localDateTime = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
})

/** Formats a dataset timestamp (unix seconds) in UTC. */
export function formatUtcDateTime(unixSeconds: number): string {
  return `${utcDateTime.format(unixSeconds * 1000).replace(',', '')} UTC`
}

export function formatUtcDate(unixSeconds: number): string {
  return utcDate.format(unixSeconds * 1000)
}

/** Formats a wall-clock timestamp (unix ms) in the user's local time. */
export function formatLocalDateTime(unixMs: number): string {
  return localDateTime.format(unixMs).replace(',', '')
}

/** Formats an ISO yyyy-mm-dd date without timezone shifts. */
export function formatIsoDate(iso: string): string {
  const ms = Date.parse(`${iso}T00:00:00Z`)
  return Number.isNaN(ms) ? iso : utcDate.format(ms)
}

export function todayIso(): string {
  const now = new Date()
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}

export function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
