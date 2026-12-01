package com.aurumai.provider;

import com.aurumai.domain.DataSource;
import com.aurumai.domain.Timeframe;
import java.time.Instant;
import java.util.List;

/**
 * Abstraction over a market data vendor for XAUUSD. Implementations map the
 * internal symbol and timeframes to the vendor's notation and return raw,
 * unvalidated candles; validation and persistence happen downstream.
 *
 * <p>To add a provider: implement this interface, add a {@link DataSource}
 * constant and register the bean in {@code ProviderConfiguration}.
 */
public interface MarketDataProvider {

    DataSource source();

    /** Latest {@code count} candles, including the currently forming one if the vendor returns it. */
    List<RawCandle> fetchLatest(Timeframe timeframe, int count);

    /** Candles whose open time lies in [from, to]. */
    List<RawCandle> fetchRange(Timeframe timeframe, Instant from, Instant to);

    /**
     * The "now" that candle completeness and freshness are measured against.
     * Real providers use the wall clock; the demo dataset is frozen at a fixed snapshot.
     */
    default Instant referenceTime(Instant wallClock) {
        return wallClock;
    }

    /** Human-readable notes about timestamps, pricing and limits, surfaced by the API. */
    String conventions();
}
