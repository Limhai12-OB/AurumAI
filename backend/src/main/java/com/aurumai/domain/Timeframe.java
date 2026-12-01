package com.aurumai.domain;

import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Optional;

/** Timeframes supported by AurumAI. {@link #id()} is the identifier used in the API and database. */
public enum Timeframe {
    M5("5m", Duration.ofMinutes(5)),
    M15("15m", Duration.ofMinutes(15)),
    H1("1h", Duration.ofHours(1)),
    H4("4h", Duration.ofHours(4)),
    D1("1d", Duration.ofDays(1));

    private final String id;
    private final Duration duration;

    Timeframe(String id, Duration duration) {
        this.id = id;
        this.duration = duration;
    }

    public String id() {
        return id;
    }

    public Duration duration() {
        return duration;
    }

    public boolean isIntraday() {
        return this != D1;
    }

    /** A candle is complete once its interval has fully elapsed at the reference time. */
    public boolean isComplete(Instant openTime, Instant referenceTime) {
        return !openTime.plus(duration).isAfter(referenceTime);
    }

    /** Case-insensitive lookup, so both "1d" and "1D" are accepted. */
    public static Optional<Timeframe> fromId(String value) {
        if (value == null) {
            return Optional.empty();
        }
        return Arrays.stream(values()).filter(t -> t.id.equalsIgnoreCase(value.trim())).findFirst();
    }
}
