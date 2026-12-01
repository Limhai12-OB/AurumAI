import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, marketApi, toApiTimeframe } from './market-api'

function mockFetch(response: Partial<Response> & { jsonBody?: unknown }) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: response.ok ?? true,
    status: response.status ?? 200,
    headers: response.headers ?? new Headers(),
    json: async () => {
      if (response.jsonBody === undefined) throw new Error('not json')
      return response.jsonBody
    },
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

describe('marketApi', () => {
  it('maps the UI daily timeframe to the backend id', () => {
    expect(toApiTimeframe('1D')).toBe('1d')
    expect(toApiTimeframe('15m')).toBe('15m')
  })

  it('requests candles from the backend, never from a provider', async () => {
    const fetchMock = mockFetch({ jsonBody: { symbol: 'XAUUSD', candles: [] } })

    const result = await marketApi.getCandles('1D', 500)

    expect(result.symbol).toBe('XAUUSD')
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/market/candles?symbol=XAUUSD&timeframe=1d&limit=500')
  })

  it('posts a refresh for XAUUSD', async () => {
    const fetchMock = mockFetch({ jsonBody: { outcome: 'COMPLETED', timeframes: [] } })

    await marketApi.refresh()

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/market/refresh')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ symbol: 'XAUUSD' })
  })

  it('surfaces the backend error message and Retry-After', async () => {
    mockFetch({
      ok: false,
      status: 429,
      headers: new Headers({ 'Retry-After': '42' }),
      jsonBody: { status: 429, message: 'A manual refresh ran recently. Try again in 42 seconds.' },
    })

    const error = await marketApi.refresh().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ kind: 'http', status: 429, retryAfterSeconds: 42, isUnreachable: false })
    expect((error as ApiError).message).toContain('Try again in 42 seconds')
  })

  it('reports an unreachable backend distinctly from an HTTP error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    const error = await marketApi.getStatus().catch((e: unknown) => e)

    expect(error).toMatchObject({ kind: 'network', status: null, isUnreachable: true })
  })

  it('treats a proxy 502 with a non-JSON body as unreachable', async () => {
    mockFetch({ ok: false, status: 502 })

    const error = await marketApi.getOverview().catch((e: unknown) => e)

    expect(error).toMatchObject({ kind: 'http', status: 502, isUnreachable: true })
  })
})
