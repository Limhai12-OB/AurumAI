package com.aurumai.api.dto;

import jakarta.validation.constraints.Pattern;

/** Optional body of POST /market/refresh. Only XAUUSD can be refreshed. */
public record RefreshRequest(
        @Pattern(regexp = "(?i)XAUUSD", message = "Only XAUUSD is supported") String symbol) {
}
