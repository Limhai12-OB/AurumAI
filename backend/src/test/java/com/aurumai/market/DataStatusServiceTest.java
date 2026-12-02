package com.aurumai.market;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.aurumai.api.dto.Dtos.DataStatus;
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
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;

/** The status shown to users must reflect how old the candles are, not just whether collection ran. */
class DataStatusServiceTest {

    /** Tuesday, market open. */
    private static final Instant NOW = Instant.parse("2026-12-01T10:00:00Z");

    private DataStatus statusFor(DataSource source, Instant latestCandle, Instant lastSuccess, String lastError, boolean running) {
        MarketDataProvider provider = mock(MarketDataProvider.class);
        when(provider.source()).thenReturn(source);
        MarketDataCollectionService collection = mock(MarketDataCollectionService.class);
        when(collection.isRunning()).thenReturn(running);
        CandleStore store = mock(CandleStore.class);
        BigDecimal p = new BigDecimal("2650");
        when(store.findNewest(Timeframe.M5, source)).thenReturn(
                latestCandle == null ? Optional.empty() : Optional.of(new Candle(latestCandle, p, p, p, p, null, true)));
        SyncStateRepository syncStates = mock(SyncStateRepository.class);
        SyncStateEntity state = new SyncStateEntity(Instrument.XAUUSD, "5m", source.name());
        if (lastSuccess != null) {
            state.recordSuccess(lastSuccess);
        }
        if (lastError != null) {
            state.recordFailure(NOW.minusSeconds(30), lastError);
        }
        when(syncStates.findBySymbolAndTimeframeAndDataSource(Instrument.XAUUSD, "5m", source.name())).thenReturn(Optional.of(state));
        MarketDataProperties properties = new MarketDataProperties("massive", "key", "", Duration.ofMinutes(5), true, 1000, 5,
                Duration.ofSeconds(5), 1, Duration.ofSeconds(60), List.of());
        return new DataStatusService(provider, collection, syncStates, store, properties, Clock.fixed(NOW, ZoneOffset.UTC)).current();
    }

    @Test
    void recentCandlesWithRecentCollectionAreConnected() {
        DataStatus status = statusFor(DataSource.TWELVE_DATA, NOW.minusSeconds(300), NOW.minusSeconds(60), null, false);
        assertThat(status.status()).isEqualTo("CONNECTED");
        assertThat(status.mode()).isEqualTo("LIVE");
        assertThat(status.message()).contains("Not a streaming feed");
    }

    @Test
    void successfulCollectionOfDayOldCandlesIsReportedAsDelayedNotConnected() {
        // An end-of-day plan: every collection succeeds, but the newest candle is from yesterday.
        DataStatus status = statusFor(DataSource.MASSIVE, NOW.minus(Duration.ofHours(15)), NOW.minusSeconds(60), null, false);
        assertThat(status.status()).isEqualTo("DELAYED");
        assertThat(status.provider()).isEqualTo("Massive (Polygon.io)");
        assertThat(status.message()).contains("15 hours old").contains("delayed data");
    }

    @Test
    void failuresMissingDataAndRunningCollectionsAreDistinguished() {
        assertThat(statusFor(DataSource.MASSIVE, null, null, "AUTHENTICATION: Massive error 401: Unknown API Key", false).status())
                .isEqualTo("UNAVAILABLE");
        assertThat(statusFor(DataSource.MASSIVE, NOW.minusSeconds(300), NOW.minusSeconds(120), "RATE_LIMITED: limit", false).status())
                .isEqualTo("DELAYED");
        assertThat(statusFor(DataSource.MASSIVE, NOW.minusSeconds(300), NOW.minus(Duration.ofHours(3)), "UNAVAILABLE: down", false).status())
                .isEqualTo("STALE");
        assertThat(statusFor(DataSource.MASSIVE, NOW.minusSeconds(300), NOW.minusSeconds(60), null, true).status())
                .isEqualTo("UPDATING");
        assertThat(statusFor(DataSource.DEMO, NOW.minus(Duration.ofDays(600)), NOW, null, false).status()).isEqualTo("DEMO");
    }
}
