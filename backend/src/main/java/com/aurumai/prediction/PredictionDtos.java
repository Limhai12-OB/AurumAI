package com.aurumai.prediction;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/** Response payloads of the predictions API. */
public final class PredictionDtos {

    private PredictionDtos() {
    }

    public record Probabilities(BigDecimal up, BigDecimal down, BigDecimal sideways) {
    }

    /** @param outcome null until the forecast horizon has elapsed and the target candle is stored */
    public record PredictionDto(
            long id,
            String symbol,
            String timeframe,
            String dataSource,
            int horizonCandles,
            int horizonMinutes,
            String predictionClass,
            String decision,
            List<String> decisionReasons,
            Probabilities probabilities,
            BigDecimal referencePrice,
            BigDecimal targetThresholdReturn,
            String modelVersion,
            String modelType,
            String featureSchemaVersion,
            String calibrationStatus,
            String calibrationQuality,
            String evaluationVerdict,
            String predictionStatus,
            Instant predictionTimestamp,
            Instant marketDataTimestamp,
            Instant targetTimestamp,
            Outcome outcome) {
    }

    /** @param status PENDING, EVALUATED or UNAVAILABLE */
    public record Outcome(String status, String actualClass, BigDecimal actualReturn, BigDecimal outcomePrice,
            Boolean correct, String note, Instant evaluatedAt) {
    }

    /**
     * @param state VALID, STALE, DEMO, NOT_GENERATED, MODEL_UNAVAILABLE, INSUFFICIENT_DATA or
     *              SERVICE_UNAVAILABLE
     * @param prediction the newest stored prediction, if any (may be shown as stale)
     */
    public record LatestResponse(String state, String message, PredictionDto prediction) {
    }

    /** Classification outcomes only; this is not a measure of trading profit. */
    public record HistorySummary(long total, long evaluated, long correct, Double hitRate, long pending) {
    }

    public record HistoryResponse(String dataSource, HistorySummary summary, int count, List<PredictionDto> predictions) {
    }

    public record Attempt(Instant at, String state, String message) {
    }

    public record StatusResponse(
            boolean mlServiceReachable,
            String modelStatus,
            String activeModelVersion,
            String featureSchemaStatus,
            boolean autoGenerate,
            String latestState,
            Attempt lastAttempt) {
    }
}
