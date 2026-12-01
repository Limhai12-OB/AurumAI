package com.aurumai.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "market_candle")
public class CandleEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 16)
    private String symbol;

    @Column(nullable = false, length = 8)
    private String timeframe;

    @Column(name = "candle_timestamp", nullable = false)
    private Instant candleTimestamp;

    @Column(nullable = false, precision = 18, scale = 5)
    private BigDecimal open;

    @Column(nullable = false, precision = 18, scale = 5)
    private BigDecimal high;

    @Column(nullable = false, precision = 18, scale = 5)
    private BigDecimal low;

    @Column(nullable = false, precision = 18, scale = 5)
    private BigDecimal close;

    @Column(precision = 20, scale = 4)
    private BigDecimal volume;

    @Column(name = "data_source", nullable = false, length = 32)
    private String dataSource;

    @Column(nullable = false)
    private boolean complete;

    @Column(name = "validation_status", nullable = false, length = 16)
    private String validationStatus;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected CandleEntity() {
    }

    public CandleEntity(String symbol, String timeframe, String dataSource, Instant candleTimestamp) {
        this.symbol = symbol;
        this.timeframe = timeframe;
        this.dataSource = dataSource;
        this.candleTimestamp = candleTimestamp;
    }

    public Long getId() { return id; }
    public String getSymbol() { return symbol; }
    public String getTimeframe() { return timeframe; }
    public Instant getCandleTimestamp() { return candleTimestamp; }
    public BigDecimal getOpen() { return open; }
    public BigDecimal getHigh() { return high; }
    public BigDecimal getLow() { return low; }
    public BigDecimal getClose() { return close; }
    public BigDecimal getVolume() { return volume; }
    public String getDataSource() { return dataSource; }
    public boolean isComplete() { return complete; }
    public String getValidationStatus() { return validationStatus; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void setOpen(BigDecimal open) { this.open = open; }
    public void setHigh(BigDecimal high) { this.high = high; }
    public void setLow(BigDecimal low) { this.low = low; }
    public void setClose(BigDecimal close) { this.close = close; }
    public void setVolume(BigDecimal volume) { this.volume = volume; }
    public void setComplete(boolean complete) { this.complete = complete; }
    public void setValidationStatus(String validationStatus) { this.validationStatus = validationStatus; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
