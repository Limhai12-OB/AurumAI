package com.aurumai.prediction;

import com.aurumai.domain.Candle;
import com.aurumai.domain.DataSource;
import com.aurumai.domain.Timeframe;
import com.aurumai.persistence.CandleStore;
import java.math.BigDecimal;
import java.math.MathContext;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Evaluates stored predictions once their horizon has elapsed, using the SAME target definition
 * the model was trained with: the close of the candle {@code horizonCandles} candles after the
 * reference candle, compared against the reference price and the ATR-based threshold that were
 * recorded with the prediction. Only candles that completed after the prediction are read.
 *
 * <p>This measures whether the predicted class occurred. It is not a trade result.
 */
@Service
public class PredictionOutcomeService {

    private static final Logger log = LoggerFactory.getLogger(PredictionOutcomeService.class);
    /** Mirrors the ML label's gap tolerance: the target candle may start this many candles late. */
    static final int GAP_TOLERANCE_CANDLES = 4;
    private static final Timeframe TIMEFRAME = PredictionService.MODEL_TIMEFRAME;

    private final PredictionRecordRepository records;
    private final CandleStore candles;
    private final Clock clock;

    public PredictionOutcomeService(PredictionRecordRepository records, CandleStore candles, Clock clock) {
        this.records = records;
        this.candles = candles;
        this.clock = clock;
    }

    /** Evaluates every pending prediction whose horizon has passed. Returns how many were resolved. */
    @Transactional
    public int evaluatePending() {
        int resolved = 0;
        for (PredictionRecordEntity record : records.findByOutcomeStatusAndTargetTimestampLessThanEqual("PENDING", clock.instant())) {
            if (evaluate(record)) {
                resolved++;
            }
        }
        return resolved;
    }

    private boolean evaluate(PredictionRecordEntity record) {
        DataSource source;
        try {
            source = DataSource.valueOf(record.dataSource);
        } catch (IllegalArgumentException e) {
            return false;
        }
        Duration step = TIMEFRAME.duration();
        // Reference candle closes at marketDataTimestamp, so the following candles open from then on.
        Instant firstFutureOpen = record.marketDataTimestamp;
        Instant nominalTargetOpen = firstFutureOpen.plus(step.multipliedBy(record.horizonCandles - 1L));
        Instant latestAcceptableOpen = nominalTargetOpen.plus(step.multipliedBy(GAP_TOLERANCE_CANDLES));

        List<Candle> following = candles.findOldest(TIMEFRAME, source, record.horizonCandles, firstFutureOpen);
        List<Candle> completed = following.stream().filter(Candle::complete).toList();
        if (completed.size() < record.horizonCandles) {
            // The target candle is not stored (yet). Give up only once it is clearly never coming.
            Instant newestStored = candles.findNewest(TIMEFRAME, source).map(Candle::openTime).orElse(Instant.EPOCH);
            if (newestStored.isAfter(latestAcceptableOpen.plus(step))) {
                return close(record, "UNAVAILABLE", null, "The target candle is missing from the stored data.");
            }
            return false;
        }
        Candle target = completed.get(record.horizonCandles - 1);
        if (target.openTime().isAfter(latestAcceptableOpen)) {
            return close(record, "UNAVAILABLE", null,
                    "The forecast horizon spanned a market gap, so the original target is not defined.");
        }
        BigDecimal actualReturn = target.close().divide(record.referencePrice, MathContext.DECIMAL64).subtract(BigDecimal.ONE);
        String actual = actualReturn.compareTo(record.targetThresholdReturn) > 0 ? "UP"
                : actualReturn.compareTo(record.targetThresholdReturn.negate()) < 0 ? "DOWN" : "SIDEWAYS";
        record.actualReturn = actualReturn.setScale(8, java.math.RoundingMode.HALF_UP);
        record.outcomePrice = target.close();
        return close(record, "EVALUATED", actual, null);
    }

    private boolean close(PredictionRecordEntity record, String status, String actualClass, String note) {
        record.outcomeStatus = status;
        record.actualClass = actualClass;
        record.outcomeNote = note;
        record.evaluatedAt = clock.instant();
        records.save(record);
        log.info("Prediction {} for {} resolved: {} (predicted {}, actual {})", record.getId(),
                record.getMarketDataTimestamp(), status, record.getPredictionClass(), actualClass);
        return true;
    }
}
