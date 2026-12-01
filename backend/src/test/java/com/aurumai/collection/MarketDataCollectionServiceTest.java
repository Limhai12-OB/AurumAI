package com.aurumai.collection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.aurumai.collection.CollectionReport.Result;
import com.aurumai.collection.CollectionReport.TimeframeOutcome;
import com.aurumai.config.MarketDataProperties;
import com.aurumai.domain.DataSource;
import com.aurumai.domain.Timeframe;
import com.aurumai.persistence.CandleRejectionRepository;
import com.aurumai.persistence.CandleRepository;
import com.aurumai.persistence.CandleStore;
import com.aurumai.persistence.SyncStateRepository;
import com.aurumai.provider.MarketDataProvider;
import com.aurumai.provider.ProviderException;
import com.aurumai.provider.ProviderException.Kind;
import com.aurumai.provider.RawCandle;
import com.aurumai.validation.CandleValidator;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/** Collection behaviour against a scripted provider and a controllable clock. */
@SpringBootTest
class MarketDataCollectionServiceTest {

    /** Tuesday, market open. */
    private static final Instant START = Instant.parse("2026-12-01T10:02:00Z");

    @Autowired private CandleValidator validator;
    @Autowired private CandleRepository candleRepository;
    @Autowired private CandleRejectionRepository rejectionRepository;
    @Autowired private SyncStateRepository syncStates;

    private MutableClock clock;
    private ScriptedProvider provider;
    private CandleStore store;
    private MarketDataCollectionService service;

    @BeforeEach
    void setUp() {
        candleRepository.deleteAll();
        rejectionRepository.deleteAll();
        syncStates.deleteAll();
        clock = new MutableClock(START);
        provider = new ScriptedProvider(clock);
        store = new CandleStore(candleRepository, rejectionRepository, clock);
        MarketDataProperties properties = new MarketDataProperties("twelvedata", "key", "https://provider.invalid",
                Duration.ofMinutes(5), false, 600, 8, Duration.ofSeconds(2), 0, Duration.ofSeconds(60), List.of());
        service = new MarketDataCollectionService(provider, validator, store, syncStates, properties, clock);
    }

    private TimeframeOutcome outcome(CollectionReport report, Timeframe timeframe) {
        return report.timeframes().stream().filter(o -> o.timeframe() == timeframe).findFirst().orElseThrow();
    }

    @Test
    void backfillsEveryTimeframeThenFetchesOnlyNewCandles() {
        CollectionReport first = service.collectDue().orElseThrow();

        assertThat(first.timeframes()).allMatch(o -> o.result() == Result.UPDATED);
        assertThat(provider.requestedCounts).containsOnly(600);
        assertThat(store.count(Timeframe.M5, DataSource.TWELVE_DATA)).isEqualTo(600);
        assertThat(store.findNewest(Timeframe.M5, DataSource.TWELVE_DATA).orElseThrow().complete()).isFalse();

        // Six minutes later a new 5m candle exists; the other timeframes have no new candle.
        provider.requestedCounts.clear();
        clock.advance(Duration.ofMinutes(6));
        CollectionReport second = service.collectDue().orElseThrow();

        assertThat(outcome(second, Timeframe.M5).result()).isEqualTo(Result.UPDATED);
        assertThat(outcome(second, Timeframe.M5).inserted()).isEqualTo(1);
        assertThat(outcome(second, Timeframe.H1).result()).isEqualTo(Result.SKIPPED);
        assertThat(provider.requestedCounts).hasSize(1).allMatch(count -> count < 10);
        assertThat(store.count(Timeframe.M5, DataSource.TWELVE_DATA)).isEqualTo(601);
    }

    @Test
    void doesNotCallTheProviderAgainWithinTheRefreshInterval() {
        service.collectDue();
        provider.requestedCounts.clear();
        clock.advance(Duration.ofMinutes(1));

        CollectionReport report = service.collectDue().orElseThrow();

        assertThat(report.timeframes()).allMatch(o -> o.result() == Result.SKIPPED);
        assertThat(provider.requestedCounts).isEmpty();
    }

    @Test
    void recordsRejectedCandlesWithoutStoringThem() {
        provider.corruptNewest = true;

        CollectionReport report = service.collectDue().orElseThrow();

        assertThat(outcome(report, Timeframe.M5).rejected()).isEqualTo(1);
        assertThat(store.count(Timeframe.M5, DataSource.TWELVE_DATA)).isEqualTo(599);
        assertThat(rejectionRepository.findAll()).hasSize(Timeframe.values().length)
                .allMatch(r -> r.getReason().contains("High is below low"));
    }

    @Test
    void stopsTheRunOnRateLimitAndKeepsTheErrorVisible() {
        provider.failure = new ProviderException(Kind.RATE_LIMITED, "limit reached");

        CollectionReport report = service.collectDue().orElseThrow();

        assertThat(outcome(report, Timeframe.M5).result()).isEqualTo(Result.FAILED);
        assertThat(outcome(report, Timeframe.M15).result()).isEqualTo(Result.SKIPPED);
        assertThat(provider.calls).isEqualTo(1);
        assertThat(syncStates.findAll()).singleElement().satisfies(state -> {
            assertThat(state.getLastError()).contains("RATE_LIMITED");
            assertThat(state.getLastSuccessAt()).isNull();
        });
        assertThat(candleRepository.count()).isZero();
    }

    @Test
    void manualRefreshIsLimitedByACooldown() {
        CollectionReport report = service.refreshNow();
        assertThat(report.trigger()).isEqualTo("manual");

        assertThatThrownBy(service::refreshNow).isInstanceOfSatisfying(RefreshRejectedException.class,
                e -> assertThat(e.reason()).isEqualTo(RefreshRejectedException.Reason.COOLDOWN));

        clock.advance(Duration.ofSeconds(61));
        assertThat(service.refreshNow().hasFailures()).isFalse();
    }

    @Test
    void skipsScheduledCollectionWhileTheMarketIsClosed() {
        service.collectDue();
        provider.requestedCounts.clear();
        clock.set(Instant.parse("2026-12-05T12:00:00Z")); // Saturday

        CollectionReport report = service.collectDue().orElseThrow();

        assertThat(report.timeframes()).allMatch(o -> "Market closed".equals(o.message()));
        assertThat(provider.requestedCounts).isEmpty();
    }

    /** Returns well-formed candles ending at the clock's current time. */
    private static final class ScriptedProvider implements MarketDataProvider {
        private final Clock clock;
        private final List<Integer> requestedCounts = new ArrayList<>();
        private ProviderException failure;
        private boolean corruptNewest;
        private int calls;

        private ScriptedProvider(Clock clock) {
            this.clock = clock;
        }

        @Override
        public DataSource source() {
            return DataSource.TWELVE_DATA;
        }

        @Override
        public List<RawCandle> fetchLatest(Timeframe timeframe, int count) {
            calls++;
            if (failure != null) {
                throw failure;
            }
            requestedCounts.add(count);
            long seconds = timeframe.duration().toSeconds();
            long newest = clock.instant().getEpochSecond() / seconds * seconds;
            List<RawCandle> candles = new ArrayList<>();
            for (int i = count - 1; i >= 0; i--) {
                Instant time = Instant.ofEpochSecond(newest - i * seconds);
                BigDecimal close = BigDecimal.valueOf(2600 + (time.getEpochSecond() / seconds) % 50);
                BigDecimal high = corruptNewest && i == 0 ? close.subtract(BigDecimal.TEN) : close.add(BigDecimal.ONE);
                candles.add(new RawCandle(time, close, high, close.subtract(BigDecimal.ONE), close, null));
            }
            return candles;
        }

        @Override
        public List<RawCandle> fetchRange(Timeframe timeframe, Instant from, Instant to) {
            return List.of();
        }

        @Override
        public String conventions() {
            return "scripted";
        }
    }

    private static final class MutableClock extends Clock {
        private Instant now;

        private MutableClock(Instant now) {
            this.now = now;
        }

        void advance(Duration duration) {
            now = now.plus(duration);
        }

        void set(Instant instant) {
            now = instant;
        }

        @Override
        public ZoneId getZone() {
            return ZoneId.of("UTC");
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
