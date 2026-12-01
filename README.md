# AurumAI

Trading intelligence dashboard for **XAUUSD** (Gold / US Dollar).

- **Phase 1** — React dashboard (chart, indicators, multi-timeframe view, journal, alerts, …).
- **Phase 2** — market data infrastructure: a Spring Boot backend that collects XAUUSD candles
  from a provider, validates them, stores them in PostgreSQL and serves them to the dashboard,
  which no longer generates any prices itself.
- **Phase 3** — a machine learning research pipeline: a Python service that builds datasets from
  the stored candles, trains and evaluates models, and serves predictions through the backend.
  Documentation: **[docs/ML.md](docs/ML.md)**.
- **Phase 4 (this phase)** — a real backtesting engine with trading costs, including
  out-of-sample backtests of the model's calls, and a target sensitivity analysis.
  Documentation: **[docs/BACKTESTING.md](docs/BACKTESTING.md)**.

> **Data honesty.** Without a provider API key the backend runs in **demo mode** and serves a
> simulated dataset that is labelled as such everywhere. Real-provider access has been
> implemented and tested against recorded responses, but **has not been verified with a real
> API key** (none was available). For the same reason **no model has been trained on real
> XAUUSD data**: the ML pipeline has only been run on the demo dataset, and its output is
> labelled *demo*, and every backtest so far has run on demo data. Trade scenarios and the AI
> analysis text are still unvalidated demos regardless of the data source. Nothing here is
> financial advice.

## Quick start

Requirements: Docker, Node 20+. (Java 21 only if you run the backend outside Docker.)

```bash
cp .env.example .env            # optional: add MARKET_DATA_API_KEY for real data
docker compose up -d --build    # PostgreSQL + backend (:8080) + ML service (:8000)
npm install
npm run dev                     # dashboard on http://localhost:5173
```

The header shows the data status. With no key it reads **Demo mode**. A fresh clone has no
trained model, so the prediction panel reads **Model unavailable** until you train and promote
one — see [Machine learning](#machine-learning-phase-3).

### Enabling real XAUUSD data

1. Create a Twelve Data account and API key at <https://twelvedata.com>.
2. Put it in `.env`: `MARKET_DATA_API_KEY=your_key` (never commit `.env`).
3. `docker compose up -d backend` (or restart the host-run backend).

On startup the backend backfills each timeframe and the header changes to **Connected**. If the
key is rejected or the plan does not cover XAU/USD, the header shows **Unavailable** with the
provider's error — the app does not fall back to demo prices.

### Running the backend on the host instead

```bash
docker compose up -d postgres
cd backend
set -a; source ../.env; set +a   # if you created .env
./mvnw spring-boot:run           # needs JAVA_HOME pointing at a JDK 21
```

## Machine learning (Phase 3)

Details, methodology and results are in **[docs/ML.md](docs/ML.md)**. In short:

- **Target:** over the next 12 × 15m candles (3 hours), is the close-to-close return above
  `+0.3 × ATR14/close × √12` (UP), below the negative of it (DOWN), or in between (SIDEWAYS).
- **Features:** 55 leak-free features from 15m candles plus closed 1h and 4h candles. No volume.
- **Models:** majority baseline, Logistic Regression, XGBoost. Chronological 70/15/15 split with
  purging, 5-fold walk-forward, calibration on validation, one final test evaluation.
- **Nothing is promoted automatically**, there is no training endpoint, and a missing model is
  reported as missing — never replaced by a placeholder forecast.
- The decision is `WAIT` unless the model beat the baseline, is acceptably calibrated, was trained
  on real data and is confident enough.

```bash
cd ml-service
python3.12 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m app.cli assess          # is there enough history?
.venv/bin/python -m app.cli train           # trains candidates and writes a report
.venv/bin/python -m app.cli models
.venv/bin/python -m app.cli promote <model_version>
```

(or `docker compose run --rm ml-service python -m app.cli ...`). The backend's regular
collection keeps only ~1000 candles per timeframe; training needs the
[historical backfill](docs/ML.md#historical-backfill) first.

**Result so far (demo data only):** on the simulated dataset both models beat the baseline
(test balanced accuracy 0.40–0.42 against 0.33) by learning the simulator's own session
volatility cycle. That validates the pipeline and says nothing about gold. XGBoost did not
clearly beat Logistic Regression.

## Backtesting (Phase 4)

Details: **[docs/BACKTESTING.md](docs/BACKTESTING.md)**.

- Simulates EMA crossover, RSI mean reversion, Bollinger breakout or the model's UP/DOWN calls
  candle by candle on stored data. Signals execute at the next candle's open; stops are assumed
  to be hit before targets; every fill pays spread and slippage.
- Model backtests run only on dates the model never saw (after its test split starts).
- Every run is stored and can be reopened from the Backtesting page.
- `python -m app.cli sensitivity` checks how walk-forward results depend on the target's horizon
  and threshold, without touching the test set.

**Result so far (demo data only):** the demo model's calls lost 17.8% out-of-sample after costs
(121 trades, profit factor 0.77), even though the model beat its classification baseline. That
is the point of this phase: classification skill and profitability are different things.

## Architecture

```
Twelve Data ──► TwelveDataProvider (adapter) ─┐
Demo dataset ─► DemoMarketDataProvider ───────┤  MarketDataProvider interface
                                              ▼
                        MarketDataCollectionService  (backfill, incremental, scheduling, run lock)
                                              ▼
                              CandleValidator  (reject + record, never repair)
                                              ▼
                         PostgreSQL  (Flyway schema, one row per candle per source)
                                              ▼
              REST API /api/v1/market  (candles, indicators, overview, status, refresh)
                                              ▼
                 React dashboard  (Vite dev proxy → backend; never calls the provider)

PostgreSQL ──(read-only)──► ml-service (Python: dataset, features, training, inference)
                                  ▲
        Spring `prediction` package ── /api/v1/predictions ──► React
```

### Backend (`backend/`, Java 21, Spring Boot 3.5, Maven wrapper)

| Package | Responsibility |
|---|---|
| `provider` | `MarketDataProvider` abstraction, error classification, provider selection |
| `provider.twelvedata` | Twelve Data adapter: auth header, symbol/interval mapping, parsing, retries, local rate limiter |
| `provider.demo` | Deterministic simulated dataset used when no key is configured |
| `validation` | Candle validation and normalisation |
| `persistence` | JPA entities, repositories, `CandleStore` (upsert, queries) |
| `collection` | Backfill / incremental collection, scheduler, manual-refresh guard, market calendar |
| `indicator` | Indicator maths and the indicators service |
| `market` | Read services (candles, overview, status) and data-status derivation |
| `api` | REST controller, DTOs, error handling |
| `prediction` | ML service client, prediction storage, outcome tracking, predictions API |
| `backtest` | Backtests API: validation, single-flight guard, stored runs |
| `admin` | Token-guarded historical backfill endpoint |
| `config` | Typed configuration, CORS, clock |

### Frontend integration (`src/`)

- `services/market-api.ts` — typed client for the backend.
- `services/market-dataset.ts` — loads candles + indicator series for all five timeframes.
- `services/market-data.ts` — synchronous read model the existing panels use.
- `store/market-store.ts` — load / refresh / polling state; `components/layout/DataStatusBadge.tsx`
  shows provider, mode, status, last update and a refresh button.
- Indicators are calculated **once, on the backend**; the chart overlays, indicator cards and
  oscillator panel all read those series, so they cannot disagree.
- If the backend is unreachable or has no data, market pages show an explicit unavailable state.

## Market data provider

**Selected: [Twelve Data](https://twelvedata.com/docs)** (`GET /time_series`).

| Considered | Outcome |
|---|---|
| **Twelve Data** | Chosen. Documented REST API, API-key auth, all five intervals native (`5min`, `15min`, `1h`, `4h`, `1day`), up to 5000 candles per call, date-range queries, explicit error codes. Docs and error format were checked against the live API. |
| OANDA v20 | Strong candidate (bid/ask/mid candles, `complete` flag, tick volume, free practice account). Its documentation could not be reached from the development environment, so no adapter was written from unverified assumptions. A good second adapter. |
| Dukascopy | No documented public REST API for candles was found; not suitable. |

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

## Environment variables

See `.env.example`.

| Variable | Default | Purpose |
|---|---|---|
| `MARKET_DATA_PROVIDER` | `auto` | `auto` (Twelve Data if a key is set, else demo), `twelvedata`, `demo` |
| `MARKET_DATA_API_KEY` | – | Twelve Data API key (backend only) |
| `MARKET_DATA_BASE_URL` | `https://api.twelvedata.com` | Provider base URL |
| `MARKET_DATA_REFRESH_INTERVAL` | `5m` | Minimum gap between provider calls per timeframe |
| `MARKET_DATA_REQUESTS_PER_MINUTE` | `8` | Local request budget |
| `MARKET_DATA_BACKFILL_CANDLES` | `1000` | Candles requested per timeframe on first run |
| `MARKET_DATA_SCHEDULED_REFRESH` | `true` | Disable to refresh only manually |
| `DATABASE_URL` / `DATABASE_USERNAME` / `DATABASE_PASSWORD` | local defaults | PostgreSQL connection |
| `SERVER_PORT` | `8080` | Backend port |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | Only needed when not using the dev proxy |
| `ADMIN_TOKEN` | – | Enables the admin backfill endpoint; empty disables it |
| `ML_SERVICE_URL` | `http://localhost:8000` | Where the backend reaches the ML service |
| `ML_SERVICE_TIMEOUT` | `5s` | Timeout for ML service calls |
| `ML_BACKTEST_TIMEOUT` | `60s` | Timeout for a backtest run |
| `ML_AUTO_GENERATE` | `true` | Predict automatically for each newly completed 15m candle |
| `ML_DATABASE_URL` | local default | libpq URL the ML service reads candles from |
| `ML_ARTIFACT_DIR` | `artifacts` | Models, dataset snapshots, reports |
| `ML_DATA_SOURCE` | `auto` | Source to train on: `auto`, `TWELVE_DATA`, `DEMO` |
| `ML_MAX_DATA_AGE_MINUTES` | `45` | Older market data makes a prediction stale |
| `ML_HORIZON_CANDLES` / `ML_TARGET_ATR_MULTIPLE` / `ML_DECISION_THRESHOLD` | 12 / 0.3 / 0.45 | Experimental target and decision parameters |
| `VITE_API_BASE_URL` | empty | Backend origin for a deployed frontend build |
| `VITE_API_PROXY_TARGET` | `http://localhost:8080` | Dev-server proxy target |

`MARKET_DATA_API_SECRET` is not used: Twelve Data authenticates with a single key.

## Testing

```bash
cd backend && ./mvnw test                         # in-memory H2 (PostgreSQL mode), no Docker or API key needed
cd ml-service && .venv/bin/python -m pytest       # synthetic fixtures, no database needed
npm test                                          # frontend unit tests
npm run build                                     # type-check + production build
```

Backend tests cover provider response parsing and error classification, the adapter against
mocked HTTP (auth header, retries, rate limiter), candle validation, indicator maths with
hand-computed values, persistence (duplicates, forming-candle updates, source separation),
collection behaviour (backfill, incremental, cooldown, market-closed, rate-limit abort) and the
REST API.

## Known limitations

- Real Twelve Data access is unverified without a key, including whether the daily and 4h
  candle boundaries for XAU/USD match the assumptions above. If 4h candles are not hour-aligned
  they will be rejected and visible in `market_candle_rejection`.
- The market calendar (Fri 22:00 – Sun 22:00 UTC closed) is approximate and ignores holidays.
- Polling only; no streaming, no tick data, no bid/ask.
- No model has been trained on real XAUUSD data; see docs/ML.md for the ML limitations.
- Alerts are not evaluated against market data.
- Backtests ignore margin, financing, variable spreads and liquidity; see docs/BACKTESTING.md.
- The frontend loads 1000 candles per timeframe up front; there is no lazy history loading.
- No authentication on the API or the ML service (local development only); the admin endpoint is
  protected only by a shared token.
