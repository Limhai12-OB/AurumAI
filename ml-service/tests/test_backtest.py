"""Backtest engine: execution rules, costs, sizing and statistics on hand-built candles."""
import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.api.main import create_app
from app.artifacts.store import ModelStore
from app.backtest.engine import ExecutionConfig, downsample_curve, simulate, summarise
from app.backtest.runner import BacktestError, BacktestRequest, run_backtest
from app.backtest.strategies import STRATEGIES, rule_signals
from app.training.pipeline import run_training
from tests.conftest import FakeSource, make_candles

FREE = dict(spread=0.0, slippage=0.0, commission_per_lot=0.0)


def flat_candles(n: int, price: float = 2000.0, width: float = 1.0) -> pd.DataFrame:
    """n candles oscillating in a fixed 2·width range, so ATR(14) settles at 2·width."""
    return pd.DataFrame({
        "time": pd.date_range("2024-01-01", periods=n, freq="15min", tz="UTC"),
        "open": price, "high": price + width, "low": price - width, "close": price,
        "volume": np.nan, "complete": True, "validation_status": "VALID",
    })


def signal_at(n: int, index: int, value: int) -> np.ndarray:
    signals = np.zeros(n, dtype=int)
    signals[index] = value
    return signals


def test_signal_is_executed_at_the_next_open_not_the_signal_candle():
    candles = flat_candles(40)
    candles.loc[20, "close"] = 2000.9          # the signal candle's own close must not be the fill
    candles.loc[21, "open"] = 2003.0
    candles.loc[21, ["high", "low", "close"]] = [2003.5, 2002.5, 2003.0]
    result = simulate(candles, signal_at(40, 20, 1), ExecutionConfig(**FREE, max_holding_candles=1))
    trade = result["trades"][0]
    assert trade["entry_time"] == candles.loc[21, "time"].isoformat()
    assert trade["entry_price"] == 2003.0


def test_long_hits_target_and_sizing_risks_the_configured_fraction():
    candles = flat_candles(60)
    # ATR is 2.0 → stop distance 3.0 (1.5×), target distance 6.0 (2R). Entry at the open of candle 31.
    candles.loc[35, ["high", "close"]] = [2006.5, 2006.0]
    config = ExecutionConfig(starting_balance=10_000, risk_percent=1.0, **FREE)
    result = simulate(candles, signal_at(60, 30, 1), config)

    trade = result["trades"][0]
    assert (trade["entry_price"], trade["stop_price"], trade["target_price"]) == (2000.0, 1997.0, 2006.0)
    assert trade["exit_reason"] == "target" and trade["exit_price"] == 2006.0
    assert trade["lots"] == pytest.approx(100 / (3.0 * 100), abs=1e-4)   # $100 risk ÷ ($3 × 100 oz), reported to 4 dp
    assert trade["pnl"] == pytest.approx(200.0) and trade["r_multiple"] == pytest.approx(2.0)
    assert result["ending_balance"] == pytest.approx(10_200.0)


def test_stop_is_assumed_first_when_a_candle_touches_both_levels():
    candles = flat_candles(60)
    candles.loc[35, ["high", "low"]] = [2010.0, 1990.0]                # spans stop (1997) and target (2006)
    result = simulate(candles, signal_at(60, 30, 1), ExecutionConfig(**FREE))
    trade = result["trades"][0]
    assert trade["exit_reason"] == "stop" and trade["r_multiple"] == pytest.approx(-1.0)


def test_gap_through_the_stop_exits_at_the_worse_open():
    candles = flat_candles(60)
    candles.loc[35, ["open", "high", "low", "close"]] = [1990.0, 1991.0, 1989.0, 1990.0]
    result = simulate(candles, signal_at(60, 30, 1), ExecutionConfig(**FREE))
    trade = result["trades"][0]
    assert trade["exit_reason"] == "stop (gap)" and trade["exit_price"] == 1990.0
    assert trade["r_multiple"] == pytest.approx(-10.0 / 3.0, abs=1e-3)   # worse than −1R


def test_short_trades_mirror_long_trades():
    candles = flat_candles(60)
    candles.loc[35, ["low", "close"]] = [1993.5, 1994.0]
    result = simulate(candles, signal_at(60, 30, -1), ExecutionConfig(**FREE))
    trade = result["trades"][0]
    assert trade["direction"] == "SHORT" and trade["stop_price"] == 2003.0 and trade["target_price"] == 1994.0
    assert trade["exit_reason"] == "target" and trade["r_multiple"] == pytest.approx(2.0)


def test_costs_are_charged_on_both_fills():
    candles = flat_candles(60)
    config = ExecutionConfig(spread=0.40, slippage=0.10, commission_per_lot=5.0, max_holding_candles=3)
    result = simulate(candles, signal_at(60, 30, 1), config)
    trade = result["trades"][0]
    # Buy at 2000 + 0.20 + 0.10, sell at 2000 − 0.20 − 0.10 → −0.60 per oz, plus commission both sides.
    assert trade["entry_price"] == 2000.30 and trade["exit_price"] == 1999.70 and trade["exit_reason"] == "time"
    lots = trade["lots"]
    assert trade["pnl"] == pytest.approx(-0.60 * 100 * lots - 10.0 * lots, abs=0.01)
    assert result["total_costs"] == pytest.approx(0.60 * 100 * lots + 10.0 * lots, abs=0.01)
    free = simulate(candles, signal_at(60, 30, 1), ExecutionConfig(**FREE, max_holding_candles=3))
    assert free["trades"][0]["pnl"] == 0.0


def test_opposite_signal_reverses_and_direction_filter_only_closes():
    candles = flat_candles(80)
    signals = np.zeros(80, dtype=int)
    signals[30], signals[40] = 1, -1

    both = simulate(candles, signals, ExecutionConfig(**FREE))
    assert [t["direction"] for t in both["trades"]] == ["LONG", "SHORT"]
    assert both["trades"][0]["exit_reason"] == "opposite signal"
    assert both["trades"][1]["exit_reason"] == "end of data" and both["open_position_closed_at_end"]

    long_only = simulate(candles, signals, ExecutionConfig(**FREE, direction="long"))
    assert [t["direction"] for t in long_only["trades"]] == ["LONG"]
    assert long_only["trades"][0]["exit_reason"] == "opposite signal"

    short_only = simulate(candles, signals, ExecutionConfig(**FREE, direction="short"))
    assert [t["direction"] for t in short_only["trades"]] == ["SHORT"]


def test_only_one_position_and_no_trades_before_atr_or_before_the_start_index():
    candles = flat_candles(80)
    signals = np.zeros(80, dtype=int)
    signals[[5, 30, 32, 34]] = 1            # index 5: ATR undefined; 32 and 34: already long
    result = simulate(candles, signals, ExecutionConfig(**FREE))
    assert len(result["trades"]) == 1 and result["skipped_signals_no_atr"] == 1

    later = simulate(candles, signals, ExecutionConfig(**FREE), first_index=50)
    assert later["trades"] == [] and len(later["curve"]) == 30


def test_summary_statistics_on_known_trades():
    candles = flat_candles(120)
    signals = np.zeros(120, dtype=int)
    signals[30], signals[60] = 1, 1
    candles.loc[35, ["high", "close"]] = [2006.5, 2000.0]      # first trade: +2R
    candles.loc[65, ["low"]] = 1996.0                           # second trade: −1R
    config = ExecutionConfig(starting_balance=10_000, risk_percent=1.0, **FREE)
    result = simulate(candles, signals, config)
    summary = summarise(result, config, candles, 0)

    assert summary["trade_count"] == 2 and summary["win_rate"] == 50.0
    assert summary["ending_balance"] == pytest.approx(10_000 + 200 - 102, abs=0.01)   # second risk is 1% of 10,200
    assert summary["profit_factor"] == pytest.approx(200 / 102, abs=1e-3)
    assert summary["average_r"] == pytest.approx(0.5)
    assert summary["max_drawdown_percent"] == pytest.approx(102 / 10_200 * 100, abs=0.02)
    assert summary["exit_reasons"] == {"target": 1, "stop": 1}
    assert summary["buy_and_hold_return_percent"] == 0.0
    assert summary["sharpe_ratio"] is None          # too few days to estimate

    empty = summarise(simulate(candles, np.zeros(120, dtype=int), config), config, candles, 0)
    assert empty["trade_count"] == 0 and empty["win_rate"] is None and empty["profit_factor"] is None
    assert empty["total_return_percent"] == 0.0


def test_equity_curve_is_downsampled_but_keeps_the_end():
    curve = pd.Series(np.linspace(10_000, 11_000, 5000), index=pd.date_range("2024-01-01", periods=5000, freq="15min", tz="UTC"))
    points = downsample_curve(curve, 10_000, curve.index[0])
    assert len(points) <= 403 and points[0]["equity"] == 10_000 and points[-1]["equity"] == 11_000


def test_rule_signals_only_depend_on_past_candles():
    candles = make_candles(1500)
    changed = candles.copy()
    changed.loc[1000:, ["open", "high", "low", "close"]] *= 1.3
    for strategy in ("ema_cross", "rsi_reversion", "bb_breakout"):
        params = STRATEGIES[strategy].resolve({})
        a, b = rule_signals(strategy, candles, params), rule_signals(strategy, changed, params)
        assert np.array_equal(a[:1000], b[:1000]) and np.abs(a).sum() > 0
    with pytest.raises(ValueError, match="smaller"):
        rule_signals("ema_cross", candles, {"fast": 50, "slow": 20})


@pytest.fixture(scope="module")
def environment(tmp_path_factory, candles):
    from app.config import PipelineConfig, Settings

    settings = Settings(artifact_dir=tmp_path_factory.mktemp("bt-artifacts"))
    config = PipelineConfig(min_training_rows=1000, walk_forward_folds=2, xgb_params={"n_estimators": 15, "max_depth": 2})
    source = FakeSource(candles)
    report = run_training(settings, config, source)
    return settings, source, ModelStore(settings.artifact_dir), report


def request(**overrides) -> BacktestRequest:
    body = {"strategyId": "ema_cross", "timeframe": "15m", "from": "2024-01-20T00:00:00Z", "to": "2024-03-20T00:00:00Z",
            "dataSource": "TEST"}
    return BacktestRequest(**{**body, **overrides})


def test_runner_reports_data_metrics_and_assumptions(environment):
    _, source, store, _ = environment
    result = run_backtest(request(), source, store)

    assert result["data"]["data_source"] == "TEST" and result["data"]["is_demo_data"] is False
    assert result["data"]["actual_from"] >= "2024-01-20" and result["data"]["candles"] > 3000
    assert result["metrics"]["trade_count"] == len(result["trades"]) > 0
    assert result["equity_curve"][0]["equity"] == 10_000 and len(result["equity_curve"]) <= 403
    assert all(t["entry_time"] >= result["data"]["actual_from"] for t in result["trades"])
    assert result["strategy"]["parameters"] == {"fast": 20.0, "slow": 50.0} and len(result["assumptions"]) == 4
    # Costs can only hurt: the same run without them ends at least as high.
    free = run_backtest(request(spread=0, slippage=0), source, store)
    assert free["metrics"]["ending_balance"] > result["metrics"]["ending_balance"]
    assert result["metrics"]["total_costs"] > 0 and free["metrics"]["total_costs"] == 0


def test_runner_rejects_bad_requests_and_insufficient_data(environment):
    _, source, store, _ = environment
    with pytest.raises(BacktestError, match="Unknown strategy"):
        run_backtest(request(strategyId="martingale"), source, store)
    with pytest.raises(BacktestError, match="earlier"):
        run_backtest(request(**{"from": "2024-03-01T00:00:00Z", "to": "2024-02-01T00:00:00Z"}), source, store)
    with pytest.raises(BacktestError, match="between"):
        run_backtest(request(parameters={"fast": 9999}), source, store)
    with pytest.raises(BacktestError, match="Unknown parameter"):
        run_backtest(request(parameters={"leverage": 100}), source, store)
    with pytest.raises(BacktestError, match="at least 200"):
        run_backtest(request(**{"from": "2030-01-01T00:00:00Z", "to": "2030-02-01T00:00:00Z"}), source, store)
    with pytest.raises(BacktestError, match="supports the timeframe"):
        run_backtest(request(strategyId="model", timeframe="1h"), source, store)


def test_model_backtest_runs_only_on_out_of_sample_dates(environment):
    _, source, store, report = environment
    with pytest.raises(BacktestError, match="No model is active"):
        run_backtest(request(strategyId="model"), source, store)

    version = report["model_versions"]["logreg"]
    test_start = store.metadata(version)["split"]["test"]["start"]
    wide = request(strategyId="model", modelVersion=version, parameters={"probability_threshold": 0.34},
                   **{"from": "2024-01-01T00:00:00Z", "to": "2024-04-01T00:00:00Z"})
    result = run_backtest(wide, source, store)

    assert result["data"]["actual_from"] >= test_start
    assert all(t["entry_time"] >= test_start for t in result["trades"])
    assert any("Start moved" in w for w in result["warnings"])
    assert result["model"]["model_version"] == version and result["model"]["out_of_sample_from"] == test_start
    assert result["execution"]["max_holding_candles"] == 12      # defaults to the model's horizon

    in_sample = request(strategyId="model", modelVersion=version, **{"from": "2024-01-05T00:00:00Z", "to": "2024-02-01T00:00:00Z"})
    with pytest.raises(BacktestError, match="in-sample"):
        run_backtest(in_sample, source, store)
    with pytest.raises(BacktestError, match="trained on TEST"):
        run_backtest(request(strategyId="model", modelVersion=version, dataSource="DEMO"), source, store)


def test_backtest_api(environment):
    settings, source, _, _ = environment
    client = TestClient(create_app(settings, source))

    catalogue = client.get("/api/v1/ml/backtest/strategies").json()["strategies"]
    assert [s["id"] for s in catalogue] == ["ema_cross", "rsi_reversion", "bb_breakout", "model"]
    assert catalogue[0]["parameters"][0] == {"key": "fast", "label": "Fast EMA period", "defaultValue": 20, "min": 2, "max": 200, "step": 1}
    assert catalogue[3]["usesModel"] is True and catalogue[3]["timeframes"] == ["15m"]

    body = {"strategyId": "bb_breakout", "timeframe": "15m", "from": "2024-01-20T00:00:00Z", "to": "2024-03-20T00:00:00Z",
            "dataSource": "TEST", "riskPercent": 0.5}
    ok = client.post("/api/v1/ml/backtest", json=body)
    assert ok.status_code == 200
    payload = ok.json()
    assert set(payload) >= {"strategy", "execution", "data", "metrics", "equityCurve", "trades", "warnings", "assumptions"}
    assert payload["execution"]["riskPercent"] == 0.5 and "tradeCount" in payload["metrics"]
    assert payload["strategy"]["parameters"] == {"period": 20.0, "deviation": 2.0}     # parameter keys are data, not camel-cased

    assert client.post("/api/v1/ml/backtest", json={**body, "riskPercent": 50}).status_code == 422
    rejected = client.post("/api/v1/ml/backtest", json={**body, "strategyId": "nope"})
    assert rejected.status_code == 422 and "Unknown strategy" in rejected.json()["message"]


def test_sensitivity_grid_uses_development_rows_only(environment, config):
    from app.evaluation.sensitivity import render, run_sensitivity

    _, source, _, _ = environment
    report = run_sensitivity(config, source, "TEST", horizons=(4, 12), multiples=(0.3,))
    assert [(r["horizon_candles"], r["threshold_atr_multiple"]) for r in report["grid"]] == [(4, 0.3), (12, 0.3)]
    for row in report["grid"]:
        assert set(row["walk_forward"]) == {"majority", "logreg", "xgboost"}
        assert sum(row["class_share"].values()) == pytest.approx(1.0)
        assert row["walk_forward"]["majority"]["balanced_accuracy"]["mean"] == pytest.approx(1 / 3)
    assert "untouched" in report["note"] and "| 12 (180 min) | 0.3 |" in render(report)
