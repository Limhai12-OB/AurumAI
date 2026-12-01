package com.aurumai.provider.twelvedata;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.aurumai.provider.ProviderException;
import com.aurumai.provider.ProviderException.Kind;
import com.aurumai.provider.RawCandle;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class TwelveDataResponseParserTest {

    private final TwelveDataResponseParser parser = new TwelveDataResponseParser();

    @Test
    void parsesIntradayCandlesWithoutVolume() {
        String body = """
                {"meta":{"symbol":"XAU/USD","interval":"4h","type":"Precious Metal"},
                 "values":[
                   {"datetime":"2026-12-01 08:00:00","open":"2650.10","high":"2655.40","low":"2648.00","close":"2653.25"},
                   {"datetime":"2026-12-01 12:00:00","open":"2653.25","high":"2654.00","low":"2649.90","close":"2651.00"}],
                 "status":"ok"}""";

        List<RawCandle> candles = parser.parse(body, 200);

        assertThat(candles).hasSize(2);
        assertThat(candles.get(0).openTime()).isEqualTo(Instant.parse("2026-12-01T08:00:00Z"));
        assertThat(candles.get(0).open()).isEqualByComparingTo("2650.10");
        assertThat(candles.get(0).high()).isEqualByComparingTo("2655.40");
        assertThat(candles.get(0).volume()).isNull();
        assertThat(candles.get(1).close()).isEqualByComparingTo("2651.00");
    }

    @Test
    void parsesDailyCandlesAsMidnightUtcAndKeepsVolumeWhenPresent() {
        String body = """
                {"values":[{"datetime":"2026-11-30","open":"1","high":"2","low":"0.5","close":"1.5","volume":"1200"}],"status":"ok"}""";

        RawCandle candle = parser.parse(body, 200).get(0);

        assertThat(candle.openTime()).isEqualTo(Instant.parse("2026-11-30T00:00:00Z"));
        assertThat(candle.volume()).isEqualByComparingTo("1200");
    }

    @Test
    void leavesUnparseableFieldsNullForTheValidatorToReject() {
        String body = """
                {"values":[{"datetime":"not-a-date","open":"abc","high":"2","low":"1","close":null}],"status":"ok"}""";

        RawCandle candle = parser.parse(body, 200).get(0);

        assertThat(candle.openTime()).isNull();
        assertThat(candle.open()).isNull();
        assertThat(candle.close()).isNull();
        assertThat(candle.high()).isEqualByComparingTo("2");
    }

    @Test
    void classifiesErrorBodiesEvenWhenHttpStatusIs200() {
        assertKind("{\"code\":429,\"message\":\"You have run out of API credits\",\"status\":\"error\"}", 200, Kind.RATE_LIMITED);
        assertKind("{\"code\":401,\"message\":\"**apikey** parameter is incorrect\",\"status\":\"error\"}", 401, Kind.AUTHENTICATION);
        assertKind("{\"code\":403,\"message\":\"upgrade required\",\"status\":\"error\"}", 403, Kind.PLAN_RESTRICTED);
        assertKind("{\"code\":400,\"message\":\"Invalid interval\",\"status\":\"error\"}", 400, Kind.BAD_REQUEST);
        assertKind("{\"code\":500,\"message\":\"boom\",\"status\":\"error\"}", 500, Kind.UNAVAILABLE);
    }

    @Test
    void rejectsMalformedResponses() {
        assertKind("<html>gateway</html>", 502, Kind.UNAVAILABLE);
        assertKind("{\"status\":\"ok\"}", 200, Kind.INVALID_RESPONSE);
        assertKind("", 200, Kind.INVALID_RESPONSE);
    }

    private void assertKind(String body, int status, Kind expected) {
        assertThatThrownBy(() -> parser.parse(body, status))
                .isInstanceOfSatisfying(ProviderException.class, e -> assertThat(e.kind()).isEqualTo(expected));
    }
}
