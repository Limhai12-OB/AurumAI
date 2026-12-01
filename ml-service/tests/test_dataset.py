import numpy as np
import pandas as pd
import pytest

from app.dataset.builder import META_COLUMNS, InsufficientDataError, build_dataset
from app.features.engineering import FEATURE_NAMES
from tests.conftest import FakeSource


def test_dataset_is_chronological_complete_and_documented(raw, config):
    dataset = build_dataset(raw, config, "TEST")
    frame, meta = dataset.frame, dataset.metadata

    assert list(frame.columns) == META_COLUMNS + FEATURE_NAMES
    assert frame["time"].is_monotonic_increasing and frame["time"].is_unique
    assert not frame.isna().any().any()
    assert (frame["target_time"] > frame["decision_time"]).all()
    assert meta["rows"] == len(frame) and meta["feature_count"] == len(FEATURE_NAMES)
    assert sum(meta["class_distribution"].values()) == len(frame)
    # Every base candle is either kept or accounted for by a recorded exclusion reason.
    assert meta["candle_count"] == len(frame) + sum(meta["exclusions"].values())
    assert meta["is_demo_data"] is False and meta["label_definition"]["rule"]


def test_dataset_version_is_reproducible_and_sensitive_to_data_and_config(raw, candles, config):
    a = build_dataset(raw, config, "TEST")
    b = build_dataset(FakeSource(candles.copy()).frames, config, "TEST")
    assert a.metadata["dataset_version"] == b.metadata["dataset_version"]
    pd.testing.assert_frame_equal(a.frame, b.frame)

    other_horizon = build_dataset(raw, config.model_copy(update={"horizon_candles": 8}), "TEST")
    assert other_horizon.metadata["dataset_version"] != a.metadata["dataset_version"]

    nudged = candles.copy()
    nudged.loc[3000, "close"] += 0.01
    assert build_dataset(FakeSource(nudged).frames, config, "TEST").metadata["dataset_version"] != a.metadata["dataset_version"]


def test_duplicates_and_incomplete_candles_do_not_reach_the_dataset(candles, config):
    messy = pd.concat([candles, candles.iloc[[100, 101]]]).reset_index(drop=True)
    messy.loc[len(candles) - 1, "complete"] = False
    frames = FakeSource(candles).frames | {"15m": messy}

    dataset = build_dataset(frames, config, "TEST")

    quality = dataset.metadata["quality"]["15m"]
    assert quality["exclusions"]["duplicate_timestamp"] == 2 and quality["exclusions"]["incomplete_candle"] == 1
    assert dataset.frame["time"].is_unique
    assert dataset.frame["time"].max() < messy["time"].iloc[len(candles) - 1]


def test_labels_match_future_prices_that_features_never_saw(raw, config):
    dataset = build_dataset(raw, config, "TEST")
    base = raw["15m"].set_index("time")["close"]
    row = dataset.frame.iloc[500]
    position = base.index.get_loc(row["time"])
    assert np.isclose(row["future_return"], base.iloc[position + config.horizon_candles] / base.iloc[position] - 1)
    assert row["reference_price"] == base.iloc[position]


def test_snapshot_is_saved_once(raw, config, tmp_path):
    dataset = build_dataset(raw, config, "TEST")
    first = dataset.save(tmp_path)
    stamp = (first / "dataset.csv.gz").stat().st_mtime_ns
    assert dataset.save(tmp_path) == first and (first / "dataset.csv.gz").stat().st_mtime_ns == stamp
    assert pd.read_csv(first / "dataset.csv.gz").shape == dataset.frame.shape


def test_no_candles_is_an_explicit_error(raw, config):
    empty = {k: v.iloc[0:0] for k, v in raw.items()}
    with pytest.raises(InsufficientDataError):
        build_dataset(empty, config, "TEST")
