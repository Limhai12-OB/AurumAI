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
        return ingest(timeframe, source, provider.fetchLatest(timeframe, count), reference);
    }

    /** Validates a provider batch, records rejections and stores the accepted candles. */
    private TimeframeOutcome ingest(Timeframe timeframe, DataSource source, List<RawCandle> raw, Instant reference) {
        CandleValidator.Report report = validator.validate(timeframe, raw, reference);
        if (report.inputWasUnsorted()) {
            log.warn("{} candles for {} arrived out of order and were sorted", source, timeframe.id());
        }
        if (!report.rejected().isEmpty()) {
            // Every rejection is stored; only the first few are logged so a bad batch cannot flood the log.
            report.rejected().stream().limit(5).forEach(r -> log.warn("Rejected {} candle at {}: {} [{}]",
                    timeframe.id(), r.openTime(), r.reason(), r.rawValues()));
            log.warn("{} of {} {} candles from {} were rejected (see table market_candle_rejection)",
                    report.rejected().size(), raw.size(), timeframe.id(), source);
            store.recordRejections(timeframe, source, report.rejected());
        }
        List<Candle> accepted = report.accepted();
        UpsertResult result = store.upsert(timeframe, source, accepted);
        return new TimeframeOutcome(timeframe, Result.UPDATED, raw.size(), result.inserted(), result.updated(),
                report.rejected().size(),
                raw.isEmpty() ? "Provider returned no candles" : null);
    }

    /** Outcome of a historical backfill. {@code completed} is false when it stopped early. */
    public record BackfillReport(String timeframe, Instant from, Instant to, int requests, int received,
            int inserted, int updated, int rejected, boolean completed, String message) {
    }

    /** Candles requested per provider call during a historical backfill (provider maximum is 5000). */
    private static final int BACKFILL_CHUNK_CANDLES = 4000;
    private static final int BACKFILL_MAX_REQUESTS = 80;
    private static final Duration BACKFILL_MAX_RATE_LIMIT_WAIT = Duration.ofSeconds(75);

    /**
     * Collects history for one timeframe over [from, to] in chunks, oldest first. Each chunk costs
     * one provider request; when the provider's per-minute budget is exhausted the backfill waits
     * for it to recover rather than failing. It stops early (and says so) on any other error, so a
     * partial result is never mistaken for a complete one. Gaps the provider has no data for stay
     * gaps.
     */
    public BackfillReport backfill(Timeframe timeframe, Instant from, Instant to) {
        if (!runLock.tryLock()) {
            throw new RefreshRejectedException(Reason.IN_PROGRESS, "A market data refresh is already in progress.",
                    Duration.ofSeconds(5));
        }
        DataSource source = provider.source();
        Duration chunk = timeframe.duration().multipliedBy(BACKFILL_CHUNK_CANDLES);
        int requests = 0, received = 0, inserted = 0, updated = 0, rejected = 0;
        String message = null;
        boolean completed = true;
        try {
            Instant reference = provider.referenceTime(clock.instant());
            Instant end = to.isAfter(reference) ? reference : to;
            Instant cursor = from;
            while (cursor.isBefore(end)) {
                if (requests >= BACKFILL_MAX_REQUESTS) {
                    completed = false;
                    message = "Stopped after " + requests + " requests; run again from " + cursor + " to continue.";
                    break;
                }
                Instant chunkEnd = cursor.plus(chunk).isAfter(end) ? end : cursor.plus(chunk);
                List<RawCandle> raw;
                try {
                    raw = fetchRangeWaitingForBudget(timeframe, cursor, chunkEnd);
                } catch (ProviderException e) {
                    log.warn("Backfill of {} stopped at {} [{}]: {}", timeframe.id(), cursor, e.kind(), e.getMessage());
                    completed = false;
                    message = "Stopped at " + cursor + ": " + e.getMessage();
                    break;
                }
                requests++;
                TimeframeOutcome outcome = ingest(timeframe, source, raw, reference);
                received += outcome.received();
                inserted += outcome.inserted();
                updated += outcome.updated();
                rejected += outcome.rejected();
                cursor = chunkEnd.plusSeconds(1);
            }
            log.info("Backfill {} [{} .. {}] source {}: {} requests, {} received, {} new, {} updated, {} rejected{}",
                    timeframe.id(), from, end, source, requests, received, inserted, updated, rejected,
                    completed ? "" : " (INCOMPLETE)");
            return new BackfillReport(timeframe.id(), from, end, requests, received, inserted, updated, rejected,
                    completed, message);
        } finally {
            runLock.unlock();
        }
    }

    private List<RawCandle> fetchRangeWaitingForBudget(Timeframe timeframe, Instant from, Instant to) {
        for (int attempt = 0; ; attempt++) {
            try {
                return provider.fetchRange(timeframe, from, to);
            } catch (ProviderException e) {
                Duration wait = e.retryAfter();
                boolean canWait = e.kind() == ProviderException.Kind.RATE_LIMITED && attempt < 3 && wait != null
                        && wait.compareTo(BACKFILL_MAX_RATE_LIMIT_WAIT) <= 0;
                if (!canWait) {
                    throw e;
                }
                log.info("Provider budget reached during backfill; waiting {} s", wait.toSeconds() + 1);
                try {
                    Thread.sleep(wait.toMillis() + 1000);
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    throw e;
                }
            }
        }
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
