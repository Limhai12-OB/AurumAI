package com.aurumai.provider;

import com.aurumai.provider.ProviderException.Kind;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;

/**
 * Sliding one-minute request budget shared by provider adapters. It refuses a request locally
 * rather than spending a provider credit on a certain rate-limit error.
 */
public final class RequestBudget {

    private static final Duration WINDOW = Duration.ofMinutes(1);

    private final Clock clock;
    private final int requestsPerMinute;
    private final Deque<Instant> recentRequests = new ArrayDeque<>();

    public RequestBudget(Clock clock, int requestsPerMinute) {
        this.clock = clock;
        this.requestsPerMinute = requestsPerMinute;
    }

    /** Takes a permit or throws RATE_LIMITED with the time until one is free. */
    public synchronized void acquire() {
        Duration wait = timeUntilPermit();
        if (!wait.isZero()) {
            throw new ProviderException(Kind.RATE_LIMITED,
                    "Local request budget of " + requestsPerMinute + " requests/minute reached", wait, null);
        }
        recentRequests.addLast(clock.instant());
    }

    /** How long until a permit is free; zero when one is available now. */
    public synchronized Duration timeUntilPermit() {
        Instant now = clock.instant();
        Instant windowStart = now.minus(WINDOW);
        while (!recentRequests.isEmpty() && !recentRequests.peekFirst().isAfter(windowStart)) {
            recentRequests.pollFirst();
        }
        if (recentRequests.size() < requestsPerMinute) {
            return Duration.ZERO;
        }
        return Duration.between(now, recentRequests.peekFirst().plus(WINDOW));
    }
}
