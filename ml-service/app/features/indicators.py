"""Indicator maths. Definitions match the Java backend (``IndicatorCalculator``): EMA seeded with
the SMA of the first ``period`` values, Wilder smoothing for RSI and ATR, population standard
deviation for Bollinger Bands. Warm-up positions are NaN. Every value at index i depends only on
indices <= i."""
from __future__ import annotations

import numpy as np


def sma(values: np.ndarray, period: int) -> np.ndarray:
    out = np.full(len(values), np.nan)
    if len(values) < period:
        return out
    cumulative = np.cumsum(np.insert(values.astype(float), 0, 0.0))
    out[period - 1:] = (cumulative[period:] - cumulative[:-period]) / period
    return out


def ema(values: np.ndarray, period: int) -> np.ndarray:
    out = np.full(len(values), np.nan)
    if len(values) < period:
        return out
    k = 2.0 / (period + 1)
    previous = float(np.mean(values[:period]))
    out[period - 1] = previous
    for i in range(period, len(values)):
        previous = values[i] * k + previous * (1 - k)
        out[i] = previous
    return out


def rsi(values: np.ndarray, period: int = 14) -> np.ndarray:
    out = np.full(len(values), np.nan)
    if len(values) <= period:
        return out
    deltas = np.diff(values)
    gain = float(np.clip(deltas[:period], 0, None).mean())
    loss = float(np.clip(-deltas[:period], 0, None).mean())
    out[period] = _rsi_value(gain, loss)
    for i in range(period + 1, len(values)):
        delta = deltas[i - 1]
        gain = (gain * (period - 1) + max(delta, 0.0)) / period
        loss = (loss * (period - 1) + max(-delta, 0.0)) / period
        out[i] = _rsi_value(gain, loss)
    return out


def _rsi_value(gain: float, loss: float) -> float:
    if loss == 0:
        return 50.0 if gain == 0 else 100.0
    return 100.0 - 100.0 / (1.0 + gain / loss)


def true_range(high: np.ndarray, low: np.ndarray, close: np.ndarray) -> np.ndarray:
    """True range; index 0 is NaN because it needs the previous close."""
    out = np.full(len(close), np.nan)
    previous_close = close[:-1]
    out[1:] = np.maximum.reduce([high[1:] - low[1:], np.abs(high[1:] - previous_close), np.abs(low[1:] - previous_close)])
    return out


def atr(high: np.ndarray, low: np.ndarray, close: np.ndarray, period: int = 14) -> np.ndarray:
    out = np.full(len(close), np.nan)
    if len(close) <= period:
        return out
    ranges = true_range(high, low, close)
    value = float(ranges[1:period + 1].mean())
    out[period] = value
    for i in range(period + 1, len(close)):
        value = (value * (period - 1) + ranges[i]) / period
        out[i] = value
    return out


def macd(values: np.ndarray, fast: int = 12, slow: int = 26, signal_period: int = 9):
    line = ema(values, fast) - ema(values, slow)
    signal = np.full(len(values), np.nan)
    defined = np.flatnonzero(~np.isnan(line))
    if len(defined):
        start = defined[0]
        signal[start:] = ema(line[start:], signal_period)
    return line, signal, line - signal


def bollinger(values: np.ndarray, period: int = 20, multiplier: float = 2.0):
    middle = sma(values, period)
    deviation = np.full(len(values), np.nan)
    for i in range(period - 1, len(values)):
        deviation[i] = np.std(values[i - period + 1:i + 1])  # population σ (ddof=0)
    return middle + multiplier * deviation, middle, middle - multiplier * deviation
