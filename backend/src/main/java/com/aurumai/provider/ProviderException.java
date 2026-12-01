package com.aurumai.provider;

import java.time.Duration;

/** A failed provider call, classified so callers can decide whether to retry, wait or give up. */
public class ProviderException extends RuntimeException {

    public enum Kind {
        /** Missing or rejected credentials. */
        AUTHENTICATION,
        /** The key is valid but the plan does not include the requested data. */
        PLAN_RESTRICTED,
        /** Provider or local request budget exhausted. */
        RATE_LIMITED,
        /** Network failure or timeout. */
        TIMEOUT,
        /** Provider-side failure (5xx). */
        UNAVAILABLE,
        /** The provider rejected the request parameters. */
        BAD_REQUEST,
        /** The response could not be understood. */
        INVALID_RESPONSE;

        /** Transient failures are worth retrying; the rest will fail the same way again. */
        public boolean isRetryable() {
            return this == TIMEOUT || this == UNAVAILABLE;
        }

        /** Failures that will affect every further request in the same collection run. */
        public boolean abortsRun() {
            return this == AUTHENTICATION || this == PLAN_RESTRICTED || this == RATE_LIMITED;
        }
    }

    private final Kind kind;
    private final Duration retryAfter;

    public ProviderException(Kind kind, String message) {
        this(kind, message, null, null);
    }

    public ProviderException(Kind kind, String message, Duration retryAfter, Throwable cause) {
        super(message, cause);
        this.kind = kind;
        this.retryAfter = retryAfter;
    }

    public Kind kind() {
        return kind;
    }

    public Duration retryAfter() {
        return retryAfter;
    }
}
