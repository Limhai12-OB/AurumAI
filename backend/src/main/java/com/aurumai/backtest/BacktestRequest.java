package com.aurumai.backtest;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.Map;

/**
 * A backtest to run. Optional fields left null use the engine's defaults. Ranges here mirror the
 * engine's own limits so obviously invalid requests never leave the backend.
 */
public record BacktestRequest(
        @NotBlank @Pattern(regexp = "[a-z_]{2,32}", message = "must be a strategy id") String strategyId,
        @NotBlank String timeframe,
        @NotNull Instant from,
        @NotNull Instant to,
        @DecimalMin("100") @DecimalMax("1000000000") Double startingBalance,
        @DecimalMin("0.1") @DecimalMax("10") Double riskPercent,
        @DecimalMin("0.25") @DecimalMax("10") Double stopAtrMultiple,
        @DecimalMin("0.25") @DecimalMax("10") Double rewardRisk,
        @DecimalMin("0") @DecimalMax("20") Double spread,
        @DecimalMin("0") @DecimalMax("20") Double slippage,
        @DecimalMin("0") @DecimalMax("100") Double commissionPerLot,
        @Pattern(regexp = "both|long|short", message = "must be both, long or short") String direction,
        @Min(1) @Max(5000) Integer maxHoldingCandles,
        @Size(max = 12) Map<@Pattern(regexp = "[a-z_]{1,40}") String, @NotNull Double> parameters,
        @Pattern(regexp = "[A-Za-z0-9_.-]{1,64}", message = "is not a valid model version") String modelVersion) {
}
