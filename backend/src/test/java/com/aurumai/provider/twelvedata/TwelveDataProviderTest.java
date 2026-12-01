package com.aurumai.provider.twelvedata;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.ExpectedCount.times;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.queryParam;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.aurumai.domain.Timeframe;
import com.aurumai.provider.ProviderException;
import com.aurumai.provider.ProviderException.Kind;
import com.aurumai.provider.RawCandle;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

/** Exercises the adapter against canned responses; no network or API key is involved. */
class TwelveDataProviderTest {

    private static final String OK_BODY = """
            {"values":[{"datetime":"2026-12-01 10:00:00","open":"2650","high":"2652","low":"2649","close":"2651"}],"status":"ok"}""";

    private MockRestServiceServer server;
    private RestClient restClient;
    private final Clock clock = Clock.fixed(Instant.parse("2026-12-01T10:03:00Z"), ZoneOffset.UTC);

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder()
                .baseUrl("https://provider.test")
                .defaultHeader("Authorization", "apikey test-key");
        server = MockRestServiceServer.bindTo(builder).build();
        restClient = builder.build();
    }

    @Test
    void requestsMappedSymbolIntervalAndUtcWithHeaderAuthentication() {
        server.expect(requestTo(Matchers.startsWith("https://provider.test/time_series")))
                .andExpect(queryParam("symbol", "XAU/USD"))
                .andExpect(queryParam("interval", "15min"))
                .andExpect(queryParam("timezone", "UTC"))
                .andExpect(queryParam("order", "asc"))
                .andExpect(queryParam("outputsize", "300"))
                .andExpect(header("Authorization", "apikey test-key"))
                .andExpect(request -> assertThat(request.getURI().toString()).doesNotContain("test-key"))
                .andRespond(withSuccess(OK_BODY, MediaType.APPLICATION_JSON));

        List<RawCandle> candles = provider(8, 0).fetchLatest(Timeframe.M15, 300);

        assertThat(candles).hasSize(1);
        assertThat(candles.get(0).openTime()).isEqualTo(Instant.parse("2026-12-01T10:00:00Z"));
        server.verify();
    }

    @Test
    void retriesTransientServerErrorsThenSucceeds() {
        server.expect(times(1), requestTo(Matchers.containsString("/time_series"))).andRespond(withServerError());
        server.expect(times(1), requestTo(Matchers.containsString("/time_series")))
                .andRespond(withSuccess(OK_BODY, MediaType.APPLICATION_JSON));

        assertThat(provider(8, 1).fetchLatest(Timeframe.H1, 10)).hasSize(1);
        server.verify();
    }

    @Test
    void doesNotRetryRateLimitOrAuthenticationErrors() {
        server.expect(times(1), requestTo(Matchers.containsString("/time_series")))
                .andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS).contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":429,\"message\":\"limit reached\",\"status\":\"error\"}"));

        assertThatThrownBy(() -> provider(8, 2).fetchLatest(Timeframe.H1, 10))
                .isInstanceOfSatisfying(ProviderException.class, e -> assertThat(e.kind()).isEqualTo(Kind.RATE_LIMITED));
        server.verify();
    }

    @Test
    void localLimiterRefusesRequestsBeyondThePerMinuteBudget() {
        server.expect(times(2), requestTo(Matchers.containsString("/time_series")))
                .andRespond(withSuccess(OK_BODY, MediaType.APPLICATION_JSON));
        TwelveDataProvider provider = provider(2, 0);

        provider.fetchLatest(Timeframe.M5, 5);
        provider.fetchLatest(Timeframe.M15, 5);

        assertThatThrownBy(() -> provider.fetchLatest(Timeframe.H1, 5))
                .isInstanceOfSatisfying(ProviderException.class, e -> {
                    assertThat(e.kind()).isEqualTo(Kind.RATE_LIMITED);
                    assertThat(e.retryAfter()).isNotNull();
                });
        server.verify();
    }

    @Test
    void rangeRequestsUseStartAndEndDates() {
        server.expect(requestTo(Matchers.containsString("/time_series")))
                .andExpect(queryParam("start_date", "2026-11-01T00:00:00"))
                .andExpect(queryParam("end_date", "2026-11-02T00:00:00"))
                .andRespond(withSuccess(OK_BODY, MediaType.APPLICATION_JSON));

        provider(8, 0).fetchRange(Timeframe.D1, Instant.parse("2026-11-01T00:00:00Z"), Instant.parse("2026-11-02T00:00:00Z"));
        server.verify();
    }

    private TwelveDataProvider provider(int requestsPerMinute, int maxRetries) {
        return new TwelveDataProvider(restClient, clock, requestsPerMinute, maxRetries);
    }
}
