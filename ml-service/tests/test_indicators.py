import numpy as np

from app.features import indicators as ind


def test_ema_is_sma_seeded_with_nan_warm_up():
    # Same reference values as the Java IndicatorCalculatorTest: SMA(1,2,3)=2, k=0.5 → 3, 4, 5.
    out = ind.ema(np.array([1, 2, 3, 4, 5, 6], dtype=float), 3)
    assert np.isnan(out[:2]).all()
    assert out[2:].tolist() == [2.0, 3.0, 4.0, 5.0]
    assert np.isnan(ind.ema(np.array([1.0, 2.0]), 3)).all()


def test_rsi_uses_wilder_smoothing():
    out = ind.rsi(np.array([1, 2, 1, 2], dtype=float), 2)
    assert np.isnan(out[:2]).all()
    assert out[2] == 50.0 and out[3] == 75.0
    assert ind.rsi(np.arange(100, 130, dtype=float), 14)[-1] == 100.0


def test_bollinger_uses_population_standard_deviation():
    upper, middle, lower = ind.bollinger(np.array([2, 4, 4, 4, 5, 5, 7, 9], dtype=float), 8, 2)
    assert (middle[7], upper[7], lower[7]) == (5.0, 9.0, 1.0)
    assert np.isnan(upper[6])


def test_atr_averages_true_range_including_gaps():
    high = np.array([11, 12, 13, 13], dtype=float)
    low = np.array([9, 10, 12, 11], dtype=float)
    close = np.array([10, 11, 12.5, 12], dtype=float)
    out = ind.atr(high, low, close, 2)
    assert np.isnan(out[:2]).all()
    assert out[2] == 2.0 and out[3] == 2.0


def test_macd_alignment():
    values = 2600 + np.sin(np.arange(80) / 5) * 10 + np.arange(80) * 0.3
    line, signal, hist = ind.macd(values)
    assert np.isnan(line[24]) and not np.isnan(line[25])
    assert np.isnan(signal[32]) and not np.isnan(signal[33])
    assert np.isclose(hist[-1], line[-1] - signal[-1])


def test_indicators_do_not_look_ahead():
    values = 2600 + np.cos(np.arange(120) / 3) * 8
    changed = values.copy()
    changed[100:] = 9999
    for fn in (lambda v: ind.ema(v, 20), lambda v: ind.rsi(v, 14), lambda v: ind.macd(v)[2], lambda v: ind.bollinger(v)[0]):
        assert np.array_equal(fn(values)[:100], fn(changed)[:100], equal_nan=True)
