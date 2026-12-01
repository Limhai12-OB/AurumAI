package com.aurumai.collection;

import java.time.Duration;

/** A manual refresh that was refused to protect the provider budget. */
public class RefreshRejectedException extends RuntimeException {

    public enum Reason { IN_PROGRESS, COOLDOWN }

    private final Reason reason;
    private final Duration retryAfter;

    public RefreshRejectedException(Reason reason, String message, Duration retryAfter) {
        super(message);
        this.reason = reason;
        this.retryAfter = retryAfter;
    }

    public Reason reason() {
        return reason;
    }

    public Duration retryAfter() {
        return retryAfter;
    }
}
