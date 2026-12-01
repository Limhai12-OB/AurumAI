import numpy as np
import pandas as pd

from app.features.engineering import (
    FEATURE_NAMES, FEATURE_SPECS, align_higher_timeframe, build_features, higher_timeframe_features, time_features,
)
from tests.conftest import FakeSource, aggregate, make_candles


def test_schema_is_stable_and_documented(raw):
    features = build_features(raw["15m"], raw)
    assert list(features.columns) == FEATURE_NAMES
    assert len(set(FEATURE_NAMES)) == len(FEATURE_NAMES)
    assert all(spec.description and spec.group for spec in FEATURE_SPECS)
    assert not any("volume" in name for name in FEATURE_NAMES)


def test_warm_up_rows_are_nan_and_later_rows_are_finite(raw):
    features = build_features(raw["15m"], raw)
    assert features.iloc[0].isna().any()
    assert np.isnan(features["ema200_dist"].iloc[:199]).all()
    settled = features.iloc[1000:]
    assert np.isfinite(settled.to_numpy()).all()


def test_features_never_use_future_candles(candles):
    """Features for the first N rows must be identical whether or not later candles exist."""
    cut = 3000
    full = FakeSource(candles)
    truncated = FakeSource(candles.iloc[:cut].reset_index(drop=True))
    a = build_features(full.frames["15m"], {k: v[v["complete"]] for k, v in full.frames.items()}).iloc[:cut]
    b = build_features(truncated.frames["15m"], {k: v[v["complete"]] for k, v in truncated.frames.items()})
    # The final higher-timeframe bucket of the truncated series may be incomplete there but complete
    # in the full series; it closes after the cut, so it must not affect any row before it either way.
    pd.testing.assert_frame_equal(a.iloc[:cut - 16], b.iloc[:cut - 16])

    changed = candles.copy()
    changed.loc[cut:, ["open", "high", "low", "close"]] *= 1.5
    c = build_features(changed, {"1h": aggregate(changed, 60), "4h": aggregate(changed, 240)}).iloc[:cut - 16]
    pd.testing.assert_frame_equal(a.iloc[:cut - 16], c)


def test_higher_timeframe_candle_is_used_only_after_it_has_closed():
    candles = make_candles(600, skip_weekends=False)
    hourly = aggregate(candles, 60)
    htf = higher_timeframe_features(hourly, "1h")
    decision = candles["time"] + pd.Timedelta(minutes=15)
    aligned = align_higher_timeframe(decision, htf)

    # 15m candle 10:00–10:15 (decision 10:15): the 10:00 hourly candle is still forming, so the
    # newest closed one is 09:00–10:00.
    row = candles.index[candles["time"] == pd.Timestamp("2024-01-03T10:00:00Z")][0]
    nine = htf.index[hourly["time"] == pd.Timestamp("2024-01-03T09:00:00Z")][0]
    assert aligned.loc[row, "h1_rsi_14"] == htf.loc[nine, "h1_rsi_14"]

    # 15m candle 10:45–11:00 (decision 11:00): the 10:00 hourly candle closes exactly then.
    row = candles.index[candles["time"] == pd.Timestamp("2024-01-03T10:45:00Z")][0]
    ten = htf.index[hourly["time"] == pd.Timestamp("2024-01-03T10:00:00Z")][0]
    assert aligned.loc[row, "h1_rsi_14"] == htf.loc[ten, "h1_rsi_14"]


def test_time_features_use_utc_decision_time():
    decision = pd.Series(pd.to_datetime(["2024-01-01T03:15:00Z", "2024-01-01T13:00:00Z", "2024-01-05T20:45:00Z"], utc=True))
    out = time_features(decision)
    assert out["day_of_week"].tolist() == [0.0, 0.0, 4.0]
    assert out[["sess_asia", "sess_london", "sess_new_york", "sess_overlap"]].values.tolist() == [
        [1, 0, 0, 0], [0, 1, 1, 1], [0, 0, 1, 0]]
    assert np.isclose(out["hour_sin"].iloc[1], np.sin(2 * np.pi * 13 / 24))


def test_flat_candles_do_not_produce_infinities():
    candles = make_candles(400, skip_weekends=False)
    candles.loc[300:320, ["open", "high", "low", "close"]] = 2000.0
    features = build_features(candles, {"1h": aggregate(candles, 60), "4h": aggregate(candles, 240)})
    assert not np.isinf(features.to_numpy()).any()
    assert features.loc[310, "body_range_ratio"] == 0.0
