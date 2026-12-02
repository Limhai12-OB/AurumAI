package com.aurumai.prediction;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/** Client of the Python ML service. All calls are bounded by a timeout and fail with {@link MlServiceException}. */
public interface MlClient {

    Health health();

    /** Asks the ML service for a prediction on the newest completed candles of {@code dataSource}. */
    Prediction predict(String dataSource);

    /** Active model information exactly as the ML service reports it. */
    JsonNode model();

    /** Strategies the backtest engine offers, with their parameters. */
    JsonNode backtestStrategies();

    /** The newest stored walk-forward model backtest for a data source, or a NOT_RUN marker. */
    JsonNode walkForwardReport(String dataSource);

    /**
     * Runs a backtest on stored candles.
     *
     * @throws MlRequestRejectedException when the engine refuses the request (bad parameters, not enough data)
     */
    JsonNode backtest(JsonNode request);

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Health(String status, String modelStatus, String activeModelVersion, String featureSchemaVersion,
            String featureSchemaStatus) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Probabilities(BigDecimal up, BigDecimal down, BigDecimal sideways) {
    }

    /**
     * @param predictionStatus OK, DEMO, STALE_DATA, INSUFFICIENT_DATA or MODEL_UNAVAILABLE. Only the
     *                         first three carry a prediction.
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record Prediction(
            String predictionStatus,
            String message,
            String prediction,
            String decision,
            List<String> decisionReasons,
            Probabilities probabilities,
            Integer predictionHorizonCandles,
            Integer predictionHorizonMinutes,
            BigDecimal referencePrice,
            BigDecimal targetThresholdReturn,
            String modelVersion,
            String modelType,
            String modelDataSource,
            String featureSchemaVersion,
            String calibrationStatus,
            String calibrationQuality,
            String evaluationVerdict,
            Instant timestamp,
            Instant dataTimestamp,
            Instant targetTimestamp) {
    }
}
