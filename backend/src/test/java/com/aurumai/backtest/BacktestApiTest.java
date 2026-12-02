package com.aurumai.backtest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.aurumai.prediction.MlClient;
import com.aurumai.prediction.MlRequestRejectedException;
import com.aurumai.prediction.MlServiceException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Backtests API with the engine (ML service) mocked. */
@SpringBootTest
@AutoConfigureMockMvc
class BacktestApiTest {

    private static final String REQUEST = """
            {"strategyId":"ema_cross","timeframe":"1H","from":"2024-03-01T00:00:00Z","to":"2024-09-01T00:00:00Z",
             "riskPercent":0.5,"parameters":{"fast":10,"slow":30}}""";

    private static final String ENGINE_RESULT = """
            {"strategy":{"id":"ema_cross","name":"EMA Crossover","parameters":{"fast":10.0,"slow":30.0}},
             "execution":{"riskPercent":0.5},
             "data":{"dataSource":"DEMO","isDemoData":true,"timeframe":"1h","actualFrom":"2024-03-01T00:00:00+00:00",
                     "actualTo":"2024-08-30T22:00:00+00:00","candles":3100},
             "model":null,
             "metrics":{"tradeCount":42,"totalReturnPercent":-3.21,"maxDrawdownPercent":7.5,"winRate":35.7,"profitFactor":null},
             "equityCurve":[{"time":"2024-03-01T00:00:00+00:00","equity":10000}],
             "trades":[],"warnings":["Run on the simulated demo dataset. The result says nothing about real XAUUSD."],
             "assumptions":["a"],"generatedAt":"2026-12-01T10:00:00+00:00"}""";

    @Autowired private MockMvc mvc;
    @Autowired private BacktestRunRepository runs;
    @Autowired private ObjectMapper mapper;
    @MockitoBean private MlClient mlClient;

    @BeforeEach
    void clean() {
        runs.deleteAll();
    }

    @Test
    void runsStoresAndReopensABacktest() throws Exception {
        when(mlClient.backtest(any())).thenReturn(mapper.readTree(ENGINE_RESULT));

        String body = mvc.perform(post("/api/v1/backtests").contentType(MediaType.APPLICATION_JSON).content(REQUEST))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").isNumber())
                .andExpect(jsonPath("$.metrics.tradeCount").value(42))
                .andExpect(jsonPath("$.data.isDemoData").value(true))
                .andExpect(jsonPath("$.warnings[0]", containsString("simulated")))
                .andReturn().getResponse().getContentAsString();
        long id = mapper.readTree(body).get("id").asLong();

        // The engine receives the active data source, the normalised timeframe and only the supplied fields.
        ArgumentCaptor<JsonNode> sent = ArgumentCaptor.forClass(JsonNode.class);
        verify(mlClient).backtest(sent.capture());
        assertThat(sent.getValue().get("dataSource").asText()).isEqualTo("DEMO");
        assertThat(sent.getValue().get("timeframe").asText()).isEqualTo("1h");
        assertThat(sent.getValue().get("riskPercent").asDouble()).isEqualTo(0.5);
        assertThat(sent.getValue().get("parameters").get("slow").asDouble()).isEqualTo(30);
        assertThat(sent.getValue().has("spread")).isFalse();
        assertThat(sent.getValue().has("modelVersion")).isFalse();

        mvc.perform(get("/api/v1/backtests"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].strategyName").value("EMA Crossover"))
                .andExpect(jsonPath("$[0].tradeCount").value(42))
                .andExpect(jsonPath("$[0].totalReturnPercent").value(-3.21))
                .andExpect(jsonPath("$[0].profitFactor").doesNotExist());
        mvc.perform(get("/api/v1/backtests/" + id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id))
                .andExpect(jsonPath("$.strategy.parameters.fast").value(10.0));
        mvc.perform(get("/api/v1/backtests/999999")).andExpect(status().isNotFound());
    }

    @Test
    void validatesRequestsBeforeCallingTheEngine() throws Exception {
        String[] invalid = {
                REQUEST.replace("\"riskPercent\":0.5", "\"riskPercent\":50"),
                REQUEST.replace("ema_cross", "DROP TABLE"),
                REQUEST.replace("\"1H\"", "\"2h\""),
                REQUEST.replace("2024-09-01", "2024-01-01"),
                REQUEST.replace("2024-03-01", "2010-03-01"),
                REQUEST.replace("\"parameters\":{\"fast\":10,\"slow\":30}", "\"direction\":\"sideways\""),
                "{\"strategyId\":\"ema_cross\"}",
        };
        for (String body : invalid) {
            mvc.perform(post("/api/v1/backtests").contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest());
        }
        verify(mlClient, never()).backtest(any());
        assertThat(runs.count()).isZero();
    }

    @Test
    void passesEngineRefusalsAndOutagesThroughWithoutStoringAnything() throws Exception {
        when(mlClient.backtest(any())).thenThrow(new MlRequestRejectedException(
                "Only 120 completed 1h candles are stored for DEMO in the requested range; at least 200 are needed."));
        mvc.perform(post("/api/v1/backtests").contentType(MediaType.APPLICATION_JSON).content(REQUEST))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.message", containsString("at least 200")));

        org.mockito.Mockito.reset(mlClient);
        when(mlClient.backtest(any())).thenThrow(new MlServiceException("The ML service is unavailable or did not respond in time.", null));
        when(mlClient.backtestStrategies()).thenThrow(new MlServiceException("The ML service is unavailable or did not respond in time.", null));
        mvc.perform(post("/api/v1/backtests").contentType(MediaType.APPLICATION_JSON).content(REQUEST))
                .andExpect(status().isServiceUnavailable());
        mvc.perform(get("/api/v1/backtests/strategies")).andExpect(status().isServiceUnavailable());

        assertThat(runs.count()).isZero();
    }

    @Test
    void servesTheWalkForwardReportForTheActiveDataSource() throws Exception {
        when(mlClient.walkForwardReport("DEMO")).thenReturn(mapper.readTree(
                "{\"status\":\"AVAILABLE\",\"dataSource\":\"DEMO\",\"variants\":[{\"threshold\":0.45,\"isPrimary\":true,\"verdict\":\"NO_CONSISTENT_EDGE\"}]}"));

        mvc.perform(get("/api/v1/backtests/walk-forward"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("AVAILABLE"))
                .andExpect(jsonPath("$.variants[0].verdict").value("NO_CONSISTENT_EDGE"));
        verify(mlClient).walkForwardReport("DEMO");

        org.mockito.Mockito.reset(mlClient);
        when(mlClient.walkForwardReport(any())).thenThrow(new MlServiceException("The ML service is unavailable or did not respond in time.", null));
        mvc.perform(get("/api/v1/backtests/walk-forward")).andExpect(status().isServiceUnavailable());
    }
}
