"""Feature engineering for the 15-minute model.

Timing convention: row *i* describes the market at the CLOSE of 15m candle *i* (the decision
time, ``time + 15 minutes``). Every feature uses only candles up to and including *i*, plus
higher-timeframe candles that had already closed by the decision time. Features are expressed
as returns or ratios (to ATR or price) so they stay comparable across price levels.

Volume is deliberately not used (see ``dataset.quality``).
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from app.config import HIGHER_TIMEFRAMES, TIMEFRAME_MINUTES
from app.features import indicators as ind

FEATURE_SCHEMA_VERSION = "v1"
#: Decimal places kept in every feature value (far below any meaningful precision).
FEATURE_DECIMALS = 10
#: Oldest closed higher-timeframe candle that may still be used as context for a decision.
MAX_HIGHER_TIMEFRAME_AGE = pd.Timedelta(days=5)


@dataclass(frozen=True)
class FeatureSpec:
    name: str
    group: str
    description: str


def _specs() -> list[FeatureSpec]:
    f = FeatureSpec
    specs = [
        # Price action
        f("ret_1", "price", "Close-to-close return over 1 candle"),
        f("logret_1", "price", "Log return over 1 candle"),
        f("body_atr", "price", "Signed candle body (close − open) in ATR units"),
        f("range_atr", "price", "Candle range (high − low) in ATR units"),
        f("upper_wick_atr", "price", "Upper wick in ATR units"),
        f("lower_wick_atr", "price", "Lower wick in ATR units"),
        f("body_range_ratio", "price", "Absolute body divided by range (0 when the range is zero)"),
        f("dist_high_24", "price", "Close minus the 24-candle high, in ATR units (≤ 0)"),
        f("dist_low_24", "price", "Close minus the 24-candle low, in ATR units (≥ 0)"),
        f("dist_high_96", "price", "Close minus the 96-candle high, in ATR units"),
        f("dist_low_96", "price", "Close minus the 96-candle low, in ATR units"),
        # Momentum
        f("ret_3", "momentum", "Return over 3 candles"),
        f("ret_6", "momentum", "Return over 6 candles"),
        f("ret_12", "momentum", "Return over 12 candles"),
        f("ret_24", "momentum", "Return over 24 candles"),
        f("rsi_14", "momentum", "RSI (14, Wilder)"),
        f("stoch_k_14", "momentum", "Stochastic %K over 14 candles (0–100)"),
        f("macd_atr", "momentum", "MACD (12, 26) line in ATR units"),
        f("macd_signal_atr", "momentum", "MACD signal (9) in ATR units"),
        f("macd_hist_atr", "momentum", "MACD histogram in ATR units"),
        # Trend
        f("ema20_dist", "trend", "Close minus EMA 20, in ATR units"),
        f("ema50_dist", "trend", "Close minus EMA 50, in ATR units"),
        f("ema200_dist", "trend", "Close minus EMA 200, in ATR units"),
        f("ema20_50_spread", "trend", "EMA 20 minus EMA 50, in ATR units"),
        f("ema50_200_spread", "trend", "EMA 50 minus EMA 200, in ATR units"),
        f("ema_alignment", "trend", "+1 if EMA20 > EMA50 > EMA200, −1 if reversed, else 0"),
        f("efficiency_ratio_24", "trend", "Kaufman efficiency ratio over 24 candles (trend strength, 0–1)"),
        f("slope_24", "trend", "Least-squares slope of close over 24 candles, in ATR per candle"),
        f("up_share_12", "trend", "Share of the last 12 candles that closed higher (trend consistency)"),
        # Volatility
        f("atr_pct", "volatility", "ATR (14) divided by close"),
        f("range_pct", "volatility", "Candle range divided by close"),
        f("vol_12", "volatility", "Standard deviation of log returns over 12 candles"),
        f("vol_48", "volatility", "Standard deviation of log returns over 48 candles"),
        f("vol_ratio", "volatility", "vol_12 / vol_48 (short- vs longer-term volatility regime)"),
        f("atr_ratio_96", "volatility", "ATR (14) divided by its 96-candle mean (volatility regime)"),
        f("range_vol_12", "volatility", "Mean of range/close over 12 candles"),
        f("bb_width", "volatility", "Bollinger (20, 2) band width divided by the middle band"),
        f("bb_pos", "volatility", "Position of close inside the Bollinger bands (0 = lower, 1 = upper)"),
        # Time (UTC)
        f("hour_sin", "time", "Sine of the decision-time UTC hour (24h cycle)"),
        f("hour_cos", "time", "Cosine of the decision-time UTC hour (24h cycle)"),
        f("day_of_week", "time", "Decision-time weekday, Monday = 0"),
        f("sess_asia", "time", "1 during 00:00–08:00 UTC"),
        f("sess_london", "time", "1 during 07:00–16:00 UTC"),
        f("sess_new_york", "time", "1 during 12:00–21:00 UTC"),
        f("sess_overlap", "time", "1 during the London/New York overlap, 12:00–16:00 UTC"),
    ]
    for timeframe in HIGHER_TIMEFRAMES:
        p = f"h{timeframe.rstrip('h')}_" if timeframe.endswith("h") else f"{timeframe}_"
        specs += [
            f(f"{p}ret_3", "higher_timeframe", f"{timeframe}: return over the last 3 closed candles"),
            f(f"{p}rsi_14", "higher_timeframe", f"{timeframe}: RSI (14) at the last closed candle"),
            f(f"{p}ema20_dist", "higher_timeframe", f"{timeframe}: close minus EMA 20, in {timeframe} ATR units"),
            f(f"{p}ema20_50_spread", "higher_timeframe", f"{timeframe}: EMA 20 minus EMA 50, in {timeframe} ATR units"),
            f(f"{p}atr_pct", "higher_timeframe", f"{timeframe}: ATR (14) divided by close"),
        ]
    return specs


FEATURE_SPECS: list[FeatureSpec] = _specs()
FEATURE_NAMES: list[str] = [spec.name for spec in FEATURE_SPECS]


def htf_prefix(timeframe: str) -> str:
    return f"h{timeframe.rstrip('h')}_" if timeframe.endswith("h") else f"{timeframe}_"


def _safe_divide(numerator, denominator):
    with np.errstate(divide="ignore", invalid="ignore"):
        result = np.asarray(numerator, dtype=float) / np.asarray(denominator, dtype=float)
    result[~np.isfinite(result)] = np.nan
    return result


def _rolling_slope(values: pd.Series, window: int) -> np.ndarray:
    """Least-squares slope of the last ``window`` values against 0..window-1."""
    x = np.arange(window, dtype=float)
    x_centered = x - x.mean()
    denominator = float((x_centered ** 2).sum())
    return values.rolling(window).apply(lambda w: float(np.dot(x_centered, w - w.mean()) / denominator), raw=True).to_numpy()


def base_features(candles: pd.DataFrame, atr_period: int = 14) -> pd.DataFrame:
    """Features from the 15m candles themselves. Index and order follow ``candles``."""
    o, h, l, c = (candles[k].to_numpy(dtype=float) for k in ("open", "high", "low", "close"))
    close = pd.Series(c)
    high, low = pd.Series(h), pd.Series(l)
    atr = ind.atr(h, l, c, atr_period)
    logret = np.log(close).diff()
    out = pd.DataFrame(index=candles.index)

    out["ret_1"] = close.pct_change(1)
    out["logret_1"] = logret
    out["body_atr"] = _safe_divide(c - o, atr)
    out["range_atr"] = _safe_divide(h - l, atr)
    out["upper_wick_atr"] = _safe_divide(h - np.maximum(o, c), atr)
    out["lower_wick_atr"] = _safe_divide(np.minimum(o, c) - l, atr)
    body_ratio = _safe_divide(np.abs(c - o), h - l)
    out["body_range_ratio"] = np.where((h - l) == 0, 0.0, body_ratio)
    for window in (24, 96):
        out[f"dist_high_{window}"] = _safe_divide(c - high.rolling(window).max().to_numpy(), atr)
        out[f"dist_low_{window}"] = _safe_divide(c - low.rolling(window).min().to_numpy(), atr)

    for window in (3, 6, 12, 24):
        out[f"ret_{window}"] = close.pct_change(window)
    out["rsi_14"] = ind.rsi(c, 14)
    lowest, highest = low.rolling(14).min().to_numpy(), high.rolling(14).max().to_numpy()
    stoch = _safe_divide(c - lowest, highest - lowest) * 100
    out["stoch_k_14"] = np.where((highest - lowest) == 0, 50.0, stoch)
    macd_line, macd_signal, macd_hist = ind.macd(c)
    out["macd_atr"] = _safe_divide(macd_line, atr)
    out["macd_signal_atr"] = _safe_divide(macd_signal, atr)
    out["macd_hist_atr"] = _safe_divide(macd_hist, atr)

    ema20, ema50, ema200 = ind.ema(c, 20), ind.ema(c, 50), ind.ema(c, 200)
    out["ema20_dist"] = _safe_divide(c - ema20, atr)
    out["ema50_dist"] = _safe_divide(c - ema50, atr)
    out["ema200_dist"] = _safe_divide(c - ema200, atr)
    out["ema20_50_spread"] = _safe_divide(ema20 - ema50, atr)
    out["ema50_200_spread"] = _safe_divide(ema50 - ema200, atr)
    alignment = np.where((ema20 > ema50) & (ema50 > ema200), 1.0, np.where((ema20 < ema50) & (ema50 < ema200), -1.0, 0.0))
    out["ema_alignment"] = np.where(np.isnan(ema200), np.nan, alignment)
    path = close.diff().abs().rolling(24).sum().to_numpy()
    efficiency = _safe_divide(np.abs(close.diff(24).to_numpy()), path)
    out["efficiency_ratio_24"] = np.where(path == 0, 0.0, efficiency)
    out["slope_24"] = _safe_divide(_rolling_slope(close, 24), atr)
    out["up_share_12"] = (close.diff() > 0).astype(float).rolling(12).mean().where(close.diff().rolling(12).count() == 12)

    out["atr_pct"] = _safe_divide(atr, c)
    out["range_pct"] = _safe_divide(h - l, c)
    out["vol_12"] = logret.rolling(12).std()
    out["vol_48"] = logret.rolling(48).std()
    out["vol_ratio"] = _safe_divide(out["vol_12"], out["vol_48"])
    out["atr_ratio_96"] = _safe_divide(atr, pd.Series(atr).rolling(96).mean().to_numpy())
    out["range_vol_12"] = pd.Series(_safe_divide(h - l, c)).rolling(12).mean().to_numpy()
    upper, middle, lower = ind.bollinger(c, 20, 2)
    out["bb_width"] = _safe_divide(upper - lower, middle)
    position = _safe_divide(c - lower, upper - lower)
    out["bb_pos"] = np.where((upper - lower) == 0, 0.5, position)
    return out


def time_features(decision_time: pd.Series) -> pd.DataFrame:
    """Calendar features from the decision time (UTC). Sessions are fixed UTC windows with no
    daylight-saving adjustment, so they are approximations of the real trading sessions."""
    hour = decision_time.dt.hour + decision_time.dt.minute / 60.0
    out = pd.DataFrame(index=decision_time.index)
    out["hour_sin"] = np.sin(2 * np.pi * hour / 24)
    out["hour_cos"] = np.cos(2 * np.pi * hour / 24)
    out["day_of_week"] = decision_time.dt.dayofweek.astype(float)
    whole_hour = decision_time.dt.hour
    out["sess_asia"] = ((whole_hour >= 0) & (whole_hour < 8)).astype(float)
    out["sess_london"] = ((whole_hour >= 7) & (whole_hour < 16)).astype(float)
    out["sess_new_york"] = ((whole_hour >= 12) & (whole_hour < 21)).astype(float)
    out["sess_overlap"] = ((whole_hour >= 12) & (whole_hour < 16)).astype(float)
    return out


def higher_timeframe_features(candles: pd.DataFrame, timeframe: str) -> pd.DataFrame:
    """Features of each higher-timeframe candle plus ``available_at``, the moment it closed."""
    prefix = htf_prefix(timeframe)
    h, l, c = (candles[k].to_numpy(dtype=float) for k in ("high", "low", "close"))
    atr = ind.atr(h, l, c, 14)
    ema20, ema50 = ind.ema(c, 20), ind.ema(c, 50)
    out = pd.DataFrame({
        "available_at": candles["time"] + pd.Timedelta(minutes=TIMEFRAME_MINUTES[timeframe]),
        f"{prefix}ret_3": pd.Series(c).pct_change(3).to_numpy(),
        f"{prefix}rsi_14": ind.rsi(c, 14),
        f"{prefix}ema20_dist": _safe_divide(c - ema20, atr),
        f"{prefix}ema20_50_spread": _safe_divide(ema20 - ema50, atr),
        f"{prefix}atr_pct": _safe_divide(atr, c),
    })
    return out


def align_higher_timeframe(decision_time: pd.Series, htf: pd.DataFrame) -> pd.DataFrame:
    """For each decision time, the newest higher-timeframe candle that had ALREADY CLOSED
    (``available_at <= decision_time``). A candle still in progress is never used."""
    left = pd.DataFrame({"decision_time": decision_time.to_numpy(), "_order": np.arange(len(decision_time))})
    left = left.sort_values("decision_time")
    right = htf.sort_values("available_at")
    merged = pd.merge_asof(left, right, left_on="decision_time", right_on="available_at",
                           direction="backward", allow_exact_matches=True)
    # A higher-timeframe candle that closed long ago is not "context", it is missing data (for
    # example 15m history was backfilled but 1h was not). Treat it as unavailable rather than
    # silently reusing it; five days comfortably covers weekends and holiday closures.
    too_old = (merged["decision_time"] - merged["available_at"]) > MAX_HIGHER_TIMEFRAME_AGE
    value_columns = [c for c in merged.columns if c not in ("decision_time", "_order", "available_at")]
    merged.loc[too_old, value_columns] = np.nan
    merged = merged.sort_values("_order").drop(columns=["decision_time", "_order", "available_at"])
    merged.index = decision_time.index
    return merged


def build_features(candles_15m: pd.DataFrame, higher: dict[str, pd.DataFrame], atr_period: int = 14) -> pd.DataFrame:
    """Full feature frame in schema order, indexed like ``candles_15m``. Warm-up rows contain NaN."""
    decision_time = candles_15m["time"] + pd.Timedelta(minutes=TIMEFRAME_MINUTES["15m"])
    parts = [base_features(candles_15m, atr_period), time_features(decision_time)]
    for timeframe in HIGHER_TIMEFRAMES:
        htf_candles = higher.get(timeframe)
        if htf_candles is None or htf_candles.empty:
            prefix = htf_prefix(timeframe)
            empty = {name: np.nan for name in FEATURE_NAMES if name.startswith(prefix)}
            parts.append(pd.DataFrame(empty, index=candles_15m.index))
        else:
            parts.append(align_higher_timeframe(decision_time, higher_timeframe_features(htf_candles, timeframe)))
    features = pd.concat(parts, axis=1)
    # Rounding removes last-bit differences between platforms (macOS and Linux disagree in the
    # final digits of sin, rolling std and similar), so the same candles give bit-identical
    # features, dataset versions and trained models everywhere.
    return features[FEATURE_NAMES].astype(float).round(FEATURE_DECIMALS)
