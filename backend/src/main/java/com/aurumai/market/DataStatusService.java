package com.aurumai.market;

import com.aurumai.api.dto.Dtos.DataStatus;
import com.aurumai.collection.MarketCalendar;
import com.aurumai.collection.MarketDataCollectionService;
import com.aurumai.config.MarketDataProperties;
import com.aurumai.domain.Candle;
import com.aurumai.domain.DataSource;
import com.aurumai.domain.Instrument;
import com.aurumai.domain.Timeframe;
import com.aurumai.persistence.CandleStore;
import com.aurumai.persistence.SyncStateEntity;
import com.aurumai.persistence.SyncStateRepository;
import com.aurumai.provider.MarketDataProvider;
import com.aurumai.provider.demo.DemoMarketDataProvider;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import org.springframework.stereotype.Service;

/**
 * Derives the user-facing data status from actual collection state. Freshness is judged on the
 * 5-minute timeframe, the one refreshed most often.
 */
@Service
public class DataStatusService {

    /** Newest candle older than this while the market is open means the feed itself is delayed. */
    private static final Duration MAX_CANDLE_LAG = Duration.ofHours(2);

    private final MarketDataProvider provider;
    private final MarketDataCollectionService collection;
    private final SyncStateRepository syncStates;
    private final CandleStore store;
    private final MarketDataProperties properties;
    private final Clock clock;

    public DataStatusService(MarketDataProvider provider, MarketDataCollectionService collection,
            SyncStateRepository syncStates, CandleStore store, MarketDataProperties properties, Clock clock) {
        this.provider = provider;
        this.collection = collection;
        this.syncStates = syncStates;
        this.store = store;
        this.properties = properties;
        this.clock = clock;
    }

    public DataStatus current() {
        DataSource source = provider.source();
        long interval = properties.refreshInterval().toSeconds();
        Instant latestCandle = store.findNewest(Timeframe.M5, source).map(Candle::openTime).orElse(null);
        Optional<SyncStateEntity> state = syncStates.findBySymbolAndTimeframeAndDataSource(
                Instrument.XAUUSD, Timeframe.M5.id(), source.name());
        Instant lastSuccess = state.map(SyncStateEntity::getLastSuccessAt).orElse(null);

        if (source.isDemo()) {
            String message = latestCandle == null
                    ? "Demo mode: the simulated dataset is still being loaded."
                    : "Demo mode: no market data API key is configured, so a simulated dataset frozen at "
                            + DemoMarketDataProvider.SNAPSHOT + " is shown. These are not real XAUUSD prices.";
            return new DataStatus("DEMO", "DEMO", source.label(), source.name(), lastSuccess, latestCandle, null,
                    null, interval, message);
        }

        Instant now = clock.instant();
        Long age = lastSuccess == null ? null : Duration.between(lastSuccess, now).toSeconds();
        boolean marketOpen = MarketCalendar.isOpen(now);
        String lastError = state.map(SyncStateEntity::getLastError).orElse(null);

        String status;
        String message;
        if (collection.isRunning()) {
            status = "UPDATING";
            message = "Collecting candles from " + source.label() + ".";
        } else if (latestCandle == null) {
            status = "UNAVAILABLE";
            message = lastError != null
                    ? "No candles could be collected: " + lastError
                    : "No candles have been collected yet.";
        } else if (lastError != null) {
            status = age != null && age <= interval * 6 ? "DELAYED" : "STALE";
            message = "Showing stored candles. The last collection attempt failed: " + lastError;
        } else if (!marketOpen) {
            status = "CONNECTED";
            message = "Market closed. Showing the last collected candles.";
        } else if (latestCandle.plus(Timeframe.M5.duration()).isBefore(now.minus(MAX_CANDLE_LAG))) {
            // Collection is succeeding but the provider is not delivering recent candles
            // (for example an end-of-day plan). Never present that as a current feed.
            status = "DELAYED";
            message = "Collection is working, but the newest candle from " + source.label() + " is "
                    + Duration.between(latestCandle, now).toHours() + " hours old. The provider plan may deliver delayed data.";
        } else if (age != null && age <= interval * 2 + 90) {
            status = "CONNECTED";
            message = "Polled from " + source.label() + " every " + describe(properties.refreshInterval())
                    + ". Not a streaming feed.";
        } else if (age != null && age <= interval * 6) {
            status = "DELAYED";
            message = "The last successful update is older than expected.";
        } else {
            status = "STALE";
            message = "No successful update for an extended period. Prices may be out of date.";
        }
        return new DataStatus(status, "LIVE", source.label(), source.name(), lastSuccess, latestCandle, age,
                marketOpen, interval, message);
    }

    private static String describe(Duration duration) {
        long minutes = duration.toMinutes();
        return minutes >= 1 ? minutes + " min" : duration.toSeconds() + " s";
    }
}
