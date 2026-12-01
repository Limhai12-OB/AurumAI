package com.aurumai.persistence;

import com.aurumai.domain.Candle;
import com.aurumai.domain.DataSource;
import com.aurumai.domain.Instrument;
import com.aurumai.domain.Timeframe;
import com.aurumai.validation.CandleValidator.Rejection;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Persistence operations for XAUUSD candles. All reads are scoped to a single data source. */
@Service
public class CandleStore {

    public static final String VALID = "VALID";
    private static final Instant MIN_TIME = Instant.parse("1970-01-01T00:00:00Z");
    private static final Instant MAX_TIME = Instant.parse("2999-12-31T00:00:00Z");

    public record UpsertResult(int inserted, int updated, int unchanged) {
    }

    private final CandleRepository candles;
    private final CandleRejectionRepository rejections;
    private final Clock clock;

    public CandleStore(CandleRepository candles, CandleRejectionRepository rejections, Clock clock) {
        this.candles = candles;
        this.rejections = rejections;
        this.clock = clock;
    }

    /**
     * Inserts new candles and updates existing ones whose values changed (typically the forming
     * candle). Existing rows are matched on (symbol, timeframe, source, timestamp), so re-collecting
     * the same range never creates duplicates; the unique constraint is the final safeguard.
     */
    @Transactional
    public UpsertResult upsert(Timeframe timeframe, DataSource source, List<Candle> incoming) {
        if (incoming.isEmpty()) {
            return new UpsertResult(0, 0, 0);
        }
        Instant from = incoming.get(0).openTime();
        Instant to = incoming.get(incoming.size() - 1).openTime();
        Map<Instant, CandleEntity> existing = candles
                .findBySymbolAndTimeframeAndDataSourceAndCandleTimestampBetween(
                        Instrument.XAUUSD, timeframe.id(), source.name(), from, to)
                .stream()
                .collect(Collectors.toMap(CandleEntity::getCandleTimestamp, Function.identity()));

        Instant now = clock.instant();
        List<CandleEntity> toSave = new ArrayList<>();
        int inserted = 0;
        int updated = 0;
        for (Candle candle : incoming) {
            CandleEntity entity = existing.get(candle.openTime());
            if (entity == null) {
                entity = new CandleEntity(Instrument.XAUUSD, timeframe.id(), source.name(), candle.openTime());
                entity.setCreatedAt(now);
                inserted++;
            } else if (sameValues(entity, candle)) {
                continue;
            } else {
                updated++;
            }
            entity.setOpen(candle.open());
            entity.setHigh(candle.high());
            entity.setLow(candle.low());
            entity.setClose(candle.close());
            entity.setVolume(candle.volume());
            entity.setComplete(candle.complete());
            entity.setValidationStatus(VALID);
            entity.setUpdatedAt(now);
            toSave.add(entity);
        }
        candles.saveAll(toSave);
        return new UpsertResult(inserted, updated, incoming.size() - inserted - updated);
    }

    @Transactional
    public void recordRejections(Timeframe timeframe, DataSource source, List<Rejection> rejected) {
        Instant now = clock.instant();
        rejections.saveAll(rejected.stream()
                .map(r -> new CandleRejectionEntity(Instrument.XAUUSD, timeframe.id(), source.name(), r.openTime(),
                        r.reason(), r.rawValues(), now))
                .toList());
    }

    /** The newest {@code limit} candles inside the optional range, in chronological order. */
    @Transactional(readOnly = true)
    public List<Candle> findLatest(Timeframe timeframe, DataSource source, int limit, Instant from, Instant to) {
        List<CandleEntity> newestFirst = candles.findNewest(Instrument.XAUUSD, timeframe.id(), source.name(),
                from == null ? MIN_TIME : from, to == null ? MAX_TIME : to, PageRequest.of(0, limit));
        List<Candle> result = new ArrayList<>(newestFirst.stream().map(CandleStore::toDomain).toList());
        Collections.reverse(result);
        return result;
    }

    /** The first {@code limit} candles opening at or after {@code from}, in chronological order. */
    @Transactional(readOnly = true)
    public List<Candle> findOldest(Timeframe timeframe, DataSource source, int limit, Instant from) {
        return candles.findOldest(Instrument.XAUUSD, timeframe.id(), source.name(), from, PageRequest.of(0, limit))
                .stream().map(CandleStore::toDomain).toList();
    }

    @Transactional(readOnly = true)
    public Optional<Candle> findNewest(Timeframe timeframe, DataSource source) {
        return candles.findFirstBySymbolAndTimeframeAndDataSourceOrderByCandleTimestampDesc(
                Instrument.XAUUSD, timeframe.id(), source.name()).map(CandleStore::toDomain);
    }

    @Transactional(readOnly = true)
    public long count(Timeframe timeframe, DataSource source) {
        return candles.countBySymbolAndTimeframeAndDataSource(Instrument.XAUUSD, timeframe.id(), source.name());
    }

    private static boolean sameValues(CandleEntity e, Candle c) {
        return e.getOpen().compareTo(c.open()) == 0 && e.getHigh().compareTo(c.high()) == 0
                && e.getLow().compareTo(c.low()) == 0 && e.getClose().compareTo(c.close()) == 0
                && e.isComplete() == c.complete()
                && (e.getVolume() == null ? c.volume() == null
                        : c.volume() != null && e.getVolume().compareTo(c.volume()) == 0);
    }

    private static Candle toDomain(CandleEntity e) {
        return new Candle(e.getCandleTimestamp(), e.getOpen(), e.getHigh(), e.getLow(), e.getClose(), e.getVolume(),
                e.isComplete());
    }
}
