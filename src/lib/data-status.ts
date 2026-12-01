import type { DataStatus } from '@/types'

export type StatusTone = 'live' | 'warn' | 'error' | 'demo' | 'busy'

export interface StatusPresentation {
  label: string
  tone: StatusTone
}

/**
 * Maps backend data status to what the UI shows. Green ("live") is reserved for provider
 * data that is being collected successfully; demo data never uses it.
 */
export function presentDataStatus(
  status: DataStatus | null,
  options: { loading?: boolean; refreshing?: boolean; backendUnreachable?: boolean } = {},
): StatusPresentation {
  if (options.refreshing) return { label: 'Updating', tone: 'busy' }
  if (options.backendUnreachable) return { label: 'Unavailable', tone: 'error' }
  if (!status) return options.loading ? { label: 'Connecting', tone: 'busy' } : { label: 'Unavailable', tone: 'error' }
  switch (status.status) {
    case 'DEMO': return { label: 'Demo mode', tone: 'demo' }
    case 'CONNECTED': return { label: status.marketOpen === false ? 'Market closed' : 'Connected', tone: status.marketOpen === false ? 'warn' : 'live' }
    case 'UPDATING': return { label: 'Updating', tone: 'busy' }
    case 'DELAYED': return { label: 'Delayed', tone: 'warn' }
    case 'STALE': return { label: 'Stale', tone: 'warn' }
    default: return { label: 'Unavailable', tone: 'error' }
  }
}

/** "just now", "4 min ago", "3 h ago", "2 d ago". */
export function formatAge(seconds: number | null): string {
  if (seconds === null) return '—'
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`
  return `${Math.floor(seconds / 86_400)} d ago`
}

/** Short label for panels whose content is calculated from the loaded candles. */
export function sourceTag(status: DataStatus | null): string {
  if (!status) return 'No data'
  return status.mode === 'DEMO' ? 'Demo data' : status.provider
}
