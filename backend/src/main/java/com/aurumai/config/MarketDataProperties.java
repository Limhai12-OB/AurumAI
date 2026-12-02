package com.aurumai.config;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.Duration;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/**
 * Market data configuration, bound from environment variables (see application.yml).
 * The API key is never logged; {@link #toString()} masks it.
 */
@Validated
@ConfigurationProperties(prefix = "aurum.market-data")
public record MarketDataProperties(
        @NotBlank String provider,
        String apiKey,
        /** Provider API base URL; empty selects the chosen provider's default. */
        String baseUrl,
        @NotNull Duration refreshInterval,
        boolean scheduledRefreshEnabled,
        @Min(250) @Max(5000) int backfillCandles,
        @Min(1) @Max(600) int requestsPerMinute,
        @NotNull Duration requestTimeout,
        @Min(0) @Max(5) int maxRetries,
        @NotNull Duration manualRefreshCooldown,
        List<String> corsAllowedOrigins) {

    /** The configured base URL, or {@code fallback} when none is set. */
    public String baseUrlOr(String fallback) {
        return baseUrl == null || baseUrl.isBlank() ? fallback : baseUrl.trim();
    }

    public boolean hasApiKey() {
        return apiKey != null && !apiKey.isBlank();
    }

    @Override
    public String toString() {
        return "MarketDataProperties[provider=" + provider + ", apiKey=" + (hasApiKey() ? "***" : "<none>")
                + ", baseUrl=" + baseUrl + ", refreshInterval=" + refreshInterval + "]";
    }
}
