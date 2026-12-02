# AurumAI ML pipeline (Phase 3)

A reproducible research pipeline that turns stored XAUUSD candles into a three-class probability
forecast, evaluates it honestly, and serves it through the application. It is decision support,
not a trading system: nothing here places orders or estimates profit.

> **Current state of the data.** Since Phase 5 the database holds two years of real XAUUSD candles
> from Massive (Polygon.io), and a model has been trained on them — see
> [Results on real data](#results-on-real-data). The earlier demo-data run is kept below for
> comparison. The provider plan delivers data a day late, so the model is usable for research,
> not for live calls.

## Architecture

```
PostgreSQL market_candle  (written only by the Spring backend)
        │  read-only SQL
        ▼
ml-service (Python)
  data/loader      → candles per data source and timeframe
  dataset/quality  → sort, de-duplicate, drop incomplete / invalid, report gaps
  features/        → 55 leak-free features (15m + 1h + 4h context)
  labels/targets   → UP / DOWN / SIDEWAYS over the next 12 candles
  dataset/builder  → versioned dataset snapshot + metadata
  training/        → majority, Logistic Regression, XGBoost; calibration; report
  evaluation/      → chronological split, walk-forward, metrics, report
  artifacts/store  → versioned models, explicit promotion
  inference/       → prediction from the active model
  api/             → FastAPI: health, model, predict   (no training endpoint)
        │  HTTP, 5 s timeout
        ▼
Spring Boot  (prediction package)
  MlClient → PredictionService → prediction_record table → outcome tracking
  /api/v1/predictions/{latest,history,generate,model,status}
        ▼
React  (Model Prediction panel, Predictions page)
```

The frontend never calls the ML service; the backend is its only client.

## Historical data

| Question | Answer |
|---|---|
| Source | Table `market_candle`, one `data_source` at a time (`MASSIVE`, `TWELVE_DATA` or `DEMO`); sources are never mixed |
| Base timeframe | 15m, completed and validated candles only |
| Context timeframes | 1h and 4h |
| What is stored now | `MASSIVE`: 47,109 15m / 12,185 1h / 3,166 4h candles, 2024-12-05 → 2026-12-01, none rejected. `DEMO`: 30,720 / 7,680 / 1,920, 2023-10-26 → 2025-01-16 |
| Gaps | Real data: 109 weekends plus 546 short intraday gaps on 15m (mostly the daily one-hour break). Gaps are reported, never filled |
| Duplicates / incomplete | Removed and counted; the forming candle is never used |
| Volume | Not used. Twelve Data supplies none for spot gold; demo volume is simulated |

`python -m app.cli assess` prints this for whatever is in the database.

### Historical backfill

The backend's regular collection only keeps the newest ~1000 candles per timeframe, which is far
too little to train on. Deeper history is collected explicitly:

```bash
curl -X POST http://localhost:8080/api/v1/admin/market/backfill \
  -H "X-Admin-Token: $ADMIN_TOKEN" -H 'Content-Type: application/json' \
  -d '{"timeframe":"15m","from":"2023-01-01T00:00:00Z","to":"2025-01-01T00:00:00Z"}'
```

- Requires `ADMIN_TOKEN` to be set on the backend; without it the endpoint is disabled (403).
- Works in chunks of 4000 candles (one provider request each), waits when the provider's
  per-minute budget is exhausted, and reports `completed: false` with the reason if it stops early.
- Repeat for `1h` and `4h`. It is idempotent: re-running a range inserts nothing new.
- On Twelve Data: one credit per request, so two years of 15m data is about 12 requests. Whether
  your plan serves XAU/USD, and how far back, has not been verified (see the README).

## Dataset

Built by `app/dataset/builder.py`. For each 15m candle *i* the **decision time** is its close
(`open time + 15 min`).

Rows are excluded, with the reason counted in the metadata, when:

| Reason | Meaning |
|---|---|
| `feature_warm_up_or_missing` | An indicator is still warming up (e.g. EMA 200, 4h EMA 50) |
| `atr_not_available` | ATR(14) not yet defined, so no threshold |
| `no_future_candle` | One of the last 12 rows: its future is unknown |
| `horizon_spans_gap` | The 12th following candle starts more than 4 candles late (weekend / outage) |

The dataset version is a hash of the configuration and the content, so identical candles and
configuration always give the identical version. Snapshots are written to
`artifacts/datasets/<version>/` (`dataset.csv.gz` + `metadata.json`).

## Target: what UP, DOWN and SIDEWAYS mean

For the candle closing at decision time *t* with close price `P_t` (the **reference price**):

```
future_return    = P_(t+12) / P_t − 1              P_(t+12) = close of the 12th following 15m candle
threshold_return = 0.3 × ATR14_t / P_t × sqrt(12)

UP        future_return >  threshold_return
DOWN      future_return < −threshold_return
SIDEWAYS  otherwise (including exactly on the threshold)
```

- **Horizon:** 12 candles of 15 minutes = 3 hours (`horizon_candles`, configurable).
- **Threshold:** volatility-aware. `ATR14_t` is known at *t*; `sqrt(12)` scales a one-candle range to
  the horizon under a diffusion assumption; `0.3` (`threshold_atr_multiple`) is an experimental choice
  that gives roughly balanced classes on the demo data (31% / 37% / 32%).
- **Target timestamp:** the close of that 12th candle.
- **Overlap:** consecutive rows share 11 of their 12 future candles, so rows are not independent.
  Splits are purged by 12 rows, and the effective sample size is roughly rows ÷ 12.

These are starting values, not validated parameters.

## Features (schema `v1`, 55 features)

All features describe the market at the decision time and are expressed as returns or ratios
(to ATR or price). The full list with descriptions is in `app/features/engineering.py` and in
every model's metadata.

| Group | Examples |
|---|---|
| Price action (11) | 1-candle return, body/range/wicks in ATR units, distance to 24- and 96-candle high/low |
| Momentum (9) | 3/6/12/24-candle returns, RSI 14, stochastic %K, MACD line/signal/histogram |
| Trend (9) | distance to EMA 20/50/200, EMA spreads and alignment, efficiency ratio, slope, share of up closes |
| Volatility (9) | ATR/close, rolling volatility 12 and 48, their ratio, ATR regime, Bollinger width and position |
| Time (7) | UTC hour (sin/cos), weekday, Asian / London / New York / overlap flags |
| Higher timeframe (10) | for 1h and 4h: 3-candle return, RSI 14, EMA 20 distance, EMA 20/50 spread, ATR/close |

Leak prevention:

- Every 15m feature uses only candles up to and including the decision candle. A test recomputes
  features with all later candles removed or altered and requires identical values.
- A higher-timeframe candle is used only once it has **closed**: at 10:15 the newest usable 1h
  candle is 09:00–10:00; the 10:00 candle becomes usable at 11:00. Implemented with a backward
  as-of join on the candle's close time, and tested.
- Sessions are fixed UTC windows (Asian 00–08, London 07–16, New York 12–21, overlap 12–16) with no
  daylight-saving adjustment. They are included as candidates; nothing assumes they are predictive.
- Daily features are not included: the provider does not document its daily session boundary, so
  their alignment cannot be verified.
- Indicator definitions match the Java backend and were cross-checked against it on the same
  candles (EMA, RSI, ATR, MACD, Bollinger agree to better than 1e-8).

## Models

| Model | Purpose | Details |
|---|---|---|
| Majority baseline | Floor | Predicts the training class frequencies for every row |
| Logistic Regression | Benchmark | Standardised inputs (scaler fitted on training rows only), `C=0.1`, balanced class weights |
| XGBoost | Primary candidate | `multi:softprob`, 300 trees, depth 3, learning rate 0.03, row/column subsampling 0.8, `min_child_weight` 20, L2 5, balanced sample weights |

No hyperparameter search is run, so nothing is tuned against validation or test data. All models
use the same seed (`random_seed`, default 42).

## Evaluation

1. **Chronological split** 70 / 15 / 15, never shuffled, with 12 rows purged before each boundary
   so no training label reaches into the next segment.
2. **Walk-forward** on the development rows (train + validation) only: expanding window, 5 folds,
   the first trained on 40% of those rows, 12 rows purged before each evaluation block, every model
   refitted per fold. Probabilities are uncalibrated there.
3. **Calibration** on the validation split only (see below).
4. **Final test** — touched once, after everything else is fixed.

Metrics: accuracy, balanced accuracy, macro precision/recall/F1, per-class precision/recall/F1,
confusion matrix, log loss, multiclass Brier score, expected calibration error and the reliability
table. With three classes, chance is 0.333 balanced accuracy and about 1.099 log loss.

A model's **verdict** is `BEATS_BASELINE` only if its calibrated test log loss is below the majority
baseline's, its test balanced accuracy exceeds 0.353, and its mean walk-forward balanced accuracy
exceeds 0.353. Otherwise it is `NO_SKILL_DEMONSTRATED`.

## Probability calibration

Each class is calibrated one-vs-rest and the row is renormalised. Three options are compared —
none, sigmoid (Platt scaling) and isotonic — by fitting on the first half of validation and
scoring log loss on the second half (12-row purge between them). The winner is refitted on all
validation rows. The test set is not involved.

Calibration quality is `ACCEPTABLE` when the test expected calibration error is ≤ 0.05, otherwise
`POOR`. Both the calibration method and the quality travel with every prediction.

## Decision: UP, DOWN or WAIT

The predicted class is the most probable one. The **decision** is separate and is `WAIT` unless all
of these hold:

- the model was trained on real (not demo) data,
- its verdict is `BEATS_BASELINE` and its calibration quality is `ACCEPTABLE`,
- its calls passed the walk-forward backtest on that data source (`CONSISTENT_EDGE`; see
  [BACKTESTING.md](BACKTESTING.md#walk-forward-model-backtest-phase-6)),
- the market data is not stale,
- the top class is UP or DOWN with probability ≥ `decision_threshold` (default 0.45).

The reasons are returned with the prediction. The threshold is configurable; the report shows
coverage and class precision for 0.40–0.60 on validation rows the calibrator did not see. None of
these thresholds is claimed to be profitable. UP/DOWN are never translated into BUY/SELL.

## Results on real data

**Massive (Polygon.io) XAUUSD, run `20261202-011051`**, dataset `d43ed2acdfac`: 44,884 rows from
2024-12-16 to 2026-12-01 (train 31,406 to 4 May 2026 · validation 6,721 · test 6,733 from 18 Aug 2026).
Class balance 29% DOWN / 39% SIDEWAYS / 32% UP.

| Model | Test balanced acc. | Test log loss | Test Brier | Walk-forward balanced acc. (mean ± sd) | Verdict |
|---|---|---|---|---|---|
| Majority baseline | 0.333 | 1.1038 | 0.6693 | 0.333 ± 0.000 | – |
| Logistic Regression | 0.351 | 1.0763 | 0.6512 | 0.372 ± 0.007 | no skill demonstrated |
| XGBoost | 0.388 | 1.0921 | 0.6514 | 0.373 ± 0.007 | beats baseline |

How to read this:

- **The edge is small and mostly not directional.** XGBoost is above chance in all five walk-forward
  folds (0.366–0.384) and on the test set, but its strength is recognising SIDEWAYS (recall 0.70).
  Directional recall is 0.25 for DOWN and 0.21 for UP, with precision 0.41 and 0.34. Its most
  important features are hour of day and the session flags: it has learned when gold tends to move,
  far more than which way.
- **Logistic Regression fails the test-set bar** (0.351 against the required 0.353), although its
  test log loss is the lowest. It is not promoted.
- **Calibration** (isotonic for XGBoost) left test log loss essentially unchanged (1.0918 → 1.0921);
  test ECE is 0.022 (acceptable).
- **No directional call ever exceeds 50%** on the validation hold-out. At the default 0.45 threshold
  only 2.7% of rows produce a call, with class precision 0.34.
- This is one two-year sample from one provider, with overlapping labels. The out-of-sample backtest
  in [BACKTESTING.md](BACKTESTING.md#results-on-real-data) shows why it is not evidence of profitability.

`xgb-20261202-011051` is the promoted model. Its calls failed the walk-forward backtest
(−21.6% over 14 months, 1 of 8 blocks profitable), so its decision is always `WAIT`; it is served
as a probability forecast for research only. Separately, the provider plan delivers data a day
late, so every prediction is also marked stale.

## Results on demo data

Run `20261201-135631` on the simulated dataset, dataset `a161883319c4`: 29,171 rows from
2023-11-07 to 2025-01-16 (train 20,407 · validation 4,364 · test 4,376).

| Model | Test balanced acc. | Test log loss | Test Brier | Walk-forward balanced acc. (mean ± sd) |
|---|---|---|---|---|
| Majority baseline | 0.333 | 1.0961 | 0.6650 | 0.333 ± 0.000 |
| Logistic Regression | 0.405 | 1.0754 | 0.6502 | 0.388 ± 0.027 |
| XGBoost | 0.421 | 1.0780 | 0.6515 | 0.382 ± 0.031 |

How to read this:

- Both models beat the baseline **on the simulated data**. The demo simulator has a built-in
  session volatility cycle, and the models picked it up: the most important XGBoost features are the
  session flags and hour of day. That mostly separates SIDEWAYS from a move; it does not predict
  direction (Logistic Regression's DOWN recall on test is 0.03). It is a property of the simulator,
  and says nothing about gold.
- XGBoost did **not** clearly outperform Logistic Regression: slightly higher test balanced accuracy,
  but worse test log loss and worse walk-forward. The locally promoted demo model is therefore the
  Logistic Regression one.
- Calibration (sigmoid for both) improved validation hold-out log loss but slightly worsened test
  log loss (1.0722 → 1.0754 for Logistic Regression). Test ECE is 0.033 (acceptable).
- A separate automated test trains on a structureless random walk and confirms the pipeline reports
  no skill there.

The full report, including charts, is written to `ml-service/artifacts/reports/<run>/report.md`.

## Model artifacts

```
artifacts/models/<version>/model.joblib     estimator + calibrator
artifacts/models/<version>/metadata.json    version, type, training time, data source, dataset version
                                            and range, feature schema, target definition, hyperparameters,
                                            train / validation / walk-forward / test metrics, calibration,
                                            verdict, threshold table, feature importance, seed, library versions
artifacts/active.json                       the version that serves predictions
```

Versions (`lr-<run>`, `xgb-<run>`) are never overwritten. Training only creates candidates;
`promote` is always a manual step. `artifacts/` is git-ignored: a fresh clone has no model and the
application says so.

## Workflow

Run from `ml-service/` with the virtualenv, or prefix with
`docker compose run --rm ml-service`.

```bash
python -m venv .venv && .venv/bin/pip install -r requirements-dev.txt   # once

python -m app.cli assess                   # what data is there, is it enough?
python -m app.cli train [--source DEMO]    # or: python -m app.training.train
python -m app.cli models                   # candidates and their verdicts
python -m app.cli evaluate <version>       # re-score a saved model; checks the dataset still reproduces
python -m app.cli promote <version>        # serve this version
python -m app.cli deactivate               # serve nothing
python -m app.cli predict                  # one prediction from the active model
```

Training refuses to run with fewer than 5000 labelled rows.

### Training on real data

1. Configure a provider key in `.env` (Massive is the practical choice for history: `MARKET_DATA_PROVIDER=massive`)
   and set `ADMIN_TOKEN`; restart the backend.
2. Backfill 15m, 1h and 4h history (see above). Aim for at least a year.
3. `python -m app.cli assess`, then `train` (with real candles stored, `auto` selects them over demo data;
   or pass `--source MASSIVE` / `--source TWELVE_DATA`).
4. Read the report. Promote only a model whose verdict and calibration justify it.

A model is only ever applied to the data source it was trained on: with the backend serving
Twelve Data and a demo-trained model active, predictions are reported as *model unavailable*.

## APIs

### ML service (internal)

| Endpoint | Returns |
|---|---|
| `GET /api/v1/ml/health` | service status, model status, active version, feature-schema status |
| `GET /api/v1/ml/model` | full metadata of the active model, or `modelStatus: UNAVAILABLE` |
| `POST /api/v1/ml/predict` `{symbol, timeframe, dataSource}` | prediction, or an explicit status without probabilities |

`predictionStatus`: `OK`, `DEMO`, `STALE_DATA`, `INSUFFICIENT_DATA`, `MODEL_UNAVAILABLE`.

### Backend (used by the frontend)

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/predictions/latest` | newest stored prediction and its state |
| `POST /api/v1/predictions/generate` | predict for the newest completed 15m candle (idempotent per candle and model) |
| `GET /api/v1/predictions/history?limit&predictionClass&outcomeStatus&from&to` | stored predictions and outcome summary |
| `GET /api/v1/predictions/model` | active model information |
| `GET /api/v1/predictions/status` | ML service reachability, model status, last attempt |

States the frontend distinguishes: `VALID`, `STALE`, `DEMO`, `NOT_GENERATED`, `MODEL_UNAVAILABLE`,
`INSUFFICIENT_DATA`, `SERVICE_UNAVAILABLE`.

The backend validates every ML response before storing it (known class and decision, probabilities
in [0, 1] summing to 1, complete metadata, data source matching, timestamp not ahead of stored
candles) and rejects anything else. With `ML_AUTO_GENERATE=true` it predicts once per newly
completed 15m candle.

### Prediction storage and outcomes

`prediction_record` (migration `V2`) stores the class, decision and reasons, the three
probabilities (`NUMERIC(9,8)`), horizon, prediction / market-data / target timestamps, reference
price, the ATR-based threshold in force, model version and type, feature schema, calibration status
and quality, verdict, and status. It is unique per model version and decision time.

Once the horizon has elapsed, the outcome is evaluated with the **original** target: the close of
the 12th completed candle after the reference candle, against the stored reference price and
threshold. If that candle starts more than 4 candles late the outcome is recorded as *not
evaluable* rather than guessed. The history shows whether the predicted class occurred — a
classification hit rate, not a trade result. On the frozen demo dataset no future candles ever
arrive, so demo outcomes stay pending.

## Tests

```bash
cd ml-service && .venv/bin/python -m pytest      # 53 tests, synthetic fixtures, no database needed
cd backend && ./mvnw test                        # includes ML client, predictions API, outcome evaluation
npm test                                         # includes prediction-state presentation
```

## Limitations

- The real-data model rests on one two-year sample from one provider; its edge is small and mostly non-directional.
- Classification accuracy is not profitability. The backtester (docs/BACKTESTING.md) measures the model's
  calls after costs; on demo data they lost money despite beating the classification baseline.
- Overlapping labels reduce the effective sample size; confidence intervals are not reported.
- The served model uses one configuration (12 candles, 0.3 × ATR). `python -m app.cli sensitivity` shows
  how walk-forward results vary with it (see docs/BACKTESTING.md); there is no hyperparameter search.
- Walk-forward probabilities are uncalibrated, so compare balanced accuracy there, not log loss.
- Feature importance is model-level; there are no per-prediction explanations.
- Inference recomputes features from the newest 1200 candles; values can differ from training-time
  features in the last decimals because long EMAs start from a different seed.
- Sessions ignore daylight saving; the market calendar ignores holidays.
- The ML service has no authentication and is meant to be reachable only by the backend.
