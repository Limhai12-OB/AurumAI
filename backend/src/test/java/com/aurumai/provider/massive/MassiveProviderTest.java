package com.aurumai.provider.massive;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.ExpectedCount.times;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.aurumai.domain.DataSource;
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
class MassiveProviderTest {

    private static final String BASE = "https://massive.test";
    private static final Instant FROM = Instant.parse("2025-01-06T00:00:00Z");
    private static final Instant TO = Instant.parse("2025-01-08T00:00:00Z");
    private static final String RANGE_URL = BASE + "/v2/aggs/ticker/C:XAUUSD/range/15/minute/"
            + FROM.toEpochMilli() + "/" + TO.toEpochMilli() + "?adjusted=true&sort=asc&limit=50000";

    private MockRestServiceServer server;
    private RestClient restClient;
    private final Clock clock = Clock.fixed(Instant.parse("2025-01-10T12:00:00Z"), ZoneOffset.UTC);

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder().defaultHeader("Authorization", "Bearer test-key");
        server = MockRestServiceServer.bindTo(builder).build();
        restClient = builder.build();
    }

    private MassiveProvider provider(int requestsPerMinute, int maxRetries) {
        return new MassiveProvider(restClient, BASE, clock, requestsPerMinute, maxRetries);
    }

    private static String page(long firstBarMs, int bars, String nextUrl) {
        StringBuilder results = new StringBuilder();
        for (int i = 0; i < bars; i++) {
            results.append(i == 0 ? "" : ",").append("{\"t\":").append(firstBarMs + i * 900_000L)
                    .append(",\"o\":2650.1,\"h\":2652.4,\"l\":2649.0,\"c\":2651.25,\"v\":1234,\"n\":1234}");
        }
        return "{\"ticker\":\"C:XAUUSD\",\"status\":\"OK\",\"resultsCount\":" + bars + ",\"results\":[" + results + "]"
                + (nextUrl == null ? "" : ",\"next_url\":\"" + nextUrl + "\"") + "}";
    }

    @Test
    void requestsTheMappedTickerAndRangeWithBearerAuthentication() {
        server.expect(requestTo(RANGE_URL))
                .andExpect(header("Authorization", "Bearer test-key"))
                .andExpect(request -> assertThat(request.getURI().toString()).doesNotContain("test-key"))
                .andRespond(withSuccess(page(FROM.toEpochMilli(), 2, null), MediaType.APPLICATION_JSON));

        List<RawCandle> candles = provider(5, 0).fetchRange(Timeframe.M15, FROM, TO);

        assertThat(provider(5, 0).source()).isEqualTo(DataSource.MASSIVE);
        assertThat(candles).hasSize(2);
        assertThat(candles.get(0).openTime()).isEqualTo(FROM);                       // t is the bar start, in ms
        assertThat(candles.get(1).openTime()).isEqualTo(FROM.plusSeconds(900));
        assertThat(candles.get(0).close()).isEqualByComparingTo("2651.25");
        assertThat(candles.get(0).volume()).isNull();                                // quote counts are not volume
        server.verify();
    }

    @Test
    void followsNextUrlOnTheConfiguredHostOnly() {
        // The provider's next_url may name another host; only its path and query are reused.
        String next = "https://api.elsewhere.example/v2/aggs/ticker/C:XAUUSD/range/15/minute/1/2?cursor=abc%3D%3D&limit=50000";
        server.expect(requestTo(RANGE_URL)).andRespond(withSuccess(page(FROM.toEpochMilli(), 3, next), MediaType.APPLICATION_JSON));
        server.expect(requestTo(BASE + "/v2/aggs/ticker/C:XAUUSD/range/15/minute/1/2?cursor=abc%3D%3D&limit=50000"))
                .andExpect(header("Authorization", "Bearer test-key"))
                .andRespond(withSuccess(page(FROM.toEpochMilli() + 3 * 900_000L, 2, null), MediaType.APPLICATION_JSON));

        List<RawCandle> candles = provider(5, 0).fetchRange(Timeframe.M15, FROM, TO);

        assertThat(candles).hasSize(5);
        assertThat(candles).extracting(RawCandle::openTime).isSorted();
        server.verify();

        assertThatThrownBy(() -> MassiveProvider.pathAndQuery("https://evil.example/steal?x=1"))
                .isInstanceOfSatisfying(ProviderException.class, e -> assertThat(e.kind()).isEqualTo(Kind.INVALID_RESPONSE));
    }

    @Test
    void fetchLatestKeepsOnlyTheNewestCandlesOfARecentWindow() {
        server.expect(requestTo(Matchers.allOf(Matchers.startsWith(BASE + "/v2/aggs/ticker/C:XAUUSD/range/1/hour/"),
                        Matchers.endsWith("/" + clock.instant().toEpochMilli() + "?adjusted=true&sort=asc&limit=50000"))))
                .andRespond(withSuccess(page(FROM.toEpochMilli(), 10, null), MediaType.APPLICATION_JSON));

        List<RawCandle> candles = provider(5, 0).fetchLatest(Timeframe.H1, 4);

        assertThat(candles).hasSize(4);
        assertThat(candles.get(3).openTime()).isEqualTo(FROM.plusSeconds(9 * 900));
        server.verify();
    }

    @Test
    void anEmptyRangeIsNotAnError() {
        server.expect(requestTo(RANGE_URL)).andRespond(withSuccess(
                "{\"ticker\":\"C:XAUUSD\",\"queryCount\":0,\"resultsCount\":0,\"status\":\"OK\"}", MediaType.APPLICATION_JSON));
        assertThat(provider(5, 0).fetchRange(Timeframe.M15, FROM, TO)).isEmpty();
    }

    @Test
    void classifiesAuthenticationPlanAndRateLimitErrorsWithoutRetrying() {
        expectError(HttpStatus.UNAUTHORIZED, "{\"status\":\"ERROR\",\"request_id\":\"x\",\"error\":\"Unknown API Key\"}", Kind.AUTHENTICATION);
        expectError(HttpStatus.FORBIDDEN, "{\"status\":\"NOT_AUTHORIZED\",\"message\":\"Your plan doesn't include this data timeframe.\"}", Kind.PLAN_RESTRICTED);
        expectError(HttpStatus.TOO_MANY_REQUESTS, "{\"status\":\"ERROR\",\"error\":\"You've exceeded the maximum requests per minute.\"}", Kind.RATE_LIMITED);
    }

    private void expectError(HttpStatus status, String body, Kind expected) {
        server.reset();
        server.expect(times(1), requestTo(RANGE_URL)).andRespond(withStatus(status).contentType(MediaType.APPLICATION_JSON).body(body));
        assertThatThrownBy(() -> provider(5, 2).fetchRange(Timeframe.M15, FROM, TO))
                .isInstanceOfSatisfying(ProviderException.class, e -> {
                    assertThat(e.kind()).isEqualTo(expected);
                    assertThat(e.getMessage()).doesNotContain("test-key");
                });
        server.verify();
    }

    @Test
    void retriesServerErrorsAndRespectsTheLocalBudget() {
        server.expect(times(1), requestTo(RANGE_URL)).andRespond(withServerError());
        server.expect(times(1), requestTo(RANGE_URL)).andRespond(withSuccess(page(FROM.toEpochMilli(), 1, null), MediaType.APPLICATION_JSON));
        MassiveProvider provider = provider(2, 1);

        assertThat(provider.fetchRange(Timeframe.M15, FROM, TO)).hasSize(1);
        server.verify();
        // Both permits of this minute are spent, so a new range is refused locally.
        assertThatThrownBy(() -> provider.fetchRange(Timeframe.M15, FROM, TO))
                .isInstanceOfSatisfying(ProviderException.class, e -> assertThat(e.kind()).isEqualTo(Kind.RATE_LIMITED));
    }

    @Test
    void leavesMalformedBarsForTheValidatorAndRejectsUnreadableResponses() {
        MassiveResponseParser parser = new MassiveResponseParser();
        RawCandle broken = parser.parse("{\"status\":\"OK\",\"resultsCount\":1,\"results\":[{\"o\":\"x\",\"h\":2,\"l\":1}]}", 200).candles().get(0);
        assertThat(broken.openTime()).isNull();
        assertThat(broken.open()).isNull();
        assertThat(broken.close()).isNull();
        // Delayed-data plans answer with status DELAYED; that is still a successful response.
        assertThat(parser.parse("{\"status\":\"DELAYED\",\"resultsCount\":1,\"results\":[{\"t\":1,\"o\":1,\"h\":2,\"l\":1,\"c\":1}]}", 200).candles()).hasSize(1);
        assertThatThrownBy(() -> parser.parse("<html>bad gateway</html>", 502))
                .isInstanceOfSatisfying(ProviderException.class, e -> assertThat(e.kind()).isEqualTo(Kind.UNAVAILABLE));
        assertThatThrownBy(() -> parser.parse("{\"status\":\"OK\"}", 200))
                .isInstanceOfSatisfying(ProviderException.class, e -> assertThat(e.kind()).isEqualTo(Kind.INVALID_RESPONSE));
    }

    @Test
    void alignsTheWindowStartToTheTimeframeGrid() {
        // 10:07:31 is not a 15-minute boundary; the request must start at 10:00:00.
        Instant unaligned = Instant.parse("2025-01-06T10:07:31Z");
        long aligned = Instant.parse("2025-01-06T10:00:00Z").toEpochMilli();
        server.expect(requestTo(BASE + "/v2/aggs/ticker/C:XAUUSD/range/15/minute/" + aligned + "/" + TO.toEpochMilli()
                        + "?adjusted=true&sort=asc&limit=50000"))
                .andRespond(withSuccess(page(aligned, 1, null), MediaType.APPLICATION_JSON));
        long alignedFourHours = Instant.parse("2025-01-06T08:00:00Z").toEpochMilli();
        server.expect(requestTo(BASE + "/v2/aggs/ticker/C:XAUUSD/range/4/hour/" + alignedFourHours + "/" + TO.toEpochMilli()
                        + "?adjusted=true&sort=asc&limit=50000"))
                .andRespond(withSuccess(page(alignedFourHours, 1, null), MediaType.APPLICATION_JSON));

        provider(5, 0).fetchRange(Timeframe.M15, unaligned, TO);
        provider(5, 0).fetchRange(Timeframe.H4, unaligned, TO);
        server.verify();
    }
}
