package com.aurumai.validation;

import com.aurumai.domain.Candle;
import com.aurumai.domain.Timeframe;
import com.aurumai.provider.RawCandle;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * Validates and normalises provider candles before they are stored.
 *
 * <p>Invalid rows are rejected with a reason — never repaired, and never replaced with invented
 * values. Accepted rows are returned in chronological order with their completeness flag set.
 */
@Component
public class CandleValidator {

    /** Tolerance for provider clocks running slightly ahead of ours. */
    private static final Duration FUTURE_TOLERANCE = Duration.ofMinutes(2);

    public record Rejection(Instant openTime, String reason, String rawValues) {
    }

    public record Report(List<Candle> accepted, List<Rejection> rejected, boolean inputWasUnsorted) {
    }

    public Report validate(Timeframe timeframe, List<RawCandle> raw, Instant referenceTime) {
        List<Candle> accepted = new ArrayList<>(raw.size());
        List<Rejection> rejected = new ArrayList<>();
        Set<Instant> seen = new HashSet<>();
        boolean unsorted = false;
        Instant previous = null;

        for (RawCandle candle : raw) {
            String reason = firstProblem(timeframe, candle, referenceTime);
            if (reason == null && !seen.add(candle.openTime())) {
                reason = "Duplicate timestamp in provider response";
            }
            if (reason != null) {
                rejected.add(new Rejection(candle.openTime(), reason, describe(candle)));
                continue;
            }
            if (previous != null && candle.openTime().isBefore(previous)) {
                unsorted = true;
            }
            previous = candle.openTime();
            accepted.add(new Candle(candle.openTime(), candle.open(), candle.high(), candle.low(), candle.close(),
                    candle.volume(), timeframe.isComplete(candle.openTime(), referenceTime)));
        }
        accepted.sort(Comparator.comparing(Candle::openTime));
        return new Report(List.copyOf(accepted), List.copyOf(rejected), unsorted);
    }

    private static String firstProblem(Timeframe timeframe, RawCandle c, Instant referenceTime) {
        if (c.openTime() == null) {
            return "Missing or unparseable timestamp";
        }
        if (c.open() == null || c.high() == null || c.low() == null || c.close() == null) {
            return "Missing or unparseable OHLC value";
        }
        if (c.open().signum() <= 0 || c.high().signum() <= 0 || c.low().signum() <= 0 || c.close().signum() <= 0) {
            return "Non-positive price";
        }
        if (c.high().compareTo(c.low()) < 0) {
            return "High is below low";
        }
        if (outside(c.open(), c.low(), c.high())) {
            return "Open is outside the high/low range";
        }
        if (outside(c.close(), c.low(), c.high())) {
            return "Close is outside the high/low range";
        }
        if (c.volume() != null && c.volume().signum() < 0) {
            return "Negative volume";
        }
        if (c.openTime().isAfter(referenceTime.plus(FUTURE_TOLERANCE))) {
            return "Timestamp is in the future";
        }
        if (!isAligned(timeframe, c.openTime())) {
            return "Timestamp is not on a " + timeframe.id() + " boundary";
        }
        return null;
    }

    /**
     * Boundary rules. Intraday candles up to one hour must sit on exact UTC multiples of their
     * duration. Four-hour and daily candles must sit on a whole hour: where a provider anchors its
     * sessions (00:00 UTC, 22:00 UTC, New York midnight, …) is provider-defined and is kept as
     * delivered rather than second-guessed.
     */
    static boolean isAligned(Timeframe timeframe, Instant openTime) {
        long epoch = openTime.getEpochSecond();
        if (openTime.getNano() != 0) {
            return false;
        }
        return switch (timeframe) {
            case M5, M15, H1 -> epoch % timeframe.duration().toSeconds() == 0;
            case H4, D1 -> epoch % 3600 == 0;
        };
    }

    private static boolean outside(BigDecimal value, BigDecimal low, BigDecimal high) {
        return value.compareTo(low) < 0 || value.compareTo(high) > 0;
    }

    private static String describe(RawCandle c) {
        return "o=" + c.open() + " h=" + c.high() + " l=" + c.low() + " c=" + c.close() + " v=" + c.volume();
    }
}
