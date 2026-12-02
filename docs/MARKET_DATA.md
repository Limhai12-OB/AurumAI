# Market data

How AurumAI collects, validates, stores and serves XAUUSD candles. The backend is the only
component that talks to a data provider; the frontend and the ML service read what it stored.

```
Massive ─────► MassiveProvider ────────┐
Twelve Data ─► TwelveDataProvider ─────┤  MarketDataProvider interface
Demo dataset ► DemoMarketDataProvider ─┤
                                       ▼
                 MarketDataCollectionService  (backfill, incremental, scheduling, run lock)
                                       ▼
                       CandleValidator  (reject + record, never repair)
                                       ▼
                  PostgreSQL  (Flyway schema, one row per candle per source)
                                       ▼
        REST API /api/v1/market  (candles, indicators, overview, status, refresh)
```

## Market data provider

Two providers are implemented behind the same interface. Massive has been verified with a real
key; Twelve Data has not.

### Massive (Polygon.io)

`GET /v2/aggs/ticker/C:XAUUSD/range/{multiplier}/{timespan}/{from}/{to}` on `api.massive.com`
(`api.polygon.io` answers identically). The endpoint, bearer authentication and error format were
checked against the live API; the rest is from the provider's documentation.

- **Plan.** Verified with a real key on what appears to be the *Currencies Basic* plan: gold is
  covered, history goes back two years, data runs to the end of the previous UTC day, and the
  provider answers 429 above roughly 5 requests per minute (use
  `MARKET_DATA_REQUESTS_PER_MINUTE=4`).
- **What end-of-day means here.** Candles arrive about a day late. That is fine for building
  datasets, training and backtesting. It is not suitable for live use: the header reads
  **Delayed**, and every prediction is marked stale with decision `WAIT`.
- **Ticker.** `C:XAUUSD` (confirmed).
- **Bar alignment.** The provider anchors multi-minute bars to the start of the requested window,
  so the adapter always starts its window on a UTC multiple of the timeframe.
- **Timestamps.** `t` is the bar start in Unix milliseconds, UTC. Bars are built from bid/ask
  quotes; intervals with no quotes have no bar (left as gaps).
- **Volume.** The provider's `v` is a quote count, not traded volume, so it is not stored.
- **Paging.** Long ranges come back in pages; each page is one request and the adapter waits for
  the per-minute budget between them, so a first backfill can take a minute or two.
- **Daily candles** are stored with whatever session start the provider uses.

### Why not OANDA

OANDA's v20 API (free practice account, bid/ask/mid candles) was the first choice for a second provider.
On the network this project was developed on, every `oanda.com` host — documentation and API —
resolves to `127.0.0.1`, so it can be neither read nor reached. No adapter was written from
unverified assumptions and the block was not worked around.

### Twelve Data

`GET /time_series`.

What you need to know about Twelve Data:

- **Plan.** Twelve Data lists XAU/USD under *commodities* (precious metals), and its pricing table
  shows commodities market data as **not included in the free Basic plan** (Grow or higher).
  This has not been confirmed with a real key; if a key lacks access the backend reports
  `PLAN_RESTRICTED` in the status.
- **Rate limits.** Basic: 8 credits/minute, 800/day; one call = one credit. The backend makes
  one call per timeframe per refresh, only when a new candle of that timeframe has started —
  about 415 calls on a full trading day — and stops a run on a 429.
- **Timestamps.** Candle **open** time. Requests use `timezone=UTC`. Daily candles carry a date
  only and are stored as 00:00 UTC; the provider does not document its daily session boundary.
- **Volume.** Not supplied for spot FX-style symbols (confirmed for forex; expected for XAU/USD),
  so volume is stored as `NULL`, the volume histogram is hidden and VWAP is reported unavailable.
- **Price type.** Bid/ask/mid is not documented by the provider.
- **Freshness.** Data is **polled**, not streamed. The UI never calls it "live".
- **Licence.** Individual plans are for personal/internal use; showing the data to other users
  requires a Twelve Data business plan.

Adding another provider: implement `MarketDataProvider`, add a `DataSource` constant, register it
in `ProviderConfiguration`. Nothing else changes.

## Supported timeframes

`5m`, `15m`, `1h`, `4h`, `1d` — fetched natively from the provider (no aggregation in live mode).
The API accepts `1d` or `1D`.

Candle rules:

- Intraday candles up to 1h must sit on exact UTC multiples of their duration; 4h on a whole
  hour; daily on 00:00 UTC. Anything else is rejected.
- `complete=false` marks the candle that was still forming when collected. It is updated in place
  on later refreshes and shown as "forming" in the chart legend.
- Gaps (weekends, holidays, provider outages) are left as gaps. Candles are never synthesised.

## Data validation

Every provider row is checked before storage: missing/unparseable fields, non-positive prices,
high < low, open/close outside the range, negative volume, future timestamps, boundary
alignment, duplicates and ordering. Rejected rows are logged and written to
`market_candle_rejection` with the reason; they are never repaired or replaced.

## Database

PostgreSQL, schema managed by Flyway (`backend/src/main/resources/db/migration`). Hibernate runs
with `ddl-auto: validate`.

| Table | Purpose |
|---|---|
| `market_candle` | `symbol, timeframe, candle_timestamp (timestamptz), open/high/low/close NUMERIC(18,5), volume NUMERIC(20,4) NULL, data_source, complete, validation_status, created_at, updated_at`. Unique on `(symbol, timeframe, data_source, candle_timestamp)`, which is also the query index. |
| `market_candle_rejection` | Audit trail of rejected provider rows. |
| `market_data_sync` | Last attempt / success / error per timeframe and source. |

Demo and provider candles are stored under different `data_source` values and are never mixed
in a response.

## API

Base path `/api/v1/market`. Errors return `{status, error, message, timestamp, path}`.

| Endpoint | Description |
|---|---|
| `GET /overview` | Latest price (close of newest 5m candle), its timestamp, change vs the previous daily close, day O/H/L, data status. Values that cannot be derived are `null`. |
| `GET /candles?symbol=XAUUSD&timeframe=15m&limit=500&from=&to=` | Chronological candles. `limit` 1–5000 (default 500); `from`/`to` are ISO-8601 instants. |
| `GET /indicators?symbol=XAUUSD&timeframe=1h&limit=500` | Indicator series aligned to candle times, plus latest values with `OK` / `INSUFFICIENT_DATA` / `UNAVAILABLE`. |
| `GET /status` | Data status, database health, refresh in progress, last provider error, per-timeframe counts and sync times. |
| `POST /refresh` | Controlled refresh of all timeframes. `409` if a run is active, `429` + `Retry-After` inside the cooldown (default 60 s). |

Data status values: `CONNECTED`, `DELAYED`, `UPDATING`, `STALE`, `UNAVAILABLE`, `DEMO`.

## Technical indicators

Calculated in `IndicatorCalculator` from stored candles: EMA 20/50/200 (SMA-seeded), RSI 14 and
ATR 14 (Wilder smoothing), MACD 12/26/9, Bollinger Bands 20/2 (population σ), session VWAP
(re-anchored each UTC day; only when volume exists, intraday only). Warm-up positions are `null`;
300 extra candles are loaded before the requested window so EMA 200 is defined across it.

## Collection and refresh

- On first start each timeframe is backfilled with `MARKET_DATA_BACKFILL_CANDLES` candles (1000).
- Afterwards a timeframe is refreshed only when a new candle of that timeframe has started and
  not more often than `MARKET_DATA_REFRESH_INTERVAL`; nothing is requested while the market is
  closed (approximately Friday 22:00 to Sunday 22:00 UTC).
- `POST /api/v1/market/refresh` refreshes all timeframes, guarded by a run lock and a cooldown.
- Deeper history for model training is collected with the token-guarded backfill endpoint
  described in [ML.md](ML.md#historical-backfill).
- The data status reported to the UI is `CONNECTED`, `DELAYED`, `UPDATING`, `STALE`,
  `UNAVAILABLE` or `DEMO`. A feed whose newest candle is more than two hours old while the market
  is open is reported as `DELAYED` even when collection itself succeeds.
