package com.aurumai.provider.twelvedata;

import com.aurumai.config.MarketDataProperties;
import com.aurumai.domain.DataSource;
import com.aurumai.domain.Timeframe;
import com.aurumai.provider.MarketDataProvider;
import com.aurumai.provider.ProviderException;
import com.aurumai.provider.ProviderException.Kind;
import com.aurumai.provider.RawCandle;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriBuilder;

/**
 * Twelve Data adapter (https://twelvedata.com/docs — {@code GET /time_series}).
 *
 * <ul>
 *   <li>Internal symbol XAUUSD maps to the provider symbol {@code XAU/USD}.</li>
 *   <li>Authentication uses the {@code Authorization: apikey ...} header, so the key never appears in URLs or logs.</li>
 *   <li>Each call costs one API credit; a local sliding-window limiter keeps usage inside the per-minute budget.</li>
 *   <li>Transient failures (timeouts, 5xx) are retried with backoff; auth, plan and rate-limit errors are not.</li>
 * </ul>
 */
public class TwelveDataProvider implements MarketDataProvider {

    private static final Logger log = LoggerFactory.getLogger(TwelveDataProvider.class);
    static final String PROVIDER_SYMBOL = "XAU/USD";
    private static final int MAX_OUTPUT_SIZE = 5000;
    private static final DateTimeFormatter RANGE_FORMAT =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss").withZone(ZoneOffset.UTC);

    private static final Map<Timeframe, String> INTERVALS = Map.of(
            Timeframe.M5, "5min",
            Timeframe.M15, "15min",
            Timeframe.H1, "1h",
            Timeframe.H4, "4h",
            Timeframe.D1, "1day");

    private final RestClient restClient;
    private final Clock clock;
    private final int requestsPerMinute;
    private final int maxRetries;
    private final Deque<Instant> recentRequests = new ArrayDeque<>();
    private final TwelveDataResponseParser parser = new TwelveDataResponseParser();

    public TwelveDataProvider(MarketDataProperties properties, RestClient.Builder builder, Clock clock) {
        this.clock = clock;
        this.requestsPerMinute = properties.requestsPerMinute();
        this.maxRetries = properties.maxRetries();
        var requestFactory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(properties.requestTimeout()).build());
        requestFactory.setReadTimeout(properties.requestTimeout());
        this.restClient = builder
                .baseUrl(properties.baseUrl())
                .defaultHeader("Authorization", "apikey " + properties.apiKey())
                .requestFactory(requestFactory)
                .build();
    }

    /** Test constructor: uses the supplied (mock-bound) client as is. */
    TwelveDataProvider(RestClient restClient, Clock clock, int requestsPerMinute, int maxRetries) {
        this.restClient = restClient;
        this.clock = clock;
        this.requestsPerMinute = requestsPerMinute;
        this.maxRetries = maxRetries;
    }

    @Override
    public DataSource source() {
        return DataSource.TWELVE_DATA;
    }

    @Override
    public List<RawCandle> fetchLatest(Timeframe timeframe, int count) {
        int size = Math.max(1, Math.min(count, MAX_OUTPUT_SIZE));
        return execute(timeframe, uri -> uri.queryParam("outputsize", size));
    }

    @Override
    public List<RawCandle> fetchRange(Timeframe timeframe, Instant from, Instant to) {
        return execute(timeframe, uri -> uri
                .queryParam("start_date", RANGE_FORMAT.format(from))
                .queryParam("end_date", RANGE_FORMAT.format(to)));
    }

    @Override
    public String conventions() {
        return "Twelve Data time_series for XAU/USD, requested with timezone=UTC. Timestamps are candle open "
                + "times; the newest candle may still be forming. Daily candles carry a date only and are stored "
                + "as 00:00 UTC. Polled periodically, not streamed. The price type (bid/ask/mid) is not documented "
                + "by the provider.";
    }

    private List<RawCandle> execute(Timeframe timeframe, java.util.function.UnaryOperator<UriBuilder> params) {
        ProviderException last = null;
        for (int attempt = 0; attempt <= maxRetries; attempt++) {
            if (attempt > 0) {
                pause(Duration.ofMillis(600L * attempt));
            }
            acquirePermit();
            try {
                List<RawCandle> candles = request(timeframe, params);
                log.debug("Twelve Data returned {} {} candles", candles.size(), timeframe.id());
                return candles;
            } catch (ProviderException e) {
                last = e;
                if (!e.kind().isRetryable()) {
                    throw e;
                }
                log.warn("Twelve Data request for {} failed (attempt {}/{}): {}",
                        timeframe.id(), attempt + 1, maxRetries + 1, e.getMessage());
            }
        }
        throw last;
    }

    private List<RawCandle> request(Timeframe timeframe, java.util.function.UnaryOperator<UriBuilder> params) {
        try {
            return restClient.get()
                    .uri(uri -> params.apply(uri.path("/time_series")
                                    .queryParam("symbol", PROVIDER_SYMBOL)
                                    .queryParam("interval", INTERVALS.get(timeframe))
                                    .queryParam("timezone", "UTC")
                                    .queryParam("order", "asc"))
                            .build())
                    .exchange((request, response) -> {
                        String body = new String(response.getBody().readAllBytes(), StandardCharsets.UTF_8);
                        return parser.parse(body, response.getStatusCode().value());
                    });
        } catch (ResourceAccessException e) {
            throw new ProviderException(Kind.TIMEOUT, "Twelve Data request timed out or the network is unreachable", null, e);
        }
    }

    /** Sliding one-minute window; refuses locally instead of spending a credit on a certain 429. */
    private synchronized void acquirePermit() {
        Instant now = clock.instant();
        Instant windowStart = now.minus(Duration.ofMinutes(1));
        while (!recentRequests.isEmpty() && !recentRequests.peekFirst().isAfter(windowStart)) {
            recentRequests.pollFirst();
        }
        if (recentRequests.size() >= requestsPerMinute) {
            Duration wait = Duration.between(now, recentRequests.peekFirst().plus(Duration.ofMinutes(1)));
            throw new ProviderException(Kind.RATE_LIMITED,
                    "Local request budget of " + requestsPerMinute + " requests/minute reached", wait, null);
        }
        recentRequests.addLast(now);
    }

    private static void pause(Duration duration) {
        try {
            Thread.sleep(duration.toMillis());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ProviderException(Kind.UNAVAILABLE, "Interrupted while waiting to retry", null, e);
        }
    }
}
