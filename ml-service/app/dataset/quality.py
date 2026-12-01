"""Candle cleaning and data-quality reporting. Nothing is repaired or filled in: rows are either
kept as they are or excluded, and every exclusion is counted with its reason."""
from __future__ import annotations

import pandas as pd

from app.config import TIMEFRAME_MINUTES


def clean_candles(raw: pd.DataFrame, timeframe: str) -> tuple[pd.DataFrame, dict]:
    """Returns chronologically ordered, de-duplicated, completed, valid candles and a quality report."""
    step = pd.Timedelta(minutes=TIMEFRAME_MINUTES[timeframe])
    report: dict = {"timeframe": timeframe, "input_rows": int(len(raw)), "exclusions": {}}
    if raw.empty:
        report.update({"rows": 0, "start": None, "end": None, "gaps": {"count": 0, "missing_candles": 0}})
        return raw.copy(), report

    frame = raw.copy()
    report["input_was_sorted"] = bool(frame["time"].is_monotonic_increasing)
    frame = frame.sort_values("time", kind="stable")

    duplicates = frame.duplicated(subset="time", keep="last")
    report["exclusions"]["duplicate_timestamp"] = int(duplicates.sum())
    frame = frame[~duplicates]

    incomplete = ~frame["complete"].astype(bool)
    report["exclusions"]["incomplete_candle"] = int(incomplete.sum())
    frame = frame[~incomplete]

    not_valid = frame["validation_status"] != "VALID"
    report["exclusions"]["not_validated"] = int(not_valid.sum())
    frame = frame[~not_valid]

    prices = frame[["open", "high", "low", "close"]]
    broken = (
        prices.isna().any(axis=1)
        | (prices <= 0).any(axis=1)
        | (frame["high"] < prices[["open", "close", "low"]].max(axis=1))
        | (frame["low"] > prices[["open", "close", "high"]].min(axis=1))
    )
    report["exclusions"]["invalid_ohlc"] = int(broken.sum())
    frame = frame[~broken].reset_index(drop=True)

    deltas = frame["time"].diff().dropna()
    gaps = deltas[deltas > step]
    missing = int(((gaps / step) - 1).round().sum()) if len(gaps) else 0
    long_gaps = gaps[gaps >= pd.Timedelta(hours=24)]
    report["gaps"] = {
        "count": int(len(gaps)),
        "missing_candles": missing,
        "weekend_or_longer": int(len(long_gaps)),
        "intraday": int(len(gaps) - len(long_gaps)),
        "longest_hours": round(float(gaps.max() / pd.Timedelta(hours=1)), 2) if len(gaps) else 0.0,
    }
    report["rows"] = int(len(frame))
    report["start"] = frame["time"].iloc[0].isoformat() if len(frame) else None
    report["end"] = frame["time"].iloc[-1].isoformat() if len(frame) else None
    volume_share = float(frame["volume"].notna().mean()) if len(frame) else 0.0
    report["volume"] = {
        "non_null_share": round(volume_share, 4),
        "used_as_feature": False,
        "note": "Volume is never used: the provider supplies none for spot gold, and demo volume is simulated.",
    }
    return frame, report
