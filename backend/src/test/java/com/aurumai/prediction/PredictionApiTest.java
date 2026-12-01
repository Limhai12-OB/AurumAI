package com.aurumai.prediction;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.aurumai.collection.MarketDataCollectionService;
import com.aurumai.domain.Candle;
import com.aurumai.domain.DataSource;
import com.aurumai.domain.Timeframe;
import com.aurumai.persistence.CandleStore;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.math.MathContext;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Predictions API against the demo dataset with the ML service mocked. */
@SpringBootTest
@AutoConfigureMockMvc
class PredictionApiTest {

    /** Close of the newest completed demo 15m candle. */
    private static final Instant NEWEST_CLOSE = Instant.parse("2025-01-16T17:30:00Z");

    @Autowired private MockMvc mvc;
    @Autowired private MarketDataCollectionService collection;
    @Autowired private PredictionRecordRepository records;
    @Autowired private PredictionService service;
    @Autowired private PredictionOutcomeService outcomes;
    @Autowired private CandleStore candles;
    @MockitoBean private MlClient mlClient;

    @BeforeEach
    void setUp() {
        collection.collectDue();
        records.deleteAll();
        // Clear the in-memory "last attempt" by recording a neutral state through a fresh generate later.
    }

    private static MlClient.Prediction prediction(String status, Instant dataTimestamp, String up, String down, String sideways) {
        return new MlClient.Prediction(status, "message", "SIDEWAYS", "WAIT", List.of("No skill demonstrated.", "Top class is SIDEWAYS."),
                new MlClient.Probabilities(new BigDecimal(up), new BigDecimal(down), new BigDecimal(sideways)),
                12, 180, new BigDecimal("2650.45"), new BigDecimal("0.0021"), "xgb-test", "xgboost", "DEMO", "v1",
                "CALIBRATED_SIGMOID", "ACCEPTABLE", "NO_SKILL_DEMONSTRATED", Instant.parse("2026-12-01T10:00:00Z"),
                dataTimestamp, dataTimestamp.plusSeconds(180 * 60));
    }

    @Test
    void generatesStoresAndServesADemoPredictionWithoutDuplicating() throws Exception {
        when(mlClient.predict("DEMO")).thenReturn(prediction("DEMO", NEWEST_CLOSE, "0.31", "0.29", "0.40"));

        mvc.perform(post("/api/v1/predictions/generate"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.state").value("DEMO"))
                .andExpect(jsonPath("$.prediction.predictionClass").value("SIDEWAYS"))
                .andExpect(jsonPath("$.prediction.decision").value("WAIT"))
                .andExpect(jsonPath("$.prediction.decisionReasons", hasSize(2)))
                .andExpect(jsonPath("$.prediction.probabilities.sideways").value(0.4))
                .andExpect(jsonPath("$.prediction.horizonCandles").value(12))
                .andExpect(jsonPath("$.prediction.horizonMinutes").value(180))
                .andExpect(jsonPath("$.prediction.modelVersion").value("xgb-test"))
                .andExpect(jsonPath("$.prediction.calibrationStatus").value("CALIBRATED_SIGMOID"))
                .andExpect(jsonPath("$.prediction.marketDataTimestamp").value("2025-01-16T17:30:00Z"))
                .andExpect(jsonPath("$.prediction.targetTimestamp").value("2025-01-16T20:30:00Z"))
                .andExpect(jsonPath("$.prediction.outcome.status").value("PENDING"));

        mvc.perform(post("/api/v1/predictions/generate")).andExpect(status().isOk());
        assertThat(records.count()).isEqualTo(1);

        mvc.perform(get("/api/v1/predictions/latest"))
                .andExpect(jsonPath("$.state").value("DEMO"))
                .andExpect(jsonPath("$.message", containsString("simulated")));
        mvc.perform(get("/api/v1/predictions/history"))
                .andExpect(jsonPath("$.count").value(1))
                .andExpect(jsonPath("$.summary.total").value(1))
                .andExpect(jsonPath("$.summary.pending").value(1))
                .andExpect(jsonPath("$.summary.hitRate", nullValue()));
    }

    @Test
    void reportsUnavailableStatesExplicitlyAndStoresNothing() throws Exception {
        when(mlClient.predict(anyString())).thenThrow(new MlServiceException("The ML service is unavailable or did not respond in time.", null));
        mvc.perform(post("/api/v1/predictions/generate"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.state").value("SERVICE_UNAVAILABLE"))
                .andExpect(jsonPath("$.prediction", nullValue()));

        org.mockito.Mockito.reset(mlClient);
        when(mlClient.predict(anyString())).thenReturn(new MlClient.Prediction("MODEL_UNAVAILABLE", "No model has been promoted.",
                null, null, List.of(), null, null, null, null, null, null, null, null, null, null, null, null, null, null, null));
        mvc.perform(post("/api/v1/predictions/generate"))
                .andExpect(jsonPath("$.state").value("MODEL_UNAVAILABLE"))
                .andExpect(jsonPath("$.message").value("No model has been promoted."))
                .andExpect(jsonPath("$.prediction", nullValue()));

        org.mockito.Mockito.reset(mlClient);
        when(mlClient.predict(anyString())).thenReturn(new MlClient.Prediction("INSUFFICIENT_DATA", "More candles are needed.",
                null, null, List.of(), null, null, null, null, null, null, null, null, null, null, null, null, null, null, null));
        mvc.perform(post("/api/v1/predictions/generate")).andExpect(jsonPath("$.state").value("INSUFFICIENT_DATA"));

        assertThat(records.count()).isZero();
    }

    @Test
    void rejectsInvalidMlResponsesInsteadOfStoringThem() throws Exception {
        when(mlClient.predict("DEMO")).thenReturn(prediction("DEMO", NEWEST_CLOSE, "0.60", "0.30", "0.40"));   // sums to 1.3
        mvc.perform(post("/api/v1/predictions/generate"))
                .andExpect(jsonPath("$.state").value("SERVICE_UNAVAILABLE"))
                .andExpect(jsonPath("$.message", containsString("do not sum to 1")));

        when(mlClient.predict("DEMO")).thenReturn(prediction("DEMO", NEWEST_CLOSE.plusSeconds(86_400), "0.3", "0.3", "0.4"));
        mvc.perform(post("/api/v1/predictions/generate"))
                .andExpect(jsonPath("$.message", containsString("ahead of the stored candles")));

        assertThat(records.count()).isZero();
    }

    @Test
    void automaticGenerationIsDisabledByConfigurationInTests() {
        service.generateIfNewCandle();
        verify(mlClient, never()).predict(anyString());
    }

    @Test
    void evaluatesOutcomesWithTheOriginalTargetDefinition() throws Exception {
        // A prediction made at 10:00 on a past trading day: its 12-candle horizon is fully stored.
        Instant decisionTime = Instant.parse("2025-01-15T10:00:00Z");
        List<Candle> around = candles.findLatest(Timeframe.M15, DataSource.DEMO, 1000, decisionTime.minusSeconds(900),
                decisionTime.plusSeconds(4 * 3600));
        Candle reference = around.get(0);                      // opens 09:45, closes at the decision time
        Candle target = around.get(12);                        // the 12th candle after the reference
        assertThat(reference.openTime()).isEqualTo(decisionTime.minusSeconds(900));
        assertThat(target.openTime()).isEqualTo(Instant.parse("2025-01-15T12:45:00Z"));
        BigDecimal actualReturn = target.close().divide(reference.close(), MathContext.DECIMAL64).subtract(BigDecimal.ONE);

        // Threshold just below the realised move, so the true class is directional.
        BigDecimal threshold = actualReturn.abs().multiply(new BigDecimal("0.5")).max(new BigDecimal("0.00000100"));
        String expected = actualReturn.signum() > 0 ? "UP" : "DOWN";
        MlClient.Prediction response = new MlClient.Prediction("DEMO", "m", expected, "WAIT", List.of("r"),
                new MlClient.Probabilities(new BigDecimal("0.4"), new BigDecimal("0.3"), new BigDecimal("0.3")),
                12, 180, reference.close(), threshold, "xgb-test", "xgboost", "DEMO", "v1", "UNCALIBRATED", "POOR",
                "NO_SKILL_DEMONSTRATED", Instant.parse("2026-12-01T10:00:00Z"), decisionTime, decisionTime.plusSeconds(180 * 60));
        when(mlClient.predict("DEMO")).thenReturn(response);
        service.generate();

        assertThat(outcomes.evaluatePending()).isEqualTo(1);

        String json = mvc.perform(get("/api/v1/predictions/history").param("outcomeStatus", "evaluated"))
                .andExpect(jsonPath("$.count").value(1))
                .andExpect(jsonPath("$.predictions[0].outcome.status").value("EVALUATED"))
                .andExpect(jsonPath("$.predictions[0].outcome.actualClass").value(expected))
                .andExpect(jsonPath("$.predictions[0].outcome.correct").value(true))
                .andExpect(jsonPath("$.summary.evaluated").value(1))
                .andExpect(jsonPath("$.summary.correct").value(1))
                .andExpect(jsonPath("$.summary.hitRate").value(1.0))
                .andReturn().getResponse().getContentAsString();
        BigDecimal stored = new ObjectMapper().readTree(json).at("/predictions/0/outcome/outcomePrice").decimalValue();
        assertThat(stored).isEqualByComparingTo(target.close());

        // Already evaluated predictions are not evaluated again.
        assertThat(outcomes.evaluatePending()).isZero();
    }

    @Test
    void leavesOutcomePendingWhileTheTargetCandleDoesNotExist() {
        when(mlClient.predict("DEMO")).thenReturn(prediction("DEMO", NEWEST_CLOSE, "0.31", "0.29", "0.40"));
        service.generate();

        assertThat(outcomes.evaluatePending()).isZero();
        assertThat(records.findAll()).singleElement().satisfies(r -> assertThat(r.getOutcomeStatus()).isEqualTo("PENDING"));
    }

    @Test
    void historyValidatesFiltersAndModelEndpointDegradesExplicitly() throws Exception {
        mvc.perform(get("/api/v1/predictions/history").param("predictionClass", "sideways")).andExpect(status().isOk());
        mvc.perform(get("/api/v1/predictions/history").param("predictionClass", "BUY")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/predictions/history").param("limit", "0")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/predictions/history").param("from", "2025-02-01T00:00:00Z").param("to", "2025-01-01T00:00:00Z"))
                .andExpect(status().isBadRequest());

        when(mlClient.model()).thenThrow(new MlServiceException("The ML service is unavailable or did not respond in time.", null));
        when(mlClient.health()).thenThrow(new MlServiceException("down", null));
        mvc.perform(get("/api/v1/predictions/model"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.modelStatus").value("SERVICE_UNAVAILABLE"));
        mvc.perform(get("/api/v1/predictions/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mlServiceReachable").value(false))
                .andExpect(jsonPath("$.modelStatus").value("UNKNOWN"))
                .andExpect(jsonPath("$.autoGenerate").value(false));
    }
}
