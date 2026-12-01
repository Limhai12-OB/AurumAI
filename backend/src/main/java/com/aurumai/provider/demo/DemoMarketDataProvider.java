package com.aurumai.provider.demo;

import com.aurumai.domain.DataSource;
import com.aurumai.domain.Timeframe;
import com.aurumai.provider.MarketDataProvider;
import com.aurumai.provider.RawCandle;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Random;

/**
 * Development fallback used when no provider credentials are configured.
 *
 * <p>Produces a deterministic, SIMULATED price series (seeded random walk with drift regimes,
 * volatility clustering and session activity) frozen at a fixed snapshot time. It is not real
 * XAUUSD data and is stored and served under {@link DataSource#DEMO} so it can never be mistaken
 * for, or mixed with, provider data. It exists so the whole pipeline can run without an API key.
 */
public class DemoMarketDataProvider implements MarketDataProvider {

    /** Fixed end of the demo dataset; the demo clock never advances. */
    public static final Instant SNAPSHOT = Instant.parse("2025-01-16T17:30:00Z");

    private static final long SEED = 2718L;
    private static final int TRADING_DAYS = 320;
    private static final int BARS_PER_DAY = 288;
    private static final double TARGET_LAST_PRICE = 2650.45;

    private final Map<Timeframe, List<RawCandle>> cache = new EnumMap<>(Timeframe.class);

    @Override
    public DataSource source() {
        return DataSource.DEMO;
    }

    @Override
    public synchronized List<RawCandle> fetchLatest(Timeframe timeframe, int count) {
        List<RawCandle> all = series(timeframe);
        return List.copyOf(all.subList(Math.max(0, all.size() - count), all.size()));
    }

    @Override
    public synchronized List<RawCandle> fetchRange(Timeframe timeframe, Instant from, Instant to) {
        return series(timeframe).stream()
                .filter(c -> !c.openTime().isBefore(from) && !c.openTime().isAfter(to))
                .toList();
    }

    @Override
    public Instant referenceTime(Instant wallClock) {
        return SNAPSHOT;
    }

    @Override
    public String conventions() {
        return "Simulated demo dataset frozen at " + SNAPSHOT + ". Timestamps are candle open times in UTC. "
                + "Volume is simulated tick volume. Not real market data.";
    }

    private List<RawCandle> series(Timeframe timeframe) {
        return cache.computeIfAbsent(timeframe, tf ->
                tf == Timeframe.M5 ? generateBase() : aggregate(series(Timeframe.M5), tf));
    }

    private static List<RawCandle> generateBase() {
        List<Instant> times = new ArrayList<>(TRADING_DAYS * BARS_PER_DAY);
        Instant t = SNAPSHOT.minusSeconds(300);
        while (times.size() < TRADING_DAYS * BARS_PER_DAY) {
            DayOfWeek day = t.atOffset(ZoneOffset.UTC).getDayOfWeek();
            if (day != DayOfWeek.SATURDAY && day != DayOfWeek.SUNDAY) {
                times.add(t);
            }
            t = t.minusSeconds(300);
        }
        Collections.reverse(times);

        Random random = new Random(SEED);
        double[][] raw = new double[times.size()][5];
        double price = 1;
        double logVolatility = 0;
        double drift = 0;
        double previousReturn = 0;
        int regimeBarsLeft = 0;
        for (int i = 0; i < times.size(); i++) {
            if (regimeBarsLeft-- <= 0) {
                regimeBarsLeft = BARS_PER_DAY * (1 + random.nextInt(6));
                drift = (random.nextDouble() - 0.42) * 2.4e-5;
            }
            logVolatility = 0.985 * logVolatility + 0.06 * random.nextGaussian();
            double activity = sessionActivity(times.get(i).atOffset(ZoneOffset.UTC).getHour());
            double sigma = 0.00042 * activity * Math.exp(logVolatility);
            double shock = random.nextGaussian();
            double barReturn = drift + sigma * shock + 0.08 * previousReturn;
            previousReturn = barReturn;

            double open = price;
            double close = open * Math.exp(barReturn);
            double high = Math.max(open, close) + Math.abs(random.nextGaussian()) * sigma * 0.55 * open;
            double low = Math.min(open, close) - Math.abs(random.nextGaussian()) * sigma * 0.55 * open;
            double volume = Math.round(900 * activity * Math.exp(logVolatility)
                    * (0.6 + Math.abs(shock) * 0.7 + random.nextDouble() * 0.5));
            raw[i] = new double[] {open, high, low, close, volume};
            price = close;
        }

        double scale = TARGET_LAST_PRICE / raw[raw.length - 1][3];
        List<RawCandle> candles = new ArrayList<>(raw.length);
        for (int i = 0; i < raw.length; i++) {
            candles.add(new RawCandle(times.get(i), price(raw[i][0] * scale), price(raw[i][1] * scale),
                    price(raw[i][2] * scale), price(raw[i][3] * scale), BigDecimal.valueOf((long) raw[i][4])));
        }
        return candles;
    }

    /** Aggregates 5-minute candles into UTC-aligned buckets, preserving OHLC relationships. */
    private static List<RawCandle> aggregate(List<RawCandle> base, Timeframe timeframe) {
        long seconds = timeframe.duration().toSeconds();
        List<RawCandle> out = new ArrayList<>();
        Instant bucket = null;
        BigDecimal open = null, high = null, low = null, close = null, volume = null;
        for (RawCandle c : base) {
            Instant candleBucket = Instant.ofEpochSecond(c.openTime().getEpochSecond() / seconds * seconds);
            if (!candleBucket.equals(bucket)) {
                if (bucket != null) {
                    out.add(new RawCandle(bucket, open, high, low, close, volume));
                }
                bucket = candleBucket;
                open = c.open();
                high = c.high();
                low = c.low();
                volume = BigDecimal.ZERO;
            }
            high = high.max(c.high());
            low = low.min(c.low());
            close = c.close();
            volume = volume.add(c.volume());
        }
        if (bucket != null) {
            out.add(new RawCandle(bucket, open, high, low, close, volume));
        }
        return out;
    }

    private static double sessionActivity(int hour) {
        if (hour < 7) return 0.6;
        if (hour < 12) return 1.0;
        if (hour < 16) return 1.45;
        if (hour < 21) return 1.0;
        return 0.5;
    }

    private static BigDecimal price(double value) {
        return BigDecimal.valueOf(value).setScale(2, RoundingMode.HALF_UP);
    }
}
