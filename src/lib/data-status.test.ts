import { describe, expect, it } from 'vitest'
import type { DataStatus } from '@/types'
import { formatAge, presentDataStatus, sourceTag } from './data-status'

const base: DataStatus = {
  status: 'CONNECTED', mode: 'LIVE', provider: 'Twelve Data', source: 'TWELVE_DATA',
  lastSuccessfulUpdate: '2026-12-01T10:00:00Z', latestCandleTime: '2026-12-01T10:00:00Z',
  ageSeconds: 30, marketOpen: true, refreshIntervalSeconds: 300, message: '',
}

describe('presentDataStatus', () => {
  it('uses the live tone only for provider data that is being collected', () => {
    expect(presentDataStatus(base)).toEqual({ label: 'Connected', tone: 'live' })
  })

  it('never shows demo data as live', () => {
    const demo: DataStatus = { ...base, status: 'DEMO', mode: 'DEMO', provider: 'Demo dataset (simulated)', marketOpen: null }
    expect(presentDataStatus(demo)).toEqual({ label: 'Demo mode', tone: 'demo' })
    expect(sourceTag(demo)).toBe('Demo data')
  })

  it('distinguishes delayed, stale and unavailable data', () => {
    expect(presentDataStatus({ ...base, status: 'DELAYED' }).tone).toBe('warn')
    expect(presentDataStatus({ ...base, status: 'STALE' })).toEqual({ label: 'Stale', tone: 'warn' })
    expect(presentDataStatus({ ...base, status: 'UNAVAILABLE' })).toEqual({ label: 'Unavailable', tone: 'error' })
  })

  it('does not show a closed market as a live connection', () => {
    expect(presentDataStatus({ ...base, marketOpen: false })).toEqual({ label: 'Market closed', tone: 'warn' })
  })

  it('reports an unreachable backend even when older data is still loaded', () => {
    expect(presentDataStatus(base, { backendUnreachable: true })).toEqual({ label: 'Unavailable', tone: 'error' })
    expect(presentDataStatus(null)).toEqual({ label: 'Unavailable', tone: 'error' })
    expect(presentDataStatus(null, { loading: true }).tone).toBe('busy')
  })

  it('shows refresh in progress', () => {
    expect(presentDataStatus(base, { refreshing: true })).toEqual({ label: 'Updating', tone: 'busy' })
  })
})

describe('formatAge', () => {
  it('formats elapsed time coarsely', () => {
    expect(formatAge(null)).toBe('—')
    expect(formatAge(12)).toBe('just now')
    expect(formatAge(260)).toBe('4 min ago')
    expect(formatAge(7300)).toBe('2 h ago')
    expect(formatAge(200_000)).toBe('2 d ago')
  })
})
