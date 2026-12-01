"""Shared fixtures. The candles here are SYNTHETIC and exist only to exercise the pipeline in
tests; they are never used to train a model that serves predictions."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from app.config import PipelineConfig, Settings

STEP_MINUTES = {"15m": 15, "1h": 60, "4h": 240}


def make_candles(n: int, seed: int = 7, start: str = "2024-01-01T00:00:00Z", minutes: int = 15,
                 skip_weekends: bool = True) -> pd.DataFrame:
    """Seeded random-walk candles on a regular grid (weekends skipped)."""
    rng = np.random.default_rng(seed)
    times, t = [], pd.Timestamp(start)
    while len(times) < n:
        if not (skip_weekends and t.dayofweek >= 5):
            times.append(t)
        t += pd.Timedelta(minutes=minutes)
    returns = rng.normal(0, 0.0007, n)
    close = 2000 * np.exp(np.cumsum(returns))
    open_ = np.concatenate([[2000.0], close[:-1]])
    high = np.maximum(open_, close) + np.abs(rng.normal(0, 0.4, n))
    low = np.minimum(open_, close) - np.abs(rng.normal(0, 0.4, n))
    return pd.DataFrame({
        "time": pd.DatetimeIndex(times), "open": open_, "high": high, "low": low, "close": close,
        "volume": np.nan, "complete": True, "validation_status": "VALID",
    })


def aggregate(candles: pd.DataFrame, minutes: int) -> pd.DataFrame:
    bucket = candles["time"].dt.floor(f"{minutes}min")
    grouped = candles.groupby(bucket)
    out = pd.DataFrame({
        "time": grouped["time"].first().index, "open": grouped["open"].first().to_numpy(),
        "high": grouped["high"].max().to_numpy(), "low": grouped["low"].min().to_numpy(),
        "close": grouped["close"].last().to_numpy(), "volume": np.nan,
        # A bucket is complete only if it holds all of its 15m candles.
        "complete": (grouped["close"].count() == minutes // 15).to_numpy(), "validation_status": "VALID",
    })
    return out.reset_index(drop=True)


class FakeSource:
    """In-memory CandleSource backed by one synthetic 15m series."""

    def __init__(self, candles_15m: pd.DataFrame, name: str = "TEST"):
        self.name = name
        self.frames = {"15m": candles_15m, "1h": aggregate(candles_15m, 60), "4h": aggregate(candles_15m, 240)}

    def available_sources(self) -> dict[str, int]:
        return {self.name: len(self.frames["15m"])}

    def load(self, data_source, timeframe, *, latest=None, start=None, end=None):
        if data_source != self.name:
            return self.frames[timeframe].iloc[0:0].copy()
        frame = self.frames[timeframe]
        return (frame.tail(latest) if latest else frame).reset_index(drop=True).copy()


@pytest.fixture(scope="session")
def candles() -> pd.DataFrame:
    return make_candles(6000)


@pytest.fixture(scope="session")
def raw(candles) -> dict:
    return FakeSource(candles).frames


@pytest.fixture()
def config() -> PipelineConfig:
    return PipelineConfig(min_training_rows=1000, walk_forward_folds=3,
                          xgb_params={"n_estimators": 25, "max_depth": 2, "learning_rate": 0.1})


@pytest.fixture()
def settings(tmp_path) -> Settings:
    return Settings(artifact_dir=tmp_path / "artifacts", data_source="auto", max_data_age_minutes=45)
