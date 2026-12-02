# Backtesting (Phase 4)

A candle-by-candle simulator that runs trading rules — or the prediction model's calls — on the
candles stored in PostgreSQL, with trading costs. It replaces the Phase 1 mock, which generated
results from a random process.

It is research tooling. It does not place orders, and a backtest result is not a forecast.

> **Current state of the data.** Since Phase 5 real XAUUSD candles from Massive (Polygon.io) are
> stored, and backtests run on them. Earlier runs on the simulated demo dataset are described
> separately and say nothing about real XAUUSD.

## Where it lives

```
React Backtesting page ──► Spring /api/v1/backtests ──► ml-service /api/v1/ml/backtest
                               │ validates, stores run        │ loads candles, simulates
                               ▼                              ▼
                        backtest_run table            app/backtest/{strategies,engine,runner}.py
```

The engine sits in the Python service because the model strategy needs the same feature code and
model artifacts as inference. The backend validates the request, allows one simulation at a time,
passes the active data source, and stores every run with its request and full result.

## Execution rules

All of these are fixed assumptions, stated with every result:

| Rule | Detail |
|---|---|
| Timing | A signal from the close of candle *i* is executed at the **open of candle *i+1***. |
| Positions | One at a time. An opposite signal closes the position at that open and reverses. |
| Stop / target | Stop = `stopAtrMultiple` × ATR(14) of the signal candle; target = `rewardRisk` × the stop distance; both from the entry fill. |
| Same-candle ambiguity | If a candle touches both stop and target, the **stop is assumed first**. |
| Gaps | A candle that opens beyond the stop exits at that worse open. A target is filled at the target price, never better. |
| Costs | Candle prices are treated as mid. Every fill pays half the spread plus slippage; commission per lot per side is optional. Defaults: spread $0.30, slippage $0.05. |
| Sizing | Risk % of current equity ÷ (stop distance × 100 oz). Fractional lots. |
| Time stop | Optional `maxHoldingCandles`; exits at that candle's close. |
| End of data | An open position is closed at the last close and flagged. |
| Drawdown | Measured on equity marked to market at every candle close, not only at trade exits. |

Not modelled: margin and leverage limits, financing/swap, variable spreads, partial fills,
liquidity. Results are therefore an optimistic bound.

## Strategies

| Id | Signal | Parameters |
|---|---|---|
| `ema_cross` | Long when the fast EMA crosses above the slow EMA, short on the reverse | fast 20, slow 50 |
| `rsi_reversion` | Long when RSI crosses back above oversold, short when it crosses back below overbought | period 14, 30 / 70 |
| `bb_breakout` | Long when the close crosses above the upper Bollinger band, short below the lower | period 20, deviation 2 |
| `model` | The prediction model's UP / DOWN calls at or above a probability threshold, 15m only | threshold 0.45 |

Rule strategies run on any stored timeframe. Tests confirm that altering later candles does not
change earlier signals.

### Model backtests are out-of-sample only

The `model` strategy uses a saved model version (the active one by default) and trades only on
dates **after the start of that model's test split** — dates it never saw in training, validation
or calibration. A requested range that begins earlier is moved forward, with a warning; a range
entirely inside the training period is refused. Positions close at the stop, the target or the
model's forecast horizon (12 candles). The model must have been trained on the data source the
backtest uses.

This backtest uses the raw UP/DOWN calls and deliberately ignores the live decision gates
(verdict, calibration quality, demo flag), because its purpose is to measure what acting on those
calls would have done.

## API

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/backtests/strategies` | Strategies and their parameters (from the engine) |
| `POST /api/v1/backtests` | Run and store a backtest |
| `GET /api/v1/backtests?limit=20` | Recent runs for the active data source |
| `GET /api/v1/backtests/{id}` | A stored run, exactly as reported |

Request fields: `strategyId`, `timeframe`, `from`, `to` (required); `startingBalance`,
`riskPercent`, `stopAtrMultiple`, `rewardRisk`, `spread`, `slippage`, `commissionPerLot`,
`direction` (`both` / `long` / `short`), `maxHoldingCandles`, `parameters`, `modelVersion`
(optional, engine defaults apply).

Responses: `400` invalid request, `409` another backtest is running, `422` the engine refused it
(unknown parameter, fewer than 200 candles in range, in-sample model range), `503` engine
unavailable. Nothing is stored unless the engine returned a result.

The result contains the strategy and execution settings actually used, the data it ran on
(source, actual range, candle count), metrics, an equity curve (up to 400 points), up to 1000
trades, warnings and the assumptions above. Ratios that are undefined (for example profit factor
with no losing trades) are `null`, not zero.

## Results on real data

Massive (Polygon.io) XAUUSD, 18 Aug – 1 Dec 2026 — the period after the promoted model's test
split begins, so out-of-sample for the model. Gold fell about 17.5% over it. Defaults: 1% risk,
stop 1.5 × ATR, target 2R, spread $0.30, slippage $0.05.

| Run | Trades | Return | Win rate | Profit factor | Max drawdown |
|---|---|---|---|---|---|
| Model `xgb-20261202-011051`, threshold 0.45 (default) | 26 | −6.0% | 38% | 0.62 | 9.6% |
| Same model, threshold 0.40 | 202 | +27.2% | 44% | 1.23 | 13.7% |
| EMA crossover, 1h | 37 | +1.3% | 35% | 1.06 | 10.4% |
| RSI mean reversion, 15m | 159 | −4.1% | 33% | 0.96 | 17.9% |
| Bollinger breakout, 4h | 20 | +3.8% | 40% | 1.31 | 6.1% |

**The +27% run is not evidence that the model is profitable.** Reasons, all visible in the stored run:

- 193 of its 202 trades were shorts, in a period when gold fell 17.5%. A model that leaned short
  would have done well here whatever its skill.
- Almost all of the profit came from one month (October: +$2,685 of +$2,721).
- The result flips sign with the threshold: at the default 0.45 the same model lost 6%. The 0.40
  figure was looked at after the 0.45 one, on the same period, so choosing it would be selecting on
  the test set.
- One 3.5-month window, optimistic execution assumptions, and trades whose horizons overlap.

What would count as evidence is the same rule, fixed in advance, holding up across several
non-overlapping periods including rising markets. Phase 6 ran exactly that test — see the next section.

## Walk-forward model backtest (Phase 6)

A single out-of-sample window can flatter or damn a model by luck. The walk-forward backtest
(`python -m app.cli walkforward`, `ml-service/app/backtest/walk_forward.py`) removes that:

1. The labelled history is cut into consecutive blocks (8 by default) after an initial 40%.
2. Before each block the model is **retrained** on everything whose outcome was already known
   when the block began, and calibrated on the most recent 15% of that data.
3. Its UP/DOWN calls are traded through the block with the standard engine and costs. Equity
   carries over, giving one continuous out-of-sample track record.

Everything is fixed before the run: model settings, execution settings, the threshold that is
judged (the configured decision threshold, 0.45), a second threshold shown for reference only
(0.40), and the criteria for calling the result a consistent edge:

| Criterion | Requirement |
|---|---|
| Enough activity | at least 5 trades in 75% of blocks |
| Consistency | profitable in at least 65% of blocks |
| Size | overall profit factor ≥ 1.15 |
| Not a one-way bet | net profit both in blocks where gold rose and in blocks where it fell |

Verdicts: `CONSISTENT_EDGE` (all pass), `INSUFFICIENT_TRADES` (only the activity criterion
fails), otherwise `NO_CONSISTENT_EDGE`.

### Result on real data

XGBoost on Massive XAUUSD, 30 Sep 2025 – 1 Dec 2026, 8 blocks of about 7.5 weeks:

| | Threshold 0.45 (judged) | Threshold 0.40 (reference) |
|---|---|---|
| Total return | **−21.6%** | −19.1% |
| Buy & hold | −5.7% | −5.7% |
| Trades | 180 | 755 |
| Profit factor | 0.79 | 0.95 |
| Max drawdown | 26.8% | 44.9% |
| Profitable blocks | 1 of 8 | 3 of 8 |

**Verdict: `NO_CONSISTENT_EDGE`** — all four criteria failed.

- The model keeps its classification edge in every block (balanced accuracy 0.35–0.39), yet
  trading its calls loses money. Knowing when gold is quiet does not tell you which way it moves.
- Its direction follows the recent trend. It was almost entirely long through the autumn-2025
  rally and stayed long into the March–May 2026 fall (100 long trades, −15.2% in that block).
- The +27% from the single-window backtest above came from the one block where a short bias
  happened to meet a falling market. Under walk-forward that same period is blocks 7 and 8:
  +1.9% and −5.3%.

### Consequence for live predictions

The decision gate now also requires a passing walk-forward backtest. A model whose latest
walk-forward verdict on its data source is not `CONSISTENT_EDGE` (or that has none) always
returns `WAIT`, whatever its classification verdict. The current model therefore never issues a
directional call, independent of data freshness.

The report is served read-only at `GET /api/v1/backtests/walk-forward` and shown at the top of
the Backtesting page.

## What the demo runs showed

On the simulated data (not evidence about gold):

- Rule strategies behave as expected on a mostly random series: results swing either side of zero
  and costs take a visible share. For example EMA crossover on 1h over Jul 2024 – Jan 2025 returned
  +1.8% from 48 trades, with $195 of costs against $376 gross.
- **The demo model's calls lost money out-of-sample**: −17.8% over 121 trades (Nov 2024 – Jan 2025),
  31% win rate, profit factor 0.77. Its classification edge came from telling quiet periods from
  active ones, which does not translate into direction — so trading its UP/DOWN calls just paid
  costs. Beating a classification baseline is not the same as being profitable.

## Target sensitivity analysis

`python -m app.cli sensitivity` reruns walk-forward for a grid of horizons (4, 8, 12, 24 candles)
and ATR multiples (0.2, 0.3, 0.5), for all three models, and writes
`artifacts/reports/sensitivity-<time>/sensitivity.md`. It uses only the development rows, so it
cannot be used to tune against the test set; it shows whether a result hinges on one particular
target definition.

On the demo data, balanced accuracy stayed between 0.375 and 0.406 across all twelve settings
(chance 0.333), with Logistic Regression and XGBoost within noise of each other — the same
modest, simulator-driven signal regardless of horizon or threshold.

## Tests

- Engine (`ml-service/tests/test_backtest.py`): next-open execution, stop-first rule, gap exits,
  short/long symmetry, exact cost and sizing arithmetic, reversal and direction filter, time stop,
  statistics on known trades, out-of-sample enforcement for the model strategy, the HTTP API, and
  the sensitivity grid.
- Backend (`BacktestApiTest`, `HttpMlClientTest`): request validation, what is sent to the engine,
  storage and reopening of runs, and that refusals and outages store nothing.
- Frontend (`backtest-api.test.ts`): request building and form validation.
