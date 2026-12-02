# AurumAI

A research and decision-support platform for **XAUUSD** (gold against the US dollar): a market
dashboard, a market-data pipeline, a machine-learning forecasting pipeline with honest
evaluation, and a backtester.

It does not trade. There is no broker connection and no order execution, and nothing here is
financial advice.

> **Where the project stands.** The whole pipeline works end to end and has been run on two
> years of real XAUUSD candles. On that data **no model has shown established predictive skill**,
> and trading the model's calls out of sample lost money. The app therefore never issues a
> directional call; it shows probabilities for research. See [Current status](#current-status).

## Core features

| Area | What it does |
|---|---|
| Dashboard | Candlestick chart (5m–1D) with EMA, Bollinger and support/resistance overlays, market overview, indicators, multi-timeframe view, market structure |
| Market data | Collects candles from a provider, validates every row, stores them in PostgreSQL, reports data freshness. A labelled simulated dataset is used when no provider key is configured |
| Forecasting | Builds leak-free datasets, trains a baseline, Logistic Regression and XGBoost, evaluates them chronologically with walk-forward folds, calibration and block-bootstrap intervals, and serves predictions from a manually promoted model |
| Prediction tracking | Stores every prediction with its model version and data timestamp, and records the outcome once the forecast horizon has passed |
| Backtesting | Simulates rule strategies and the model's calls candle by candle with trading costs; walk-forward retrain-and-trade test with criteria fixed in advance |
| Journal, alerts, settings | Local trade journal and alert list (stored in the browser), preferences |

Still placeholders, labelled as such in the UI: trade scenarios, the "AI analysis" text
(template-based, no language model), market context, and alert evaluation.

## Architecture

```
                         ┌───────────────────────────── PostgreSQL ─────────────────────────────┐
                         │ market_candle · market_candle_rejection · market_data_sync           │
                         │ prediction_record · backtest_run                                     │
                         └───────▲──────────────────────────────────────────────▲───────────────┘
                                 │ read/write                                   │ read-only
Data provider ──► Spring Boot backend (:8080) ───── HTTP, timeouts ───► Python ML service (:8000)
(Massive, Twelve   collection · validation · market API                 dataset · features · training
 Data, or demo)    predictions API · backtests API                      evaluation · inference · backtests
                                 ▲                                              │
                                 │ /api (dev proxy)                             ▼
                        React frontend (:5173)                     ml-service/artifacts/
                                                                   models · datasets · reports
```

- The **backend** is the only client of the data provider and of the ML service. The frontend
  only talks to the backend; provider credentials never reach the browser.
- The **ML service** reads candles from PostgreSQL read-only. Training, evaluation and promotion
  are command-line operations; its HTTP API only serves predictions, model information and
  read-only backtests.
- Detailed documentation: [docs/MARKET_DATA.md](docs/MARKET_DATA.md) ·
  [docs/ML.md](docs/ML.md) · [docs/BACKTESTING.md](docs/BACKTESTING.md).

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, Lightweight Charts, Recharts, Zustand, React Router, Vitest |
| Backend | Java 21, Spring Boot 3.5 (Web, Data JPA, Validation), Flyway, Maven wrapper, JUnit |
| ML service | Python 3.12, FastAPI, pandas, NumPy, scikit-learn, XGBoost, joblib, matplotlib, pytest (versions pinned in `ml-service/requirements.txt`) |
| Data | PostgreSQL 17 |
| Runtime | Docker Compose |

## Repository structure

```
├── src/                     React frontend
│   ├── app/                 shell, router, navigation
│   ├── components/          layout, dashboard panels, shared UI, shadcn primitives
│   ├── features/            analysis, predictions, backtest, journal, alerts
│   ├── pages/               one component per route
│   ├── services/            backend API clients and the market read model
│   ├── store/               Zustand stores
│   └── lib/, types/, styles/
├── backend/                 Spring Boot service
│   └── src/main/java/com/aurumai/
│       ├── provider/        MarketDataProvider + Massive, Twelve Data and demo adapters
│       ├── collection/      backfill, incremental collection, scheduler
│       ├── validation/      candle validation
│       ├── persistence/     entities, repositories, CandleStore
│       ├── indicator/       indicator maths
│       ├── market/, api/    market read services and REST API
│       ├── prediction/      ML client, prediction storage, outcome tracking, predictions API
│       ├── backtest/        backtests API and stored runs
│       └── admin/           token-guarded historical backfill
│   └── src/main/resources/db/migration/   Flyway migrations V1–V3
├── ml-service/              Python ML service
│   ├── app/                 data, dataset, features, labels, models, training,
│   │                        evaluation, artifacts, inference, backtest, api, cli.py
│   └── tests/
├── docs/                    MARKET_DATA.md, ML.md, BACKTESTING.md
├── docker-compose.yml
└── .env.example
```

`ml-service/artifacts/` (models, dataset snapshots, reports) and `.env` are git-ignored.

## Prerequisites

- Docker with Docker Compose — runs PostgreSQL, the backend and the ML service.
- Node.js 20+ — runs the frontend.
- Only for running services outside Docker: JDK 21 (backend) and Python 3.12 (ML service).

## Quick start (demo mode)

```bash
cp .env.example .env            # the defaults run without any API key
docker compose up -d --build    # PostgreSQL :5432, backend :8080, ML service :8000
npm install
npm run dev                     # frontend on http://localhost:5173
```

What you get: the dashboard on a **simulated demo dataset** (the header reads *Demo mode*) and a
prediction panel reading *Model unavailable*, because a fresh clone contains no trained model.
Both are stated in the UI; nothing is filled in with placeholders.

`docker compose ps` should show all three services as healthy. Stop with `docker compose down`
(data is kept in the `aurumai-postgres` volume; add `-v` to delete it).

## Environment variables

Copy `.env.example` to `.env`. Never commit `.env`.

| Variable | Default | Purpose |
|---|---|---|
| `MARKET_DATA_PROVIDER` | `auto` | `auto` (Twelve Data if a key is set, else demo), `massive`, `twelvedata`, `demo` |
| `MARKET_DATA_API_KEY` | – | API key of the selected provider (backend only) |
| `MARKET_DATA_BASE_URL` | provider default | Provider base URL override |
| `MARKET_DATA_REFRESH_INTERVAL` | `5m` | Minimum gap between provider calls per timeframe |
| `MARKET_DATA_REQUESTS_PER_MINUTE` | `8` | Local request budget (use 4 for Massive's Basic plan) |
| `MARKET_DATA_BACKFILL_CANDLES` | `1000` | Candles requested per timeframe on first run |
| `MARKET_DATA_SCHEDULED_REFRESH` | `true` | Set `false` to refresh only manually |
| `DATABASE_URL` / `DATABASE_USERNAME` / `DATABASE_PASSWORD` | local defaults | PostgreSQL connection (backend) |
| `DATABASE_NAME` / `DATABASE_PORT` | `aurumai` / `5432` | Compose database name and host port |
| `SERVER_PORT` | `8080` | Backend host port |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | Needed only without the dev proxy |
| `ADMIN_TOKEN` | – | Enables the historical backfill endpoint; empty disables it |
| `ML_SERVICE_URL` | `http://localhost:8000` | Where the backend reaches the ML service (Compose sets it) |
| `ML_SERVICE_TIMEOUT` / `ML_BACKTEST_TIMEOUT` | `5s` / `60s` | Timeouts for ML service calls |
| `ML_AUTO_GENERATE` | `true` | Predict automatically for each newly completed 15m candle |
| `ML_SERVICE_PORT` | `8000` | ML service host port |
| `ML_DATABASE_URL` | local default | libpq URL the ML service reads candles from |
| `ML_ARTIFACT_DIR` | `artifacts` | Artifact directory for the ML service run on the host |
| `ML_ARTIFACTS_PATH` | `./ml-service/artifacts` | Host folder Compose mounts as the artifact directory |
| `ML_DATA_SOURCE` | `auto` | Source to train on: `auto` (real data if present, else demo), `MASSIVE`, `TWELVE_DATA`, `DEMO` |
| `ML_MAX_DATA_AGE_MINUTES` | `45` | Older market data makes a prediction stale |
| `ML_HORIZON_CANDLES` / `ML_TARGET_ATR_MULTIPLE` / `ML_DECISION_THRESHOLD` | 12 / 0.3 / 0.45 | Experimental target and decision parameters |
| `VITE_API_BASE_URL` | empty | Backend origin for a deployed frontend build |
| `VITE_API_PROXY_TARGET` | `http://localhost:8080` | Where the dev server proxies `/api` |

## Local development

**Everything in Docker except the frontend** (the quick start above) is the simplest setup.

**Backend on the host**

```bash
docker compose up -d postgres ml-service
cd backend
set -a; source ../.env; set +a
./mvnw spring-boot:run          # needs JAVA_HOME pointing at JDK 21
```

**ML service on the host**

```bash
cd ml-service
python3.12 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/uvicorn app.api.main:app_factory --factory --port 8000
```

The command-line tools below can be run either from that virtualenv
(`.venv/bin/python -m app.cli …`) or in the container
(`docker compose run --rm ml-service python -m app.cli …`). Train and evaluate in the same
environment: see [Reproducibility](docs/ML.md#reproducibility).

**Frontend** — `npm run dev`. The dev server proxies `/api` to the backend.

## Database

PostgreSQL, with the schema owned by Flyway. Migrations run automatically when the backend
starts; Hibernate only validates.

| Migration | Tables |
|---|---|
| `V1__market_data_schema.sql` | `market_candle`, `market_candle_rejection`, `market_data_sync` |
| `V2__prediction_record.sql` | `prediction_record` |
| `V3__backtest_run.sql` | `backtest_run` |

Candles from different sources (`MASSIVE`, `TWELVE_DATA`, `DEMO`) are stored side by side and
are never mixed in a query, a dataset or a model.

## Using real market data

1. Get a provider key. **Massive (Polygon.io)** has been verified with a real key: its Basic plan
   covers gold with two years of history, delivered at the end of each UTC day.
2. In `.env`: `MARKET_DATA_PROVIDER=massive`, `MARKET_DATA_API_KEY=…`,
   `MARKET_DATA_REQUESTS_PER_MINUTE=4`, and an `ADMIN_TOKEN` of your choice.
3. `docker compose up -d backend`. The header shows the provider and the data status.
4. Collect history for training (see [historical backfill](docs/ML.md#historical-backfill)).

If a key is rejected or a plan does not cover the data, the header shows *Unavailable* with the
provider's message. The app never falls back to demo prices. Provider details, including the
unverified Twelve Data adapter, are in [docs/MARKET_DATA.md](docs/MARKET_DATA.md).

## Model workflow

All commands are `python -m app.cli <command>` in the ML service environment.

| Step | Command | Result |
|---|---|---|
| Check the data | `assess` | Stored history, quality, exclusions, whether there is enough to train |
| Train and evaluate | `train` | Candidate models and a report under `artifacts/reports/<run>/`; nothing is promoted |
| List | `models` | Versions, data source, verdict, which one is active |
| Re-evaluate | `evaluate <version>` | Re-scores a saved model and confirms the dataset still reproduces |
| Target sensitivity | `sensitivity` | Walk-forward results across horizons and thresholds |
| Walk-forward backtest | `walkforward` | Retrain-and-trade track record judged against fixed criteria |
| Promote | `promote <version>` | Makes that version serve predictions (always manual) |
| Stop serving | `deactivate` | No model is active |

**Evaluation** is chronological throughout: a 70 / 15 / 15 split with the label horizon purged at
each boundary, five expanding walk-forward folds, calibration fitted on validation only, and a
single final test evaluation with block-bootstrap confidence intervals. A model is labelled
`BEATS_BASELINE` only when those intervals exclude "no better than the baseline". Method and
definitions: [docs/ML.md](docs/ML.md).

**Prediction workflow**

1. With a model promoted, the backend asks the ML service for a prediction whenever a new 15m
   candle has completed (or when you press the refresh control on the prediction panel).
2. The ML service builds features from completed candles of the source the model was trained on
   and returns class probabilities, a decision and the reasons for it.
3. The backend validates the response, stores it in `prediction_record` and reports one of
   `VALID`, `STALE`, `DEMO`, `NOT_GENERATED`, `MODEL_UNAVAILABLE`, `INSUFFICIENT_DATA`,
   `SERVICE_UNAVAILABLE`.
4. After the 12-candle horizon the outcome is recorded using the original target definition.

The decision is `WAIT` unless the model was trained on real data, beat the baseline with
supporting intervals, is acceptably calibrated, passed the walk-forward backtest, the data is
fresh, and the top class is UP or DOWN above the decision threshold. UP and DOWN are forecast
classes; they are never presented as buy or sell instructions.

## Testing

```bash
cd backend && ./mvnw test                       # 70 tests; in-memory H2, no Docker or API key needed
cd ml-service && .venv/bin/python -m pytest     # 103 tests; synthetic fixtures, no database needed
npm test                                        # 20 frontend unit tests
npm run build                                   # TypeScript check and production build
```

The suites cover provider adapters against recorded responses, candle validation, persistence,
collection, indicator maths, dataset construction, leakage (features, splits, calibration,
walk-forward), model training and artifact handling, evaluation metrics, bootstrap intervals,
the backtest engine, the REST APIs, and the frontend's state handling. A full run of the stack
from an empty database — start, collect, train, promote, predict, record outcome, restart — was
verified in an isolated Compose project; it is a manual procedure, not an automated test.

## Demo data versus real data

| | Demo | Real |
|---|---|---|
| Source | Simulated series generated by the backend, frozen at a fixed date | Provider candles (`MASSIVE` verified) |
| Shown as | *Demo mode*, *Demo data*, *Demo model*, status `DEMO` | Provider name, status by freshness |
| Models | Flagged `is_demo_data`; never issue a directional call | Subject to the full decision gate |
| Mixing | A model is only ever applied to the source it was trained on | |
| Meaning | Proves the software works. Says nothing about gold | Evidence about gold, within the limits below |

Results on demo data in the documentation are labelled as such and are kept only as a record of
pipeline behaviour.

## Current status

- **Software:** frontend, backend, ML service, database migrations and Docker setup are
  implemented and tested as described above.
- **Data:** two years of real XAUUSD candles (Dec 2024 – Dec 2026) from Massive. That plan
  delivers data a day late, so the app is a research tool rather than a live feed.
- **Model evidence on real data** (44,884 labelled rows; details in
  [docs/ML.md](docs/ML.md#results-on-real-data)):
  - XGBoost: test balanced accuracy 0.392 (95% interval 0.370 – 0.412; chance 0.333), but its
    log-loss improvement over the baseline is 0.004 (−0.030 to +0.031), which includes zero.
  - Logistic Regression: log-loss improvement 0.027 (0.016 – 0.039), but balanced accuracy 0.351
    (0.340 – 0.363), below the required margin.
  - Verdict for both: **no skill demonstrated**. What signal exists is about *when* gold is quiet
    rather than *which way* it moves.
- **Trading evidence** ([docs/BACKTESTING.md](docs/BACKTESTING.md#walk-forward-model-backtest-phase-6)):
  retrained and traded block by block over 14 months, the model's calls lost 21.6% (1 of 8
  blocks profitable). Verdict: **no consistent edge**.
- The promoted model (`xgb-20261202-014431`) carries the "no skill demonstrated" verdict and is
  served as a probability forecast for research; its decision is always `WAIT`.

AurumAI is **not validated as a predictive or trading system for XAUUSD**.

## Known limitations

- One data source, two years, one instrument. Conclusions rest on a single sample.
- Provider data is delayed by a day on the verified plan; the Twelve Data adapter is unverified.
- Candle prices have no bid/ask; backtests assume a fixed spread and ignore margin, financing and
  liquidity, so they are optimistic.
- Features come from price alone: no volume, no economic calendar, no cross-market data.
- XGBoost results differ slightly between operating systems (see
  [Reproducibility](docs/ML.md#reproducibility)); marginal verdicts can change with them.
- The forecast-horizon gap tolerance is defined in the ML configuration and mirrored as a
  constant in the backend's outcome evaluation; they must be changed together.
- No authentication on the APIs; the admin endpoint is protected only by a shared token. Local
  development use only.
- Journal entries and alerts live in the browser's local storage; alerts are not evaluated.
- Trade scenarios, the "AI analysis" text and market context are illustrative placeholders.

## Roadmap

1. A current (not day-late) data feed, if live research predictions are wanted.
2. Reframe the forecasting target around what the model can see — volatility regimes — and test
   it as a filter for rule strategies with the walk-forward tooling.
3. Additional inputs with their own leakage controls: scheduled economic releases, dollar and
   yield series.
4. Server-side journal and alert evaluation; API authentication.
5. Continuous integration running the three test suites.

No item on this list involves automated trading.
