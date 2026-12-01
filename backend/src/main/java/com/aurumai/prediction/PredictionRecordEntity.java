package com.aurumai.prediction;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "prediction_record")
public class PredictionRecordEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false) String symbol;
    @Column(nullable = false) String timeframe;
    @Column(name = "data_source", nullable = false) String dataSource;
    @Column(name = "horizon_candles", nullable = false) int horizonCandles;
    @Column(name = "horizon_minutes", nullable = false) int horizonMinutes;
    @Column(name = "prediction_timestamp", nullable = false) Instant predictionTimestamp;
    @Column(name = "market_data_timestamp", nullable = false) Instant marketDataTimestamp;
    @Column(name = "target_timestamp", nullable = false) Instant targetTimestamp;
    @Column(name = "reference_price", nullable = false, precision = 18, scale = 5) BigDecimal referencePrice;
    @Column(name = "target_threshold_return", nullable = false, precision = 12, scale = 8) BigDecimal targetThresholdReturn;
    @Column(name = "prediction_class", nullable = false) String predictionClass;
    @Column(nullable = false) String decision;
    @Column(name = "decision_reasons", length = 1000) String decisionReasons;
    @Column(name = "up_probability", nullable = false, precision = 9, scale = 8) BigDecimal upProbability;
    @Column(name = "down_probability", nullable = false, precision = 9, scale = 8) BigDecimal downProbability;
    @Column(name = "sideways_probability", nullable = false, precision = 9, scale = 8) BigDecimal sidewaysProbability;
    @Column(name = "model_version", nullable = false) String modelVersion;
    @Column(name = "model_type", nullable = false) String modelType;
    @Column(name = "feature_schema_version", nullable = false) String featureSchemaVersion;
    @Column(name = "calibration_status", nullable = false) String calibrationStatus;
    @Column(name = "calibration_quality", nullable = false) String calibrationQuality;
    @Column(name = "evaluation_verdict", nullable = false) String evaluationVerdict;
    @Column(name = "prediction_status", nullable = false) String predictionStatus;
    @Column(name = "outcome_status", nullable = false) String outcomeStatus;
    @Column(name = "actual_class") String actualClass;
    @Column(name = "actual_return", precision = 12, scale = 8) BigDecimal actualReturn;
    @Column(name = "outcome_price", precision = 18, scale = 5) BigDecimal outcomePrice;
    @Column(name = "outcome_note") String outcomeNote;
    @Column(name = "evaluated_at") Instant evaluatedAt;
    @Column(name = "created_at", nullable = false) Instant createdAt;

    protected PredictionRecordEntity() {
    }

    PredictionRecordEntity(String symbol, String timeframe, String dataSource) {
        this.symbol = symbol;
        this.timeframe = timeframe;
        this.dataSource = dataSource;
    }

    public Long getId() { return id; }
    public String getOutcomeStatus() { return outcomeStatus; }
    public String getPredictionClass() { return predictionClass; }
    public String getActualClass() { return actualClass; }
    public Instant getMarketDataTimestamp() { return marketDataTimestamp; }
    public String getModelVersion() { return modelVersion; }
    public String getPredictionStatus() { return predictionStatus; }
    public Instant getCreatedAt() { return createdAt; }
}
