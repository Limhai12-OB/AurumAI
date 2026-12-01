package com.aurumai.indicator;

import com.aurumai.domain.Candle;
import java.util.List;

/**
 * Technical indicator calculations. Every method returns a series aligned to its input, with
 * {@code null} in the warm-up positions where the indicator is not yet defined. Each value depends
 * only on the current and earlier candles, so there is no look-ahead.
 *
 * <p>Definitions: EMA is seeded with the SMA of the first {@code period} values; RSI and ATR use
 * Wilder smoothing; Bollinger Bands use the population standard deviation; MACD is
 * EMA(fast) − EMA(slow) with an EMA signal line.
 */
public final class IndicatorCalculator {

    private IndicatorCalculator() {
    }

    public record Bollinger(Double[] upper, Double[] middle, Double[] lower) {
    }

    public record Macd(Double[] macd, Double[] signal, Double[] histogram) {
    }

    public static Double[] sma(double[] values, int period) {
        Double[] out = new Double[values.length];
        double sum = 0;
        for (int i = 0; i < values.length; i++) {
            sum += values[i];
            if (i >= period) {
                sum -= values[i - period];
            }
            if (i >= period - 1) {
                out[i] = sum / period;
            }
        }
        return out;
    }

    public static Double[] ema(double[] values, int period) {
        Double[] out = new Double[values.length];
        if (values.length < period) {
            return out;
        }
        double k = 2.0 / (period + 1);
        double previous = 0;
        for (int i = 0; i < period; i++) {
            previous += values[i];
        }
        previous /= period;
        out[period - 1] = previous;
        for (int i = period; i < values.length; i++) {
            previous = values[i] * k + previous * (1 - k);
            out[i] = previous;
        }
        return out;
    }

    public static Bollinger bollinger(double[] values, int period, double multiplier) {
        Double[] middle = sma(values, period);
        Double[] upper = new Double[values.length];
        Double[] lower = new Double[values.length];
        for (int i = period - 1; i < values.length; i++) {
            double mean = middle[i];
            double variance = 0;
            for (int j = i - period + 1; j <= i; j++) {
                variance += (values[j] - mean) * (values[j] - mean);
            }
            double deviation = Math.sqrt(variance / period) * multiplier;
            upper[i] = mean + deviation;
            lower[i] = mean - deviation;
        }
        return new Bollinger(upper, middle, lower);
    }

    public static Double[] rsi(double[] values, int period) {
        Double[] out = new Double[values.length];
        if (values.length <= period) {
            return out;
        }
        double gain = 0;
        double loss = 0;
        for (int i = 1; i <= period; i++) {
            double delta = values[i] - values[i - 1];
            if (delta >= 0) {
                gain += delta;
            } else {
                loss -= delta;
            }
        }
        gain /= period;
        loss /= period;
        out[period] = rsiValue(gain, loss);
        for (int i = period + 1; i < values.length; i++) {
            double delta = values[i] - values[i - 1];
            gain = (gain * (period - 1) + Math.max(delta, 0)) / period;
            loss = (loss * (period - 1) + Math.max(-delta, 0)) / period;
            out[i] = rsiValue(gain, loss);
        }
        return out;
    }

    private static double rsiValue(double averageGain, double averageLoss) {
        if (averageLoss == 0) {
            return averageGain == 0 ? 50 : 100;
        }
        return 100 - 100 / (1 + averageGain / averageLoss);
    }

    public static Macd macd(double[] values, int fast, int slow, int signalPeriod) {
        Double[] fastEma = ema(values, fast);
        Double[] slowEma = ema(values, slow);
        Double[] line = new Double[values.length];
        int start = -1;
        for (int i = 0; i < values.length; i++) {
            if (fastEma[i] != null && slowEma[i] != null) {
                line[i] = fastEma[i] - slowEma[i];
                if (start < 0) {
                    start = i;
                }
            }
        }
        Double[] signal = new Double[values.length];
        Double[] histogram = new Double[values.length];
        if (start >= 0) {
            double[] defined = new double[values.length - start];
            for (int i = start; i < values.length; i++) {
                defined[i - start] = line[i];
            }
            Double[] signalValues = ema(defined, signalPeriod);
            for (int i = 0; i < signalValues.length; i++) {
                signal[start + i] = signalValues[i];
                if (signalValues[i] != null) {
                    histogram[start + i] = line[start + i] - signalValues[i];
                }
            }
        }
        return new Macd(line, signal, histogram);
    }

    public static Double[] atr(List<Candle> candles, int period) {
        Double[] out = new Double[candles.size()];
        if (candles.size() <= period) {
            return out;
        }
        double value = 0;
        for (int i = 1; i <= period; i++) {
            value += trueRange(candles, i);
        }
        value /= period;
        out[period] = value;
        for (int i = period + 1; i < candles.size(); i++) {
            value = (value * (period - 1) + trueRange(candles, i)) / period;
            out[i] = value;
        }
        return out;
    }

    private static double trueRange(List<Candle> candles, int i) {
        Candle c = candles.get(i);
        double previousClose = candles.get(i - 1).close().doubleValue();
        double high = c.high().doubleValue();
        double low = c.low().doubleValue();
        return Math.max(high - low, Math.max(Math.abs(high - previousClose), Math.abs(low - previousClose)));
    }

    /**
     * Volume-weighted average price, re-anchored at the start of each UTC day.
     * Returns null when any candle lacks volume: VWAP cannot be derived without it.
     */
    public static Double[] sessionVwap(List<Candle> candles) {
        if (candles.stream().anyMatch(c -> c.volume() == null)) {
            return null;
        }
        Double[] out = new Double[candles.size()];
        long day = Long.MIN_VALUE;
        double cumulativePv = 0;
        double cumulativeVolume = 0;
        for (int i = 0; i < candles.size(); i++) {
            Candle c = candles.get(i);
            long candleDay = c.openTime().getEpochSecond() / 86_400;
            if (candleDay != day) {
                day = candleDay;
                cumulativePv = 0;
                cumulativeVolume = 0;
            }
            double typical = (c.high().doubleValue() + c.low().doubleValue() + c.close().doubleValue()) / 3;
            cumulativePv += typical * c.volume().doubleValue();
            cumulativeVolume += c.volume().doubleValue();
            out[i] = cumulativeVolume > 0 ? cumulativePv / cumulativeVolume : null;
        }
        return out;
    }
}
