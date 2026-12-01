package com.aurumai.collection;

import com.aurumai.domain.Timeframe;
import java.time.Instant;
import java.util.List;

/** Outcome of one collection run. */
public record CollectionReport(
        String trigger,
        Instant startedAt,
        Instant finishedAt,
        List<TimeframeOutcome> timeframes) {

    public enum Result { UPDATED, SKIPPED, FAILED }

    public record TimeframeOutcome(
            Timeframe timeframe,
            Result result,
            int received,
            int inserted,
            int updated,
            int rejected,
            String message) {
    }

    public boolean hasFailures() {
        return timeframes.stream().anyMatch(t -> t.result() == Result.FAILED);
    }
}
