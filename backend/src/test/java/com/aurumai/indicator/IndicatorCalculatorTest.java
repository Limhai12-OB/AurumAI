package com.aurumai.indicator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import com.aurumai.domain.Candle;
import com.aurumai.indicator.IndicatorCalculator.Bollinger;
import com.aurumai.indicator.IndicatorCalculator.Macd;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Hand-computed reference values for each indicator definition. */
class IndicatorCalculatorTest {

    private static Candle candle(long time, double high, double low, double close, Double volume) {
        return new Candle(Instant.ofEpochSecond(time), BigDecimal.valueOf(close), BigDecimal.valueOf(high),
                BigDecimal.valueOf(low), BigDecimal.valueOf(close), volume == null ? null : BigDecimal.valueOf(volume), true);
    }

    @Test
    void emaIsSeededWithSmaAndNullDuringWarmUp() {
        // SMA(1,2,3)=2; k=0.5 → 3, 4, 5
        Double[] ema = IndicatorCalculator.ema(new double[] {1, 2, 3, 4, 5, 6}, 3);
        assertThat(ema).containsExactly(null, null, 2.0, 3.0, 4.0, 5.0);
        assertThat(IndicatorCalculator.ema(new double[] {1, 2}, 3)).containsOnlyNulls();
    }

    @Test
    void rsiUsesWilderSmoothing() {
        // Period 2 on 1,2,1,2: avg gain/loss 0.5/0.5 → 50; then 0.75/0.25 → 75
        Double[] rsi = IndicatorCalculator.rsi(new double[] {1, 2, 1, 2}, 2);
        assertThat(rsi[0]).isNull();
        assertThat(rsi[1]).isNull();
        assertThat(rsi[2]).isCloseTo(50.0, within(1e-9));
        assertThat(rsi[3]).isCloseTo(75.0, within(1e-9));
    }

    @Test
    void rsiIsOneHundredForUninterruptedGains() {
        double[] rising = new double[30];
        for (int i = 0; i < rising.length; i++) {
            rising[i] = 100 + i;
        }
        assertThat(IndicatorCalculator.rsi(rising, 14)[29]).isEqualTo(100.0);
    }

    @Test
    void bollingerBandsUsePopulationStandardDeviation() {
        // Mean 5, population σ = 2 → bands at 5 ± 2·2
        Bollinger bands = IndicatorCalculator.bollinger(new double[] {2, 4, 4, 4, 5, 5, 7, 9}, 8, 2);
        assertThat(bands.middle()[7]).isCloseTo(5.0, within(1e-9));
        assertThat(bands.upper()[7]).isCloseTo(9.0, within(1e-9));
        assertThat(bands.lower()[7]).isCloseTo(1.0, within(1e-9));
        assertThat(bands.upper()[6]).isNull();
    }

    @Test
    void macdIsFastMinusSlowEmaWithSignalAndHistogram() {
        double[] values = new double[80];
        for (int i = 0; i < values.length; i++) {
            values[i] = 2600 + Math.sin(i / 5.0) * 10 + i * 0.3;
        }
        Macd macd = IndicatorCalculator.macd(values, 12, 26, 9);
        Double[] fast = IndicatorCalculator.ema(values, 12);
        Double[] slow = IndicatorCalculator.ema(values, 26);

        assertThat(macd.macd()[24]).isNull();
        assertThat(macd.macd()[25]).isCloseTo(fast[25] - slow[25], within(1e-9));
        assertThat(macd.signal()[32]).isNull();           // needs 9 MACD values: first at index 25 + 8
        assertThat(macd.signal()[33]).isNotNull();
        assertThat(macd.histogram()[79]).isCloseTo(macd.macd()[79] - macd.signal()[79], within(1e-9));
    }

    @Test
    void atrAveragesTrueRangeIncludingGaps() {
        // True ranges: index 1 → 2 (h−l); index 2 → 2 (gap: |13 − 11| beats h−l = 1); index 3 → 2.
        // ATR(2) = 2 at index 2, and Wilder smoothing keeps it at 2 for index 3.
        List<Candle> candles = List.of(
                candle(0, 11, 9, 10, null),
                candle(60, 12, 10, 11, null),
                candle(120, 13, 12, 12.5, null),
                candle(180, 13, 11, 12, null));
        Double[] atr = IndicatorCalculator.atr(candles, 2);
        assertThat(atr[1]).isNull();
        assertThat(atr[2]).isCloseTo(2.0, within(1e-9));
        assertThat(atr[3]).isCloseTo(2.0, within(1e-9));
    }

    @Test
    void vwapResetsEachUtcDayAndIsNullWithoutVolume() {
        List<Candle> candles = new ArrayList<>();
        candles.add(candle(0, 12, 8, 10, 100.0));           // typical 10
        candles.add(candle(3600, 22, 18, 20, 300.0));       // typical 20 → (1000 + 6000) / 400 = 17.5
        candles.add(candle(86_400, 31, 29, 30, 50.0));      // new UTC day → 30
        Double[] vwap = IndicatorCalculator.sessionVwap(candles);
        assertThat(vwap[0]).isCloseTo(10.0, within(1e-9));
        assertThat(vwap[1]).isCloseTo(17.5, within(1e-9));
        assertThat(vwap[2]).isCloseTo(30.0, within(1e-9));

        candles.add(candle(90_000, 31, 29, 30, null));
        assertThat(IndicatorCalculator.sessionVwap(candles)).isNull();
    }

    @Test
    void indicatorsNeverUseFutureCandles() {
        double[] values = new double[60];
        for (int i = 0; i < values.length; i++) {
            values[i] = 2600 + Math.cos(i / 3.0) * 8;
        }
        double[] changedTail = values.clone();
        changedTail[59] = 9999;

        assertThat(IndicatorCalculator.ema(changedTail, 20)[58]).isEqualTo(IndicatorCalculator.ema(values, 20)[58]);
        assertThat(IndicatorCalculator.rsi(changedTail, 14)[58]).isEqualTo(IndicatorCalculator.rsi(values, 14)[58]);
    }
}
