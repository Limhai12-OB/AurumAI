import pandas as pd

from app.dataset.quality import clean_candles
from tests.conftest import make_candles


def test_sorts_and_removes_duplicates_incomplete_and_invalid_rows():
    candles = make_candles(50, skip_weekends=False)
    duplicate = candles.iloc[[10]].copy()
    broken = candles.copy()
    broken.loc[20, "high"] = broken.loc[20, "low"] - 1       # high below low
    broken.loc[30, "complete"] = False                         # still forming
    broken.loc[40, "validation_status"] = "REJECTED"
    shuffled = pd.concat([broken, duplicate]).sample(frac=1, random_state=1)

    clean, report = clean_candles(shuffled, "15m")

    assert clean["time"].is_monotonic_increasing and clean["time"].is_unique
    assert report["input_was_sorted"] is False
    assert report["exclusions"] == {"duplicate_timestamp": 1, "incomplete_candle": 1, "not_validated": 1, "invalid_ohlc": 1}
    assert len(clean) == 47 and report["rows"] == 47


def test_reports_gaps_without_filling_them():
    candles = make_candles(40, skip_weekends=False).drop(index=[5, 6, 7]).reset_index(drop=True)

    clean, report = clean_candles(candles, "15m")

    assert len(clean) == 37                                   # nothing was synthesised
    assert report["gaps"]["count"] == 1 and report["gaps"]["missing_candles"] == 3
    assert report["gaps"]["intraday"] == 1 and report["gaps"]["weekend_or_longer"] == 0


def test_volume_is_reported_but_never_used():
    _, report = clean_candles(make_candles(10), "15m")
    assert report["volume"] == {**report["volume"], "non_null_share": 0.0, "used_as_feature": False}


def test_empty_input():
    clean, report = clean_candles(make_candles(5).iloc[0:0], "15m")
    assert clean.empty and report["rows"] == 0
