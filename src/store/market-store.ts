import { create } from 'zustand'
import { ApiError, marketApi } from '@/services/market-api'
import { DatasetError, hasMarketDataset, loadMarketDataset, setMarketDataset, type MarketDataset } from '@/services/market-dataset'
import { sourceTag } from '@/lib/data-status'
import type { DataStatus } from '@/types'

interface MarketState {
  /** `loading` and `error` only apply while no dataset is available to show. */
  phase: 'loading' | 'ready' | 'error'
  /** Incremented whenever a different dataset is installed; components subscribe to it to re-render. */
  version: number
  status: DataStatus | null
  /** Why the latest load failed. Kept even when an older dataset is still being shown. */
  error: string | null
  /** True when that failure was the backend being unreachable rather than returning an error. */
  backendUnreachable: boolean
  refreshing: boolean
  /** Outcome of the last manual refresh, shown next to the refresh control. */
  notice: { tone: 'ok' | 'warn' | 'error'; text: string } | null
  load: (options?: { silent?: boolean }) => Promise<void>
  refresh: () => Promise<void>
}

let loadInFlight: Promise<void> | null = null
let fingerprint = ''

/** Cheap identity of a dataset, so an unchanged poll does not re-render the whole dashboard. */
function fingerprintOf(dataset: MarketDataset): string {
  const candles = dataset.timeframes['5m'].candles
  const last = candles[candles.length - 1]
  const { status } = dataset
  return [last.time, last.close, last.complete, candles.length, status.status, status.source, status.lastSuccessfulUpdate].join('|')
}

function describe(cause: unknown): { message: string; unreachable: boolean } {
  if (cause instanceof ApiError) return { message: cause.message, unreachable: cause.isUnreachable }
  if (cause instanceof DatasetError) return { message: cause.message, unreachable: false }
  return { message: 'Market data could not be loaded.', unreachable: false }
}

export const useMarketStore = create<MarketState>()((set, get) => ({
  phase: 'loading',
  version: 0,
  status: null,
  error: null,
  backendUnreachable: false,
  refreshing: false,
  notice: null,

  load: ({ silent = false } = {}) => {
    if (loadInFlight) return loadInFlight
    if (!silent && !hasMarketDataset()) set({ phase: 'loading', error: null })
    loadInFlight = (async () => {
      try {
        const dataset = await loadMarketDataset()
        const next = fingerprintOf(dataset)
        if (next !== fingerprint || !hasMarketDataset()) {
          fingerprint = next
          setMarketDataset(dataset)
          set((s) => ({ version: s.version + 1 }))
        }
        set({ phase: 'ready', status: dataset.status, error: null, backendUnreachable: false })
      } catch (cause) {
        let { message } = describe(cause)
        const { unreachable } = describe(cause)
        if (!unreachable) {
          // The backend is up but has no usable data: ask it why (e.g. a provider error).
          try {
            const { data } = await marketApi.getStatus()
            set({ status: data })
            if (data.status === 'UNAVAILABLE') message = data.message
          } catch {
            // Keep the original message.
          }
        }
        // Keep showing the dataset already on screen; only the status reflects the failure.
        set({ phase: hasMarketDataset() ? 'ready' : 'error', error: message, backendUnreachable: unreachable })
      } finally {
        loadInFlight = null
      }
    })()
    return loadInFlight
  },

  refresh: async () => {
    if (get().refreshing) return
    set({ refreshing: true, notice: null })
    try {
      const result = await marketApi.refresh()
      const failed = result.timeframes.filter((t) => t.result === 'FAILED')
      const added = result.timeframes.reduce((sum, t) => sum + t.inserted + t.updated, 0)
      set({
        notice: failed.length > 0
          ? { tone: 'error', text: failed[0].message ?? 'The provider request failed.' }
          : { tone: 'ok', text: added > 0 ? `Updated ${added} candles.` : 'Already up to date.' },
      })
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : 'The refresh request failed.'
      const rejected = cause instanceof ApiError && (cause.status === 409 || cause.status === 429)
      set({ notice: { tone: rejected ? 'warn' : 'error', text: message } })
    } finally {
      await get().load({ silent: true })
      set({ refreshing: false })
    }
  },
}))

/** Subscribes a component to dataset changes. Call it in any component that reads market data. */
export function useMarketVersion(): number {
  return useMarketStore((s) => s.version)
}

/** Label for panels calculated from the loaded candles: the provider name, or "Demo data". */
export function useSourceTag(): string {
  return sourceTag(useMarketStore((s) => s.status))
}
