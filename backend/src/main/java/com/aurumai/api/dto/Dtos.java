package com.aurumai.api.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/** Response payloads of the market data API. */
public final class Dtos {

    private Dtos() {
    }

    /**
     * Where the data comes from and how fresh it is.
     *
     * @param status   CONNECTED, DELAYED, UPDATING, STALE, UNAVAILABLE or DEMO
     * @param mode     LIVE (provider data, polled) or DEMO (simulated)
     * @param ageSeconds seconds since the last successful collection; null if there has been none
     * @param marketOpen approximate trading-week status; null in demo mode
     */
    public record DataStatus(
            String status,
            String mode,
            String provider,
            String source,
            Instant lastSuccessfulUpdate,
            Instant latestCandleTime,
            Long ageSeconds,
            Boolean marketOpen,
            long refreshIntervalSeconds,
            String message) {
    }

    /** @param time candle open time as epoch seconds (UTC) */
    public record CandleDto(
            long time,
            BigDecimal open,
            BigDecimal high,
            BigDecimal low,
            BigDecimal close,
            BigDecimal volume,
            boolean complete) {
    }

    public record CandlesResponse(
            String symbol,
            String timeframe,
            int count,
            String timestampConvention,
            DataStatus data,
            List<CandleDto> candles) {
    }

    /** Every numeric field is null when it cannot be derived from stored candles. */
    public record OverviewResponse(
            String symbol,
            String description,
            BigDecimal price,
            Instant priceTimestamp,
            String priceBasis,
            BigDecimal previousClose,
            BigDecimal change,
            BigDecimal changePercent,
            BigDecimal dayOpen,
            BigDecimal dayHigh,
            BigDecimal dayLow,
            DataStatus data) {
    }

    /** @param status OK, INSUFFICIENT_DATA or UNAVAILABLE */
    public record IndicatorValue(Double value, String status, String detail) {
    }

    /**
     * @param times  candle open times (epoch seconds) that every series is aligned to
     * @param series indicator series; entries are null during warm-up, and a whole series is null
     *               when the indicator cannot be calculated at all
     */
    public record IndicatorsResponse(
            String symbol,
            String timeframe,
            int count,
            boolean latestCandleComplete,
            DataStatus data,
            long[] times,
            Map<String, Double[]> series,
            Map<String, IndicatorValue> latest) {
    }

    public record TimeframeStatus(
            String timeframe,
            long candles,
            Instant latestCandleTime,
            Instant lastSuccessAt,
            Instant lastAttemptAt,
            String lastError) {
    }

    public record ProviderError(String message, Instant at) {
    }

    public record StatusResponse(
            DataStatus data,
            String database,
            boolean refreshInProgress,
            ProviderError providerError,
            long rejectedCandles,
            String conventions,
            List<TimeframeStatus> timeframes) {
    }

    public record RefreshTimeframe(
            String timeframe,
            String result,
            int received,
            int inserted,
            int updated,
            int rejected,
            String message) {
    }

    /** @param outcome COMPLETED or COMPLETED_WITH_ERRORS */
    public record RefreshResponse(
            String outcome,
            Instant startedAt,
            Instant finishedAt,
            List<RefreshTimeframe> timeframes,
            DataStatus data) {
    }

    public record ApiError(int status, String error, String message, Instant timestamp, String path) {
    }
}
