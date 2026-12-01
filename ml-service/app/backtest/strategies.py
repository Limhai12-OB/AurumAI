"""Backtest strategies. Each produces an entry signal per candle: +1 (long), −1 (short) or 0.

A signal at index i is computed from candles up to and including i (i.e. at the close of candle
i). The engine acts on it at the OPEN of candle i+1, so no strategy can trade on information it
would not have had.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from app.features import indicators as ind


@dataclass(frozen=True)
class Parameter:
    key: str
    label: str
    default: float
    minimum: float
    maximum: float
    step: float

    def public(self) -> dict:
        return {"key": self.key, "label": self.label, "default_value": self.default,
                "min": self.minimum, "max": self.maximum, "step": self.step}


@dataclass(frozen=True)
class Strategy:
    id: str
    name: str
    description: str
    parameters: list[Parameter] = field(default_factory=list)
    timeframes: tuple[str, ...] = ("5m", "15m", "1h", "4h", "1d")
    uses_model: bool = False

    def public(self) -> dict:
        return {"id": self.id, "name": self.name, "description": self.description, "uses_model": self.uses_model,
                "timeframes": list(self.timeframes), "parameters": [p.public() for p in self.parameters]}

    def resolve(self, supplied: dict | None) -> dict[str, float]:
        """Fills defaults and validates ranges. Raises ValueError with a readable message."""
        supplied = supplied or {}
        unknown = set(supplied) - {p.key for p in self.parameters}
        if unknown:
            raise ValueError(f"Unknown parameter(s) for {self.name}: {', '.join(sorted(unknown))}")
        values = {}
        for p in self.parameters:
            value = float(supplied.get(p.key, p.default))
            if not (p.minimum <= value <= p.maximum):
                raise ValueError(f"{p.label} must be between {p.minimum:g} and {p.maximum:g}")
            values[p.key] = value
        return values


STRATEGIES: dict[str, Strategy] = {s.id: s for s in [
    Strategy("ema_cross", "EMA Crossover",
             "Long when the fast EMA crosses above the slow EMA, short when it crosses below.",
             [Parameter("fast", "Fast EMA period", 20, 2, 200, 1), Parameter("slow", "Slow EMA period", 50, 5, 400, 1)]),
    Strategy("rsi_reversion", "RSI Mean Reversion",
             "Long when RSI crosses back up through the oversold level, short when it crosses back down through overbought.",
             [Parameter("period", "RSI period", 14, 2, 100, 1), Parameter("oversold", "Oversold level", 30, 5, 49, 1),
              Parameter("overbought", "Overbought level", 70, 51, 95, 1)]),
    Strategy("bb_breakout", "Bollinger Breakout",
             "Long when the close crosses above the upper band, short when it crosses below the lower band.",
             [Parameter("period", "Band period", 20, 5, 200, 1), Parameter("deviation", "Standard deviations", 2, 0.5, 5, 0.1)]),
    Strategy("model", "Model predictions",
             "Trades the active model's UP/DOWN calls on 15m candles, on out-of-sample dates only. "
             "A position is closed at the stop, the target or the model's forecast horizon.",
             [Parameter("probability_threshold", "Minimum class probability", 0.45, 0.34, 0.99, 0.01)],
             timeframes=("15m",), uses_model=True),
]}


def _crossed_above(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """True where a was <= b on the previous candle and is > b now (NaN never crosses)."""
    out = np.zeros(len(a), dtype=bool)
    with np.errstate(invalid="ignore"):
        out[1:] = (a[1:] > b[1:]) & (a[:-1] <= b[:-1])
    return out


def rule_signals(strategy_id: str, candles: pd.DataFrame, params: dict[str, float]) -> np.ndarray:
    close = candles["close"].to_numpy(dtype=float)
    signals = np.zeros(len(close), dtype=int)
    if strategy_id == "ema_cross":
        if params["fast"] >= params["slow"]:
            raise ValueError("Fast EMA period must be smaller than the slow EMA period")
        fast, slow = ind.ema(close, int(params["fast"])), ind.ema(close, int(params["slow"]))
        signals[_crossed_above(fast, slow)] = 1
        signals[_crossed_above(slow, fast)] = -1
    elif strategy_id == "rsi_reversion":
        rsi = ind.rsi(close, int(params["period"]))
        low = np.full(len(close), params["oversold"])
        high = np.full(len(close), params["overbought"])
        signals[_crossed_above(rsi, low)] = 1
        signals[_crossed_above(high, rsi)] = -1
    elif strategy_id == "bb_breakout":
        upper, _, lower = ind.bollinger(close, int(params["period"]), params["deviation"])
        signals[_crossed_above(close, upper)] = 1
        signals[_crossed_above(lower, close)] = -1
    else:
        raise ValueError(f"Unknown strategy: {strategy_id}")
    return signals
