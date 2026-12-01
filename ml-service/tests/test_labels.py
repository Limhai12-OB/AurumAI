import numpy as np
import pandas as pd

from app.config import DOWN, SIDEWAYS, UP, PipelineConfig
from app.features import indicators as ind
from app.labels.targets import HORIZON_GAP, NO_FUTURE, classify, compute_labels
from tests.conftest import make_candles


def test_class_boundaries_are_strict():
    threshold = np.array([0.01, 0.01, 0.01, 0.01, 0.01])
    future = np.array([0.0101, 0.01, 0.0, -0.01, -0.0101])
    assert classify(future, threshold).tolist() == [UP, SIDEWAYS, SIDEWAYS, SIDEWAYS, DOWN]


def test_label_uses_the_documented_reference_future_and_threshold():
    config = PipelineConfig(horizon_candles=12, threshold_atr_multiple=0.3)
    candles = make_candles(300, skip_weekends=False)
    labels = compute_labels(candles, config)
    i = 100
    close = candles["close"].to_numpy()
    atr = ind.atr(candles["high"].to_numpy(), candles["low"].to_numpy(), close, 14)

    assert labels.loc[i, "reference_price"] == close[i]
    assert np.isclose(labels.loc[i, "future_return"], close[i + 12] / close[i] - 1)
    assert np.isclose(labels.loc[i, "threshold_return"], 0.3 * atr[i] / close[i] * np.sqrt(12))
    # Target time is the close of the candle 12 steps ahead: open + 12·15m + 15m.
    assert labels.loc[i, "target_time"] == candles.loc[i, "time"] + pd.Timedelta(minutes=13 * 15)
    expected = UP if labels.loc[i, "future_return"] > labels.loc[i, "threshold_return"] else (
        DOWN if labels.loc[i, "future_return"] < -labels.loc[i, "threshold_return"] else SIDEWAYS)
    assert labels.loc[i, "label"] == expected


def test_last_rows_have_no_label_because_their_future_is_unknown():
    labels = compute_labels(make_candles(100, skip_weekends=False), PipelineConfig(horizon_candles=12))
    assert (labels["exclusion"].iloc[-12:] == NO_FUTURE).all()
    assert labels["label"].iloc[-12:].isna().all()
    assert labels["exclusion"].iloc[20:-12].isna().all()


def test_rows_whose_horizon_spans_a_weekend_are_excluded():
    candles = make_candles(800)  # starts Monday; the first weekend gap follows row 479
    labels = compute_labels(candles, PipelineConfig(horizon_candles=12, horizon_gap_tolerance_candles=4))
    friday_tail = labels.iloc[468:480]
    assert (friday_tail["exclusion"] == HORIZON_GAP).all()
    assert labels.loc[467, "exclusion"] is None or pd.isna(labels.loc[467, "exclusion"])


def test_short_gaps_within_tolerance_keep_their_label():
    candles = make_candles(200, skip_weekends=False).drop(index=range(110, 114)).reset_index(drop=True)  # 1h break
    labels = compute_labels(candles, PipelineConfig(horizon_candles=12, horizon_gap_tolerance_candles=4))
    assert labels.loc[105, "exclusion"] is None or pd.isna(labels.loc[105, "exclusion"])
    strict = compute_labels(candles, PipelineConfig(horizon_candles=12, horizon_gap_tolerance_candles=0))
    assert strict.loc[105, "exclusion"] == HORIZON_GAP


def test_horizon_is_configurable():
    candles = make_candles(200, skip_weekends=False)
    close = candles["close"].to_numpy()
    labels = compute_labels(candles, PipelineConfig(horizon_candles=4))
    assert np.isclose(labels.loc[50, "future_return"], close[54] / close[50] - 1)
