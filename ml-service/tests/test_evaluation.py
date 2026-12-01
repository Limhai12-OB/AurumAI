import numpy as np
import pandas as pd
import pytest

from app.config import PipelineConfig
from app.evaluation.metrics import brier_score, evaluate, reliability, threshold_table
from app.evaluation.splits import chronological_split, walk_forward_folds
from app.evaluation.walk_forward import run_walk_forward
from app.models.calibration import ProbabilityCalibrator, normalise, select_calibrator


def test_chronological_split_preserves_order_and_purges_boundaries():
    split = chronological_split(1000, 0.70, 0.15, purge=12)
    assert (split.train.start, split.train.stop) == (0, 688)
    assert (split.validation.start, split.validation.stop) == (700, 838)
    assert (split.test.start, split.test.stop) == (850, 1000)
    # A training row's label reaches at most 12 rows ahead, so it ends before validation starts.
    assert split.train.stop - 1 + 12 < split.validation.start
    assert split.validation.stop - 1 + 12 < split.test.start


def test_split_fails_loudly_when_segments_are_empty():
    with pytest.raises(ValueError):
        chronological_split(30, 0.70, 0.15, purge=12)


def test_walk_forward_folds_only_train_on_the_past():
    folds = walk_forward_folds(1000, folds=4, min_train_fraction=0.4, purge=12)
    assert [f.number for f in folds] == [1, 2, 3, 4]
    assert folds[0].evaluate.start == 400 and folds[-1].evaluate.stop == 1000
    for previous, current in zip(folds, folds[1:]):
        assert current.evaluate.start == previous.evaluate.stop      # consecutive, non-overlapping blocks
        assert current.train.stop > previous.train.stop              # expanding window
    for fold in folds:
        assert fold.train.start == 0 and fold.train.stop == fold.evaluate.start - 12


def test_metrics_on_a_known_example():
    y = np.array([0, 1, 2, 2])
    proba = np.array([[0.8, 0.1, 0.1], [0.2, 0.6, 0.2], [0.1, 0.2, 0.7], [0.5, 0.3, 0.2]])
    metrics = evaluate(y, proba)
    assert metrics["accuracy"] == 0.75
    assert metrics["confusion_matrix"] == [[1, 0, 0], [0, 1, 0], [1, 0, 1]]
    assert metrics["per_class"]["UP"]["recall"] == 0.5 and metrics["per_class"]["DOWN"]["precision"] == 0.5
    assert np.isclose(metrics["balanced_accuracy"], (1 + 1 + 0.5) / 3)
    assert np.isclose(brier_score(y, proba), np.mean([0.06, 0.24, 0.14, 0.98]))
    assert metrics["actual_distribution"] == {"DOWN": 1, "SIDEWAYS": 1, "UP": 2}


def test_expected_calibration_error_detects_overconfidence():
    rng = np.random.default_rng(0)
    y = rng.integers(0, 3, 3000)
    honest = np.full((3000, 3), 1 / 3)
    overconfident = np.full((3000, 3), 0.05)
    overconfident[:, 0] = 0.9
    assert reliability(y, honest)[0] < 0.03
    assert reliability(y, overconfident)[0] > 0.5


def test_threshold_table_counts_only_directional_calls():
    y = np.array([2, 2, 0, 1])
    proba = np.array([[0.1, 0.2, 0.7], [0.3, 0.3, 0.4], [0.6, 0.3, 0.1], [0.1, 0.8, 0.1]])
    rows = threshold_table(y, proba, [0.5, 0.9])
    assert rows[0] == {"threshold": 0.5, "directional_calls": 2, "coverage": 0.5, "precision": 1.0}
    assert rows[1]["directional_calls"] == 0 and rows[1]["precision"] is None


def test_calibrated_probabilities_are_normalised():
    rng = np.random.default_rng(1)
    proba = normalise(rng.random((500, 3)))
    y = rng.integers(0, 3, 500)
    for method in ("none", "sigmoid", "isotonic"):
        out = ProbabilityCalibrator(method).fit(proba, y).transform(proba)
        assert np.allclose(out.sum(axis=1), 1.0) and (out >= 0).all()
    assert np.allclose(normalise(np.zeros((2, 3))), 1 / 3)


def test_calibration_repairs_overconfident_probabilities():
    rng = np.random.default_rng(2)
    n = 6000
    y = rng.integers(0, 3, n)
    # A weak but real signal, reported with far too much confidence.
    signal = np.eye(3)[y] * 0.35 + rng.random((n, 3))
    overconfident = normalise(np.exp(6 * signal))
    fit, check = slice(0, 3000), slice(3000, n)

    before = evaluate(y[check], overconfident[check])
    for method in ("sigmoid", "isotonic"):
        calibrated = ProbabilityCalibrator(method).fit(overconfident[fit], y[fit]).transform(overconfident[check])
        after = evaluate(y[check], calibrated)
        assert after["log_loss"] < before["log_loss"]
        assert after["expected_calibration_error"] < before["expected_calibration_error"]

    calibrator, selection = select_calibrator(overconfident[fit], y[fit], purge=12)
    assert selection["selected"] in ("sigmoid", "isotonic") and calibrator.method == selection["selected"]
    assert set(selection["holdout_log_loss"]) == {"none", "sigmoid", "isotonic"}


def test_walk_forward_reports_every_fold_and_model():
    rng = np.random.default_rng(3)
    n = 1500
    X = rng.normal(size=(n, 6))
    y = np.clip(np.round(X[:, 0] + rng.normal(scale=0.7, size=n) + 1), 0, 2).astype(int)  # learnable from feature 0
    times = pd.Series(pd.date_range("2024-01-01", periods=n, freq="15min", tz="UTC"))
    config = PipelineConfig(walk_forward_folds=3, xgb_params={"n_estimators": 20, "max_depth": 2})

    result = run_walk_forward(X, y, times, config)

    assert result["folds"] == 3 and len(result["fold_results"]) == 3
    for fold in result["fold_results"]:
        assert set(fold["models"]) == {"majority", "logreg", "xgboost"}
        assert fold["train_end"] < fold["evaluation_start"]
    summary = result["summary"]
    assert summary["logreg"]["balanced_accuracy"]["mean"] > summary["majority"]["balanced_accuracy"]["mean"] + 0.1
    assert summary["xgboost"]["balanced_accuracy"]["mean"] > 0.45
