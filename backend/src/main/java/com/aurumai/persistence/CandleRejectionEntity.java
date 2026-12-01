package com.aurumai.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/** Audit record of a provider row that failed validation and was therefore not stored. */
@Entity
@Table(name = "market_candle_rejection")
public class CandleRejectionEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 16)
    private String symbol;

    @Column(nullable = false, length = 8)
    private String timeframe;

    @Column(name = "data_source", nullable = false, length = 32)
    private String dataSource;

    @Column(name = "candle_timestamp")
    private Instant candleTimestamp;

    @Column(nullable = false)
    private String reason;

    @Column(name = "raw_values", length = 512)
    private String rawValues;

    @Column(name = "detected_at", nullable = false)
    private Instant detectedAt;

    protected CandleRejectionEntity() {
    }

    public CandleRejectionEntity(String symbol, String timeframe, String dataSource, Instant candleTimestamp,
            String reason, String rawValues, Instant detectedAt) {
        this.symbol = symbol;
        this.timeframe = timeframe;
        this.dataSource = dataSource;
        this.candleTimestamp = candleTimestamp;
        this.reason = reason;
        this.rawValues = rawValues;
        this.detectedAt = detectedAt;
    }

    public Instant getCandleTimestamp() { return candleTimestamp; }
    public String getReason() { return reason; }
}
