package com.aurumai.api;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.greaterThan;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.lessThan;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.aurumai.collection.MarketDataCollectionService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** End-to-end API tests on the demo provider: collection → validation → storage → REST. */
@SpringBootTest
@AutoConfigureMockMvc
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class MarketApiTest {

    @Autowired private MockMvc mvc;
    @Autowired private MarketDataCollectionService collection;

    @BeforeEach
    void ensureCollected() {
        collection.collectDue();
    }

    @Test
    void candlesAreChronologicalWithMetadata() throws Exception {
        mvc.perform(get("/api/v1/market/candles").param("symbol", "XAUUSD").param("timeframe", "15m").param("limit", "50"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.symbol").value("XAUUSD"))
                .andExpect(jsonPath("$.timeframe").value("15m"))
                .andExpect(jsonPath("$.count").value(50))
                .andExpect(jsonPath("$.candles", hasSize(50)))
                .andExpect(jsonPath("$.timestampConvention", containsString("UTC")))
                .andExpect(jsonPath("$.data.mode").value("DEMO"))
                .andExpect(jsonPath("$.data.status").value("DEMO"))
                .andExpect(jsonPath("$.candles[0].open").isNumber())
                .andExpect(jsonPath("$.candles[49].complete").value(true))
                .andExpect(result -> {
                    var root = new com.fasterxml.jackson.databind.ObjectMapper().readTree(result.getResponse().getContentAsString());
                    long previous = 0;
                    for (var candle : root.get("candles")) {
                        long time = candle.get("time").asLong();
                        org.assertj.core.api.Assertions.assertThat(time).isGreaterThan(previous);
                        org.assertj.core.api.Assertions.assertThat(time % 900).isZero();
                        previous = time;
                    }
                });
    }

    @Test
    void candlesAcceptDateRangeAndUppercaseTimeframe() throws Exception {
        mvc.perform(get("/api/v1/market/candles").param("timeframe", "1D")
                        .param("from", "2025-01-06T00:00:00Z").param("to", "2025-01-10T00:00:00Z"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.timeframe").value("1d"))
                .andExpect(jsonPath("$.count").value(5));
    }

    @Test
    void rejectsInvalidParameters() throws Exception {
        mvc.perform(get("/api/v1/market/candles").param("timeframe", "2h"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.message", containsString("Unsupported timeframe")));
        mvc.perform(get("/api/v1/market/candles"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.message", containsString("timeframe")));
        mvc.perform(get("/api/v1/market/candles").param("timeframe", "1h").param("symbol", "EURUSD"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.message", containsString("Only XAUUSD")));
        mvc.perform(get("/api/v1/market/candles").param("timeframe", "1h").param("limit", "0"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/market/candles").param("timeframe", "1h").param("limit", "999999"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/market/candles").param("timeframe", "1h").param("from", "yesterday"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/market/candles").param("timeframe", "1h")
                        .param("from", "2025-01-10T00:00:00Z").param("to", "2025-01-06T00:00:00Z"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void overviewIsDerivedFromStoredCandles() throws Exception {
        mvc.perform(get("/api/v1/market/overview"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.symbol").value("XAUUSD"))
                .andExpect(jsonPath("$.price").value(2650.45))
                .andExpect(jsonPath("$.previousClose").isNumber())
                .andExpect(jsonPath("$.changePercent").isNumber())
                .andExpect(jsonPath("$.dayHigh").isNumber())
                .andExpect(jsonPath("$.priceTimestamp", notNullValue()))
                .andExpect(jsonPath("$.data.provider", containsString("Demo")));
    }

    @Test
    void indicatorsAreAlignedAndReportUnavailableValues() throws Exception {
        mvc.perform(get("/api/v1/market/indicators").param("timeframe", "1h").param("limit", "200"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.count").value(200))
                .andExpect(jsonPath("$.times", hasSize(200)))
                .andExpect(jsonPath("$.series.ema200", hasSize(200)))
                .andExpect(jsonPath("$.series.ema200[0]").isNumber())
                .andExpect(jsonPath("$.latest.rsi14.status").value("OK"))
                .andExpect(jsonPath("$.latest.rsi14.value", greaterThan(0.0)))
                .andExpect(jsonPath("$.latest.rsi14.value", lessThan(100.0)))
                .andExpect(jsonPath("$.latest.vwap.status").value("OK"));

        // Daily candles: session VWAP is not applicable and is reported as such, not estimated.
        mvc.perform(get("/api/v1/market/indicators").param("timeframe", "1d").param("limit", "100"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.series.vwap", nullValue()))
                .andExpect(jsonPath("$.latest.vwap.value", nullValue()))
                .andExpect(jsonPath("$.latest.vwap.status").value("UNAVAILABLE"));
    }

    @Test
    void statusReportsModeDatabaseAndTimeframes() throws Exception {
        mvc.perform(get("/api/v1/market/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("DEMO"))
                .andExpect(jsonPath("$.database").value("UP"))
                .andExpect(jsonPath("$.refreshInProgress").value(false))
                .andExpect(jsonPath("$.providerError", nullValue()))
                .andExpect(jsonPath("$.timeframes", hasSize(5)))
                .andExpect(jsonPath("$.timeframes[0].candles", greaterThan(0)));
    }

    @Test
    @Order(Integer.MAX_VALUE)
    void refreshRunsOnceThenEnforcesCooldown() throws Exception {
        mvc.perform(post("/api/v1/market/refresh").contentType(MediaType.APPLICATION_JSON).content("{\"symbol\":\"XAUUSD\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.outcome").value("COMPLETED"))
                .andExpect(jsonPath("$.timeframes", hasSize(5)));

        mvc.perform(post("/api/v1/market/refresh"))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"));

        mvc.perform(post("/api/v1/market/refresh").contentType(MediaType.APPLICATION_JSON).content("{\"symbol\":\"EURUSD\"}"))
                .andExpect(status().isBadRequest());
    }
}
