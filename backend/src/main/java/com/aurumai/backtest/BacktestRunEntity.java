package com.aurumai.backtest;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "backtest_run")
public class BacktestRunEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "created_at", nullable = false) Instant createdAt;
    @Column(name = "data_source", nullable = false) String dataSource;
    @Column(name = "strategy_id", nullable = false) String strategyId;
    @Column(name = "strategy_name", nullable = false) String strategyName;
    @Column(nullable = false) String timeframe;
    @Column(name = "range_from", nullable = false) Instant rangeFrom;
    @Column(name = "range_to", nullable = false) Instant rangeTo;
    @Column(name = "trade_count", nullable = false) int tradeCount;
    @Column(name = "total_return_percent", nullable = false, precision = 14, scale = 4) BigDecimal totalReturnPercent;
    @Column(name = "max_drawdown_percent", nullable = false, precision = 14, scale = 4) BigDecimal maxDrawdownPercent;
    @Column(name = "win_rate", precision = 8, scale = 4) BigDecimal winRate;
    @Column(name = "profit_factor", precision = 14, scale = 4) BigDecimal profitFactor;
    @Column(name = "model_version") String modelVersion;
    @Column(name = "request_json", nullable = false, length = 8000) String requestJson;
    /** Stored in a TEXT column; no length is declared so the mapping validates on PostgreSQL and H2 alike. */
    @Column(name = "result_json", nullable = false) String resultJson;

    protected BacktestRunEntity() {
    }

    BacktestRunEntity(Instant createdAt) {
        this.createdAt = createdAt;
    }

    public Long getId() { return id; }
}
