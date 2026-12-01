package com.aurumai.domain;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * A validated, normalised candle.
 *
 * @param openTime candle open time (UTC)
 * @param volume   provider volume, or null when the provider supplies none
 * @param complete false while the candle's interval is still in progress
 */
public record Candle(
        Instant openTime,
        BigDecimal open,
        BigDecimal high,
        BigDecimal low,
        BigDecimal close,
        BigDecimal volume,
        boolean complete) {
}
