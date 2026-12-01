package com.aurumai.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/** Collection bookkeeping for one timeframe of one data source. */
@Entity
@Table(name = "market_data_sync")
public class SyncStateEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 16)
    private String symbol;

    @Column(nullable = false, length = 8)
    private String timeframe;

    @Column(name = "data_source", nullable = false, length = 32)
    private String dataSource;

    @Column(name = "last_attempt_at")
    private Instant lastAttemptAt;

    @Column(name = "last_success_at")
    private Instant lastSuccessAt;

    @Column(name = "last_error_at")
    private Instant lastErrorAt;

    @Column(name = "last_error", length = 512)
    private String lastError;

    protected SyncStateEntity() {
    }

    public SyncStateEntity(String symbol, String timeframe, String dataSource) {
        this.symbol = symbol;
        this.timeframe = timeframe;
        this.dataSource = dataSource;
    }

    public String getTimeframe() { return timeframe; }
    public Instant getLastAttemptAt() { return lastAttemptAt; }
    public Instant getLastSuccessAt() { return lastSuccessAt; }
    public Instant getLastErrorAt() { return lastErrorAt; }
    public String getLastError() { return lastError; }

    public void recordSuccess(Instant at) {
        this.lastAttemptAt = at;
        this.lastSuccessAt = at;
        this.lastError = null;
        this.lastErrorAt = null;
    }

    public void recordFailure(Instant at, String error) {
        this.lastAttemptAt = at;
        this.lastErrorAt = at;
        this.lastError = error == null ? "Unknown error" : error.substring(0, Math.min(error.length(), 500));
    }
}
