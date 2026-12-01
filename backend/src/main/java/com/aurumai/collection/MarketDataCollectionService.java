package com.aurumai.collection;

import com.aurumai.collection.CollectionReport.Result;
import com.aurumai.collection.CollectionReport.TimeframeOutcome;
import com.aurumai.collection.RefreshRejectedException.Reason;
import com.aurumai.config.MarketDataProperties;
import com.aurumai.domain.Candle;
import com.aurumai.domain.DataSource;
import com.aurumai.domain.Instrument;
import com.aurumai.domain.Timeframe;
import com.aurumai.persistence.CandleStore;
import com.aurumai.persistence.CandleStore.UpsertResult;
import com.aurumai.persistence.SyncStateEntity;
import com.aurumai.persistence.SyncStateRepository;
import com.aurumai.provider.MarketDataProvider;
import com.aurumai.provider.ProviderException;
import com.aurumai.provider.RawCandle;
import com.aurumai.validation.CandleValidator;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Collects candles from the active provider: backfills history on first run, then fetches only
 * what is new. Every batch is validated before it is stored, and runs never overlap.
 *
 * <p>Request budget: one provider call per timeframe per run. A timeframe is only refreshed by the
 * scheduler once a new candle of that timeframe has started since its last successful sync, so the
 * five timeframes cost roughly 415 calls on a full trading day.
 */
@Service
public class MarketDataCollectionService {

    private static final Logger log = LoggerFactory.getLogger(MarketDataCollectionService.class);
    /** Extra candles requested on incremental updates so the previously forming candle is re-read. */
    private static final int OVERLAP_CANDLES = 3;

    private final MarketDataProvider provider;
    private final CandleValidator validator;
    private final CandleStore store;
    private final SyncStateRepository syncStates;
    private final MarketDataProperties properties;
    private final Clock clock;

    private final ReentrantLock runLock = new ReentrantLock();
    private final AtomicReference<Instant> lastManualRefresh = new AtomicReference<>();
    private final AtomicReference<CollectionReport> lastReport = new AtomicReference<>();

    public MarketDataCollectionService(MarketDataProvider provider, CandleValidator validator, CandleStore store,
            SyncStateRepository syncStates, MarketDataProperties properties, Clock clock) {
        this.provider = provider;
        this.validator = validator;
        this.store = store;
        this.syncStates = syncStates;
        this.properties = properties;
        this.clock = clock;
    }

    public boolean isRunning() {
        return runLock.isLocked();
    }

    public Optional<CollectionReport> lastReport() {
        return Optional.ofNullable(lastReport.get());
    }

    /** Scheduler entry point: refreshes only the timeframes that are due. Returns empty if a run is active. */
    public Optional<CollectionReport> collectDue() {
        if (!runLock.tryLock()) {
            return Optional.empty();
        }
        try {
            return Optional.of(run("scheduled", false));
        } finally {
            runLock.unlock();
        }
    }

    /**
     * Manual refresh of every timeframe. Refused while another run is active or within the
     * cooldown, so the endpoint cannot be used to drain the provider quota.
     */
    public CollectionReport refreshNow() {
        Instant now = clock.instant();
        Instant previous = lastManualRefresh.get();
        Duration cooldown = properties.manualRefreshCooldown();
        if (previous != null && Duration.between(previous, now).compareTo(cooldown) < 0) {
            Duration wait = cooldown.minus(Duration.between(previous, now));
            throw new RefreshRejectedException(Reason.COOLDOWN,
                    "A manual refresh ran recently. Try again in " + Math.max(1, wait.toSeconds()) + " seconds.", wait);
        }
        if (!runLock.tryLock()) {
            throw new RefreshRejectedException(Reason.IN_PROGRESS, "A market data refresh is already in progress.",
                    Duration.ofSeconds(5));
        }
        try {
            lastManualRefresh.set(now);
            return run("manual", true);
        } finally {
            runLock.unlock();
        }
    }

    private CollectionReport run(String trigger, boolean force) {
        Instant startedAt = clock.instant();
        DataSource source = provider.source();
        List<TimeframeOutcome> outcomes = new ArrayList<>();
        String abortReason = null;

        for (Timeframe timeframe : Timeframe.values()) {
            if (abortReason != null) {
                outcomes.add(new TimeframeOutcome(timeframe, Result.SKIPPED, 0, 0, 0, 0, abortReason));
                continue;
            }
            SyncStateEntity state = syncStates
                    .findBySymbolAndTimeframeAndDataSource(Instrument.XAUUSD, timeframe.id(), source.name())
                    .orElseGet(() -> new SyncStateEntity(Instrument.XAUUSD, timeframe.id(), source.name()));
            long stored = store.count(timeframe, source);
            String skip = force ? null : skipReason(timeframe, state, stored, startedAt);
            if (skip != null) {
                outcomes.add(new TimeframeOutcome(timeframe, Result.SKIPPED, 0, 0, 0, 0, skip));
                continue;
            }
            try {
                outcomes.add(collect(timeframe, source, stored));
                state.recordSuccess(clock.instant());
            } catch (ProviderException e) {
                log.warn("Collection failed for {} [{}]: {}", timeframe.id(), e.kind(), e.getMessage());
                state.recordFailure(clock.instant(), e.kind() + ": " + e.getMessage());
                outcomes.add(new TimeframeOutcome(timeframe, Result.FAILED, 0, 0, 0, 0, e.getMessage()));
                if (e.kind().abortsRun()) {
                    abortReason = "Skipped after " + e.kind() + " error on " + timeframe.id();
                }
            } catch (RuntimeException e) {
                log.error("Unexpected failure collecting {}", timeframe.id(), e);
                state.recordFailure(clock.instant(), "Internal error: " + e.getClass().getSimpleName());
                outcomes.add(new TimeframeOutcome(timeframe, Result.FAILED, 0, 0, 0, 0,
                        "Internal error while storing candles"));
            }
            syncStates.save(state);
        }

        CollectionReport report = new CollectionReport(trigger, startedAt, clock.instant(), List.copyOf(outcomes));
        if (outcomes.stream().anyMatch(o -> o.result() != Result.SKIPPED)) {
            lastReport.set(report);
            log.info("Collection run ({}, source {}): {}", trigger, source, summarise(outcomes));
        }
        return report;
    }

    private TimeframeOutcome collect(Timeframe timeframe, DataSource source, long stored) {
        Instant reference = provider.referenceTime(clock.instant());
        int count = requestSize(timeframe, source, stored, reference);
        List<RawCandle> raw = provider.fetchLatest(timeframe, count);

        CandleValidator.Report report = validator.validate(timeframe, raw, reference);
        if (report.inputWasUnsorted()) {
            log.warn("{} candles for {} arrived out of order and were sorted", source, timeframe.id());
        }
        if (!report.rejected().isEmpty()) {
            report.rejected().forEach(r -> log.warn("Rejected {} candle at {}: {} [{}]",
                    timeframe.id(), r.openTime(), r.reason(), r.rawValues()));
            store.recordRejections(timeframe, source, report.rejected());
        }
        List<Candle> accepted = report.accepted();
        UpsertResult result = store.upsert(timeframe, source, accepted);
        return new TimeframeOutcome(timeframe, Result.UPDATED, raw.size(), result.inserted(), result.updated(),
                report.rejected().size(),
                raw.isEmpty() ? "Provider returned no candles" : null);
    }

    /** Full backfill until enough history exists; afterwards only the candles since the newest stored one. */
    private int requestSize(Timeframe timeframe, DataSource source, long stored, Instant reference) {
        int backfill = properties.backfillCandles();
        if (stored < backfill / 2) {
            return backfill;
        }
        return store.findNewest(timeframe, source)
                .map(newest -> {
                    long missing = Duration.between(newest.openTime(), reference).toSeconds()
                            / timeframe.duration().toSeconds();
                    return (int) Math.min(backfill, Math.max(0, missing) + OVERLAP_CANDLES);
                })
                .orElse(backfill);
    }

    private String skipReason(Timeframe timeframe, SyncStateEntity state, long stored, Instant now) {
        if (provider.source().isDemo()) {
            return stored > 0 ? "Demo dataset is static" : null;
        }
        // Never call the provider for a timeframe more often than the refresh interval, whether the
        // previous attempt succeeded or failed.
        Instant lastAttempt = state.getLastAttemptAt();
        if (lastAttempt != null && Duration.between(lastAttempt, now).compareTo(properties.refreshInterval()) < 0) {
            return "Attempted recently";
        }
        Instant lastSuccess = state.getLastSuccessAt();
        if (lastSuccess == null || stored == 0) {
            return null;
        }
        if (!MarketCalendar.isOpen(now)) {
            return "Market closed";
        }
        long seconds = timeframe.duration().toSeconds();
        boolean newCandleStarted = now.getEpochSecond() / seconds > lastSuccess.getEpochSecond() / seconds;
        return newCandleStarted ? null : "No new " + timeframe.id() + " candle yet";
    }

    private static String summarise(List<TimeframeOutcome> outcomes) {
        StringBuilder text = new StringBuilder();
        for (TimeframeOutcome o : outcomes) {
            if (!text.isEmpty()) {
                text.append("; ");
            }
            text.append(o.timeframe().id()).append(' ').append(o.result());
            if (o.result() == Result.UPDATED) {
                text.append(" (+").append(o.inserted()).append(" new, ").append(o.updated()).append(" updated, ")
                        .append(o.rejected()).append(" rejected)");
            }
        }
        return text.toString();
    }
}
