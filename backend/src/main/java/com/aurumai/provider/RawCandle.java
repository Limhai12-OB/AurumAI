package com.aurumai.provider;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * A candle exactly as parsed from a provider response, before validation.
 * Any field may be null when the provider omitted it or it could not be parsed.
 */
public record RawCandle(
        Instant openTime,
        BigDecimal open,
        BigDecimal high,
        BigDecimal low,
        BigDecimal close,
        BigDecimal volume) {
}
