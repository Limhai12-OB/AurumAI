"""Three-class target.

For the candle that closes at decision time *t* (close price ``P_t``, the reference price):

    future_return    = P_(t+h) / P_t − 1          P_(t+h) = close of the candle h candles later
    threshold_return = k · ATR14_t / P_t · sqrt(h)

    UP        if future_return >  threshold_return
    DOWN      if future_return < −threshold_return
    SIDEWAYS  otherwise (including exactly on the threshold)

``ATR14_t`` is known at *t*. ``sqrt(h)`` scales a one-candle range to an h-candle horizon under
a diffusion assumption; ``k`` (``threshold_atr_multiple``) sets how large a move must be relative
to recent volatility. Rows whose h-th following candle starts later than nominal by more than the
gap tolerance (i.e. the horizon spans a weekend or outage) get no label.

Labels of neighbouring rows overlap (each covers h candles), so observations are not
independent; splits are purged by h rows to keep that overlap out of evaluation.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from app.config import DOWN, SIDEWAYS, TIMEFRAME_MINUTES, UP, PipelineConfig
from app.features import indicators as ind

NO_FUTURE = "no_future_candle"
HORIZON_GAP = "horizon_spans_gap"
NO_THRESHOLD = "atr_not_available"


def threshold_return(atr: np.ndarray, close: np.ndarray, config: PipelineConfig) -> np.ndarray:
    return config.threshold_atr_multiple * atr / close * np.sqrt(config.horizon_candles)


def classify(future_return: np.ndarray, threshold: np.ndarray) -> np.ndarray:
    return np.where(future_return > threshold, UP, np.where(future_return < -threshold, DOWN, SIDEWAYS))


def compute_labels(candles: pd.DataFrame, config: PipelineConfig) -> pd.DataFrame:
    """Label columns aligned to ``candles``. ``label`` is NaN where ``exclusion`` is set."""
    h = config.horizon_candles
    step = pd.Timedelta(minutes=TIMEFRAME_MINUTES[config.timeframe])
    close = candles["close"].to_numpy(dtype=float)
    atr = ind.atr(candles["high"].to_numpy(dtype=float), candles["low"].to_numpy(dtype=float), close, config.atr_period)

    future_close = np.full(len(close), np.nan)
    if h < len(close):
        future_close[:-h] = close[h:]
    future_time = candles["time"].shift(-h)
    nominal_time = candles["time"] + h * step
    late_by = future_time - nominal_time

    out = pd.DataFrame(index=candles.index)
    out["reference_price"] = close
    out["target_time"] = future_time + step  # close time of the target candle
    out["future_return"] = future_close / close - 1
    out["threshold_return"] = threshold_return(atr, close, config)

    exclusion = pd.Series(None, index=candles.index, dtype=object)
    exclusion[future_time.isna()] = NO_FUTURE
    exclusion[late_by > config.horizon_gap_tolerance_candles * step] = HORIZON_GAP
    exclusion[np.isnan(out["threshold_return"].to_numpy()) & exclusion.isna()] = NO_THRESHOLD
    out["exclusion"] = exclusion

    labels = classify(out["future_return"].to_numpy(), out["threshold_return"].to_numpy()).astype(float)
    labels[exclusion.notna().to_numpy()] = np.nan
    out["label"] = labels
    return out
