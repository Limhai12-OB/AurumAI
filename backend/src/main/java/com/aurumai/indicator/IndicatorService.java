package com.aurumai.indicator;

import com.aurumai.api.dto.Dtos.IndicatorValue;
import com.aurumai.api.dto.Dtos.IndicatorsResponse;
import com.aurumai.domain.Candle;
import com.aurumai.domain.Instrument;
import com.aurumai.domain.Timeframe;
import com.aurumai.indicator.IndicatorCalculator.Bollinger;
import com.aurumai.indicator.IndicatorCalculator.Macd;
import com.aurumai.market.DataStatusService;
import com.aurumai.market.MarketDataService;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * Calculates indicators from stored, validated candles. Extra warm-up candles are loaded before
 * the requested window so that long indicators such as EMA 200 are defined across it whenever
 * enough history exists. Unavailable values are reported as null with a status, never estimated.
 */
@Service
public class IndicatorService {

    /**
     * Candles loaded ahead of the requested window. An EMA forgets its seed at (1 − 2/(n+1)) per
     * candle, so 1000 candles leave under 0.01% of the EMA 200 seed in the first returned value.
     */
    static final int WARM_UP = 1000;

    private final MarketDataService marketData;
    private final DataStatusService dataStatus;

    public IndicatorService(MarketDataService marketData, DataStatusService dataStatus) {
        this.marketData = marketData;
        this.dataStatus = dataStatus;
    }

    public IndicatorsResponse indicators(Timeframe timeframe, int limit) {
        int load = Math.min(MarketDataService.MAX_LIMIT + WARM_UP, limit + WARM_UP);
        List<Candle> candles = marketData.loadCandles(timeframe, load, null, null);
        Map<String, Double[]> full = calculate(candles, timeframe);

        int from = Math.max(0, candles.size() - limit);
        int count = candles.size() - from;
        long[] times = candles.subList(from, candles.size()).stream()
                .mapToLong(c -> c.openTime().getEpochSecond()).toArray();

        Map<String, Double[]> series = new LinkedHashMap<>();
        Map<String, IndicatorValue> latest = new LinkedHashMap<>();
        full.forEach((name, values) -> {
            Double[] window = values == null ? null : Arrays.copyOfRange(values, from, values.length);
            series.put(name, window);
            latest.put(name, latestValue(name, window, candles.size(), timeframe));
        });

        boolean latestComplete = !candles.isEmpty() && candles.get(candles.size() - 1).complete();
        return new IndicatorsResponse(Instrument.XAUUSD, timeframe.id(), count, latestComplete,
                dataStatus.current(), times, series, latest);
    }

    static Map<String, Double[]> calculate(List<Candle> candles, Timeframe timeframe) {
        double[] closes = candles.stream().mapToDouble(c -> c.close().doubleValue()).toArray();
        Bollinger bands = IndicatorCalculator.bollinger(closes, 20, 2);
        Macd macd = IndicatorCalculator.macd(closes, 12, 26, 9);

        Map<String, Double[]> series = new LinkedHashMap<>();
        series.put("ema20", IndicatorCalculator.ema(closes, 20));
        series.put("ema50", IndicatorCalculator.ema(closes, 50));
        series.put("ema200", IndicatorCalculator.ema(closes, 200));
        series.put("rsi14", IndicatorCalculator.rsi(closes, 14));
        series.put("macd", macd.macd());
        series.put("macdSignal", macd.signal());
        series.put("macdHistogram", macd.histogram());
        series.put("atr14", IndicatorCalculator.atr(candles, 14));
        series.put("bbUpper", bands.upper());
        series.put("bbMiddle", bands.middle());
        series.put("bbLower", bands.lower());
        // Session VWAP only makes sense intraday and only when the provider supplies volume.
        series.put("vwap", timeframe.isIntraday() && !candles.isEmpty() ? IndicatorCalculator.sessionVwap(candles) : null);
        return series;
    }

    private static IndicatorValue latestValue(String name, Double[] window, int available, Timeframe timeframe) {
        if (window == null) {
            String detail = "vwap".equals(name)
                    ? (timeframe.isIntraday()
                            ? "The data source does not supply volume, so VWAP cannot be calculated."
                            : "Session VWAP is not applicable to daily candles.")
                    : "Not available.";
            return new IndicatorValue(null, "UNAVAILABLE", detail);
        }
        Double value = window.length == 0 ? null : window[window.length - 1];
        if (value == null) {
            return new IndicatorValue(null, "INSUFFICIENT_DATA",
                    "Only " + available + " candles are stored; more history is needed for this indicator.");
        }
        return new IndicatorValue(value, "OK", null);
    }
}
