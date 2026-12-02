"""Walk-forward backtest: no fold may learn from its own or later blocks, and an unstructured
series must not be reported as a consistent edge."""
import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.api.main import create_app
from app.backtest import walk_forward
from app.backtest.walk_forward import CRITERIA, _fold_bounds, _verdict, latest_report, render, run_walk_forward_backtest, write
from app.dataset.builder import InsufficientDataError
from tests.conftest import FakeSource, make_candles


@pytest.fixture(scope="module")
def report(candles):
    from app.config import PipelineConfig

    config = PipelineConfig(min_training_rows=1000, xgb_params={"n_estimators": 20, "max_depth": 2, "learning_rate": 0.1})
    return run_walk_forward_backtest(config, FakeSource(candles), "TEST", folds=4)


def test_blocks_are_consecutive_and_cover_the_tail():
    bounds = _fold_bounds(1000, 4, 0.4)
    assert bounds == [(400, 550), (550, 700), (700, 850), (850, 1000)]
    with pytest.raises(InsufficientDataError):
        _fold_bounds(5, 8, 0.4)


def test_every_block_is_traded_by_a_model_trained_strictly_before_it(report):
    variant = report["variants"][0]
    folds = variant["folds"]
    assert [f["fold"] for f in folds] == [1, 2, 3, 4]
    for previous, current in zip(folds, folds[1:]):
        assert previous["end"] <= current["start"]                     # blocks do not overlap
        assert current["train_rows"] > previous["train_rows"]          # training window expands
    for fold in folds:
        assert fold["train_end"] < fold["start"]                       # nothing from the block (or later) is in training
        assert fold["calibration_rows"] > 0 and 0 <= fold["classification_balanced_accuracy"] <= 1


def test_training_rows_have_labels_resolved_before_the_block(candles, monkeypatch):
    """Capture what each fold fits on and check every label's target time precedes the block."""
    from app.config import PipelineConfig
    from app.dataset.builder import build_dataset

    config = PipelineConfig(min_training_rows=1000, xgb_params={"n_estimators": 5, "max_depth": 2})
    source = FakeSource(candles)
    labelled = build_dataset(source.frames, config, "TEST").frame
    target_by_first_feature = dict(zip(labelled["ret_1"].round(12), labelled["target_time"]))
    fitted = []
    original = walk_forward.build_model

    def recording(model_type, cfg):
        model = original(model_type, cfg)
        inner_fit = model.fit

        def fit(X, y):
            fitted.append(max(target_by_first_feature[round(float(v), 12)] for v in X[:, 0]))
            return inner_fit(X, y)

        model.fit = fit
        return model

    monkeypatch.setattr(walk_forward, "build_model", recording)
    result = run_walk_forward_backtest(config, source, "TEST", folds=3)

    for latest_target, fold in zip(fitted, result["variants"][0]["folds"]):
        assert latest_target <= pd.Timestamp(fold["start"])


def test_trades_only_happen_inside_the_blocks_and_equity_is_continuous(report):
    variant = report["variants"][0]
    assert variant["equity_curve"][0] == {"time": report["range"]["start"], "equity": 10_000.0}
    assert variant["equity_curve"][0]["time"] >= variant["folds"][0]["start"]
    total = sum(f["trades"] for f in variant["folds"])
    assert total == variant["metrics"]["trade_count"]
    compounded = 10_000.0
    for fold in variant["folds"]:
        compounded *= 1 + fold["return_percent"] / 100
    assert compounded == pytest.approx(variant["metrics"]["ending_balance"], rel=1e-6)


def test_reports_primary_and_secondary_thresholds_without_choosing_between_them(report):
    assert [v["threshold"] for v in report["variants"]] == [0.45, 0.40]
    assert [v["is_primary"] for v in report["variants"]] == [True, False]
    assert report["criteria"] == CRITERIA and report["execution"]["max_holding_candles"] == 12
    # A lower threshold can only add calls.
    assert report["variants"][1]["metrics"]["trade_count"] >= report["variants"][0]["metrics"]["trade_count"]


def test_a_random_walk_is_not_called_a_consistent_edge(report):
    assert report["variants"][0]["verdict"] in ("NO_CONSISTENT_EDGE", "INSUFFICIENT_TRADES")
    assert len(report["variants"][0]["checks"]) == 4


def test_verdict_applies_every_pre_specified_criterion():
    def fold(pnl, market, trades=20):
        return {"trades": trades, "net_pnl": pnl, "market_return_percent": market}

    good = [fold(100, 2), fold(80, -3), fold(60, 1), fold(-20, -1)]
    assert _verdict(good, {"profit_factor": 1.4})[0] == "CONSISTENT_EDGE"
    # Profit only while the market fell: fails the both-directions criterion.
    one_sided = [fold(-10, 2), fold(300, -3), fold(-5, 1), fold(200, -4), fold(50, -1)]
    verdict, checks = _verdict(one_sided, {"profit_factor": 1.6})
    assert verdict == "NO_CONSISTENT_EDGE" and checks[3]["passed"] is False and checks[2]["passed"] is True
    assert _verdict(good, {"profit_factor": 1.05})[0] == "NO_CONSISTENT_EDGE"
    # Too few trades is the verdict only when nothing else failed...
    sparse = [fold(10, 1, trades=1), fold(10, -1, trades=1), fold(10, 2, trades=1), fold(10, -2, trades=1)]
    assert _verdict(sparse, {"profit_factor": 3.0})[0] == "INSUFFICIENT_TRADES"
    # ...a sparse result that also lost money is reported as no edge, not as "cannot tell".
    assert _verdict([fold(-10, 1, trades=1), fold(-10, -1, trades=1)], {"profit_factor": 0.5})[0] == "NO_CONSISTENT_EDGE"
    assert _verdict(good, {"profit_factor": None})[0] == "NO_CONSISTENT_EDGE"


def test_insufficient_history_is_refused():
    from app.config import PipelineConfig

    with pytest.raises(InsufficientDataError):
        run_walk_forward_backtest(PipelineConfig(min_training_rows=5000), FakeSource(make_candles(3000)), "TEST")


def test_report_is_stored_rendered_and_served(report, tmp_path, candles):
    from app.config import Settings

    assert latest_report(tmp_path) is None
    directory = write(report, tmp_path / "reports" / "walkforward-20260101-000000")
    assert (directory / "walkforward.md").read_text().startswith("# Walk-forward model backtest — XGBoost")
    assert "Criterion (fixed in advance)" in render(report)
    assert latest_report(tmp_path)["dataset_version"] == report["dataset_version"]
    assert latest_report(tmp_path, "DEMO") is None

    client = TestClient(create_app(Settings(artifact_dir=tmp_path), FakeSource(candles)))
    body = client.get("/api/v1/ml/backtest/walk-forward", params={"dataSource": "TEST"}).json()
    assert body["status"] == "AVAILABLE" and body["variants"][0]["isPrimary"] is True
    assert set(body["variants"][0]["folds"][0]) >= {"fold", "start", "end", "trades", "returnPercent", "marketReturnPercent"}
    missing = client.get("/api/v1/ml/backtest/walk-forward", params={"dataSource": "DEMO"}).json()
    assert missing["status"] == "NOT_RUN" and "DEMO" in missing["message"]
    assert client.get("/api/v1/ml/backtest/walk-forward", params={"dataSource": "x;y"}).status_code == 422
    assert np.isfinite(report["variants"][0]["metrics"]["max_drawdown_percent"])
