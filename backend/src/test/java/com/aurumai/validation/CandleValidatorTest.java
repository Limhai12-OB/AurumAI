package com.aurumai.validation;

import static org.assertj.core.api.Assertions.assertThat;

import com.aurumai.domain.Candle;
import com.aurumai.domain.Timeframe;
import com.aurumai.provider.RawCandle;
import com.aurumai.validation.CandleValidator.Report;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class CandleValidatorTest {

    private static final Instant NOW = Instant.parse("2026-12-01T10:07:00Z");
    private final CandleValidator validator = new CandleValidator();

    private static RawCandle candle(String time, String open, String high, String low, String close) {
        return new RawCandle(time == null ? null : Instant.parse(time), dec(open), dec(high), dec(low), dec(close), null);
    }

    private static BigDecimal dec(String value) {
        return value == null ? null : new BigDecimal(value);
    }

    private String rejectionReason(Timeframe timeframe, RawCandle candle) {
        Report report = validator.validate(timeframe, List.of(candle), NOW);
        assertThat(report.accepted()).isEmpty();
        return report.rejected().get(0).reason();
    }

    @Test
    void acceptsValidCandlesAndMarksTheFormingOneIncomplete() {
        Report report = validator.validate(Timeframe.M5, List.of(
                candle("2026-12-01T10:00:00Z", "2650", "2652", "2649", "2651"),
                candle("2026-12-01T10:05:00Z", "2651", "2653", "2650", "2652")), NOW);

        assertThat(report.rejected()).isEmpty();
        assertThat(report.accepted()).extracting(Candle::complete).containsExactly(true, false);
    }

    @Test
    void rejectsBrokenOhlcRelationships() {
        assertThat(rejectionReason(Timeframe.M5, candle("2026-12-01T10:00:00Z", "2650", "2648", "2649", "2649")))
                .contains("High is below low");
        assertThat(rejectionReason(Timeframe.M5, candle("2026-12-01T10:00:00Z", "2660", "2652", "2649", "2651")))
                .contains("Open is outside");
        assertThat(rejectionReason(Timeframe.M5, candle("2026-12-01T10:00:00Z", "2650", "2652", "2649", "2640")))
                .contains("Close is outside");
    }

    @Test
    void rejectsMissingNonPositiveAndFutureValues() {
        assertThat(rejectionReason(Timeframe.M5, candle(null, "1", "2", "1", "1"))).contains("timestamp");
        assertThat(rejectionReason(Timeframe.M5, candle("2026-12-01T10:00:00Z", null, "2", "1", "1"))).contains("OHLC");
        assertThat(rejectionReason(Timeframe.M5, candle("2026-12-01T10:00:00Z", "0", "2", "0", "1"))).contains("Non-positive");
        assertThat(rejectionReason(Timeframe.M5, candle("2026-12-01T11:00:00Z", "1", "2", "1", "1"))).contains("future");
    }

    @Test
    void rejectsNegativeVolume() {
        RawCandle candle = new RawCandle(Instant.parse("2026-12-01T10:00:00Z"), dec("1"), dec("2"), dec("1"), dec("1"), dec("-5"));
        assertThat(rejectionReason(Timeframe.M5, candle)).contains("Negative volume");
    }

    @Test
    void enforcesTimeframeBoundaries() {
        assertThat(rejectionReason(Timeframe.M15, candle("2026-12-01T10:05:00Z", "1", "2", "1", "1"))).contains("15m boundary");
        assertThat(rejectionReason(Timeframe.H1, candle("2026-12-01T09:30:00Z", "1", "2", "1", "1"))).contains("1h boundary");
        assertThat(rejectionReason(Timeframe.D1, candle("2026-11-30T05:30:00Z", "1", "2", "1", "1"))).contains("1d boundary");
        // A provider may anchor daily candles to its own session start, e.g. 22:00 UTC.
        assertThat(CandleValidator.isAligned(Timeframe.D1, Instant.parse("2026-11-30T22:00:00Z"))).isTrue();
        assertThat(CandleValidator.isAligned(Timeframe.H4, Instant.parse("2026-12-01T08:00:00Z"))).isTrue();
        assertThat(CandleValidator.isAligned(Timeframe.H4, Instant.parse("2026-12-01T08:30:00Z"))).isFalse();
    }

    @Test
    void rejectsDuplicatesAndSortsUnorderedInputWithoutInventingCandles() {
        Report report = validator.validate(Timeframe.M5, List.of(
                candle("2026-12-01T10:00:00Z", "2651", "2653", "2650", "2652"),
                candle("2026-12-01T09:50:00Z", "2650", "2652", "2649", "2651"),
                candle("2026-12-01T10:00:00Z", "2651", "2654", "2650", "2653")), NOW);

        assertThat(report.inputWasUnsorted()).isTrue();
        assertThat(report.rejected()).hasSize(1);
        assertThat(report.rejected().get(0).reason()).contains("Duplicate");
        // 09:55 is missing from the input and stays missing: gaps are never filled.
        assertThat(report.accepted()).extracting(Candle::openTime).containsExactly(
                Instant.parse("2026-12-01T09:50:00Z"), Instant.parse("2026-12-01T10:00:00Z"));
    }
}
