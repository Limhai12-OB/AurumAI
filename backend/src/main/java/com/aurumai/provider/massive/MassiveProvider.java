package com.aurumai.provider.massive;

import com.aurumai.config.MarketDataProperties;
import com.aurumai.domain.DataSource;
import com.aurumai.domain.Timeframe;
import com.aurumai.provider.MarketDataProvider;
import com.aurumai.provider.ProviderException;
import com.aurumai.provider.ProviderException.Kind;
import com.aurumai.provider.RawCandle;
import com.aurumai.provider.RequestBudget;
import java.net.URI;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

/**
 * Massive (formerly Polygon.io) adapter —
 * {@code GET /v2/aggs/ticker/{ticker}/range/{multiplier}/{timespan}/{from}/{to}}.
 *
 * <ul>
 *   <li>Internal symbol XAUUSD maps to the provider ticker {@code C:XAUUSD}.</li>
 *   <li>Authentication uses {@code Authorization: Bearer ...}; the key never appears in URLs or logs.</li>
 *   <li>A range may be returned in several pages ({@code next_url}); they are followed on the
 *       configured host only, each as one request against the per-minute budget.</li>
 *   <li>The API has no "latest N candles" call, so {@link #fetchLatest} requests a recent window
 *       and keeps the newest candles.</li>
 *   <li>On the Currencies Basic plan data arrives at end-of-day, so the newest candles are about a
 *       day old. That suits training and backtesting; it does not suit live predictions.</li>
 * </ul>
 */
public class MassiveProvider implements MarketDataProvider {

    private static final Logger log = LoggerFactory.getLogger(MassiveProvider.class);
    public static final String DEFAULT_BASE_URL = "https://api.massive.com";
    static final String PROVIDER_TICKER = "C:XAUUSD";
    /** Base aggregates the provider may scan per request (its documented maximum). */
    private static final int PAGE_LIMIT = 50_000;
    private static final int MAX_PAGES = 40;
    /**
     * Furthest back a "latest candles" request reaches. The Currencies Basic plan covers two years
     * of history; deeper history on larger plans is collected with the explicit backfill instead.
     */
    private static final Duration MAX_LATEST_WINDOW = Duration.ofDays(725);
    private static final Duration MAX_BUDGET_WAIT = Duration.ofSeconds(65);

    /** Internal timeframe → provider multiplier and timespan. */
    private static final Map<Timeframe, String> RANGES = Map.of(
            Timeframe.M5, "5/minute",
            Timeframe.M15, "15/minute",
            Timeframe.H1, "1/hour",
            Timeframe.H4, "4/hour",
            Timeframe.D1, "1/day");

    private final RestClient restClient;
    private final String baseUrl;
    private final Clock clock;
    private final RequestBudget budget;
    private final int maxRetries;
    private final MassiveResponseParser parser = new MassiveResponseParser();

    public MassiveProvider(MarketDataProperties properties, RestClient.Builder builder, Clock clock) {
        this.clock = clock;
        this.budget = new RequestBudget(clock, properties.requestsPerMinute());
        this.maxRetries = properties.maxRetries();
        var requestFactory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(properties.requestTimeout()).build());
        requestFactory.setReadTimeout(properties.requestTimeout());
        this.baseUrl = properties.baseUrlOr(DEFAULT_BASE_URL).replaceAll("/+$", "");
        this.restClient = builder
                .defaultHeader("Authorization", "Bearer " + properties.apiKey())
                .requestFactory(requestFactory)
                .build();
    }

    /** Test constructor: uses the supplied (mock-bound) client as is. */
    MassiveProvider(RestClient restClient, String baseUrl, Clock clock, int requestsPerMinute, int maxRetries) {
        this.restClient = restClient;
        this.baseUrl = baseUrl;
        this.clock = clock;
        this.budget = new RequestBudget(clock, requestsPerMinute);
        this.maxRetries = maxRetries;
    }

    @Override
    public DataSource source() {
        return DataSource.MASSIVE;
    }

    @Override
    public List<RawCandle> fetchLatest(Timeframe timeframe, int count) {
        Instant now = clock.instant();
        // Calendar time for `count` candles, widened for weekends and the plan's end-of-day delay.
        Duration window = timeframe.duration().multipliedBy(count).multipliedBy(8).dividedBy(5).plusDays(4);
        if (window.compareTo(MAX_LATEST_WINDOW) > 0) {
            window = MAX_LATEST_WINDOW;
        }
        List<RawCandle> candles = fetchRange(timeframe, now.minus(window), now);
        return candles.size() <= count ? candles : List.copyOf(candles.subList(candles.size() - count, candles.size()));
    }

    @Override
    public List<RawCandle> fetchRange(Timeframe timeframe, Instant from, Instant to) {
        // The provider anchors multi-minute and multi-hour bars to the start of the requested window
        // (observed with a real key: a window starting at :19 yields 15-minute bars at :19, :34, …).
        // Starting the window on a UTC multiple of the timeframe makes every bar land on the grid.
        long step = timeframe.duration().toMillis();
        long alignedFrom = Math.floorDiv(from.toEpochMilli(), step) * step;
        String path = "/v2/aggs/ticker/" + PROVIDER_TICKER + "/range/" + RANGES.get(timeframe) + "/"
                + alignedFrom + "/" + to.toEpochMilli() + "?adjusted=true&sort=asc&limit=" + PAGE_LIMIT;
        List<RawCandle> all = new ArrayList<>();
        for (int page = 0; path != null; page++) {
            if (page >= MAX_PAGES) {
                throw new ProviderException(Kind.INVALID_RESPONSE,
                        "Massive returned more than " + MAX_PAGES + " pages for one range; request a shorter range");
            }
            if (page > 0) {
                awaitBudget();
            }
            MassiveResponseParser.Page result = requestWithRetry(timeframe, path);
            all.addAll(result.candles());
            path = result.nextUrl() == null ? null : pathAndQuery(result.nextUrl());
        }
        log.debug("Massive returned {} {} candles", all.size(), timeframe.id());
        return all;
    }

    @Override
    public String conventions() {
        return "Massive (Polygon.io) forex aggregates for C:XAUUSD. Timestamps are candle open times in UTC. "
                + "Bars are built from bid/ask quotes; intervals without quotes have no bar. Volume is not used "
                + "(the provider's figure is a quote count). On the Currencies Basic plan data is delivered at "
                + "end-of-day, so the newest candles are about a day old. Polled, not streamed.";
    }

    private MassiveResponseParser.Page requestWithRetry(Timeframe timeframe, String pathAndQuery) {
        ProviderException last = null;
        for (int attempt = 0; attempt <= maxRetries; attempt++) {
            if (attempt > 0) {
                pause(Duration.ofMillis(600L * attempt));
            }
            budget.acquire();
            try {
                return restClient.get()
                        .uri(URI.create(baseUrl + pathAndQuery))   // already encoded; must not be re-encoded
                        .exchange((request, response) -> parser.parse(
                                new String(response.getBody().readAllBytes(), StandardCharsets.UTF_8),
                                response.getStatusCode().value()));
            } catch (ResourceAccessException e) {
                last = new ProviderException(Kind.TIMEOUT, "Massive request timed out or the network is unreachable", null, e);
            } catch (ProviderException e) {
                if (!e.kind().isRetryable()) {
                    throw e;
                }
                last = e;
            }
            log.warn("Massive request for {} failed (attempt {}/{}): {}", timeframe.id(), attempt + 1, maxRetries + 1,
                    last.getMessage());
        }
        throw last;
    }

    /**
     * Keeps only the path and query of a {@code next_url}, so follow-up pages always go to the
     * configured host and the Authorization header is never sent anywhere else.
     */
    static String pathAndQuery(String nextUrl) {
        URI uri = URI.create(nextUrl);
        if (uri.getRawPath() == null || !uri.getRawPath().startsWith("/v2/aggs/")) {
            throw new ProviderException(Kind.INVALID_RESPONSE, "Massive returned an unexpected next_url");
        }
        return uri.getRawQuery() == null ? uri.getRawPath() : uri.getRawPath() + "?" + uri.getRawQuery();
    }

    /** Between pages of one range, wait for the per-minute budget instead of abandoning the range. */
    private void awaitBudget() {
        Duration wait = budget.timeUntilPermit();
        if (wait.isZero()) {
            return;
        }
        if (wait.compareTo(MAX_BUDGET_WAIT) > 0) {
            throw new ProviderException(Kind.RATE_LIMITED, "Request budget exhausted while paging", wait, null);
        }
        pause(wait.plusMillis(250));
    }

    private static void pause(Duration duration) {
        try {
            Thread.sleep(duration.toMillis());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ProviderException(Kind.UNAVAILABLE, "Interrupted while waiting", null, e);
        }
    }
}
