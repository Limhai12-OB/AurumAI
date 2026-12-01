package com.aurumai.market;

import com.aurumai.api.dto.Dtos.CandleDto;
import com.aurumai.api.dto.Dtos.CandlesResponse;
import com.aurumai.api.dto.Dtos.OverviewResponse;
import com.aurumai.api.dto.Dtos.ProviderError;
import com.aurumai.api.dto.Dtos.RefreshResponse;
import com.aurumai.api.dto.Dtos.RefreshTimeframe;
import com.aurumai.api.dto.Dtos.StatusResponse;
import com.aurumai.api.dto.Dtos.TimeframeStatus;
import com.aurumai.collection.CollectionReport;
import com.aurumai.collection.MarketDataCollectionService;
import com.aurumai.domain.Candle;
import com.aurumai.domain.DataSource;
import com.aurumai.domain.Instrument;
import com.aurumai.domain.Timeframe;
import com.aurumai.persistence.CandleRejectionRepository;
import com.aurumai.persistence.CandleStore;
import com.aurumai.persistence.SyncStateEntity;
import com.aurumai.persistence.SyncStateRepository;
import com.aurumai.provider.MarketDataProvider;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/** Read side of the market data API: candles, overview and status, all served from stored candles. */
@Service
public class MarketDataService {

    public static final String TIMESTAMP_CONVENTION =
            "time = candle open time, epoch seconds, UTC. complete=false marks the candle still forming.";
    public static final int MAX_LIMIT = 5000;

    private final MarketDataProvider provider;
    private final CandleStore store;
    private final DataStatusService dataStatus;
    private final MarketDataCollectionService collection;
    private final SyncStateRepository syncStates;
    private final CandleRejectionRepository rejections;
    private final JdbcTemplate jdbc;

    public MarketDataService(MarketDataProvider provider, CandleStore store, DataStatusService dataStatus,
            MarketDataCollectionService collection, SyncStateRepository syncStates,
            CandleRejectionRepository rejections, JdbcTemplate jdbc) {
        this.provider = provider;
        this.store = store;
        this.dataStatus = dataStatus;
        this.collection = collection;
        this.syncStates = syncStates;
        this.rejections = rejections;
        this.jdbc = jdbc;
    }

    public static void requireSupportedSymbol(String symbol) {
        if (!Instrument.isSupported(symbol)) {
            throw new BadRequestException("Unsupported symbol '" + symbol + "'. Only XAUUSD is available.");
        }
    }

    public static Timeframe parseTimeframe(String value) {
        return Timeframe.fromId(value).orElseThrow(() -> new BadRequestException(
                "Unsupported timeframe '" + value + "'. Supported: "
                        + Arrays.stream(Timeframe.values()).map(Timeframe::id).collect(Collectors.joining(", "))));
    }

    public List<Candle> loadCandles(Timeframe timeframe, int limit, Instant from, Instant to) {
        if (from != null && to != null && !from.isBefore(to)) {
            throw new BadRequestException("'from' must be earlier than 'to'.");
        }
        return store.findLatest(timeframe, provider.source(), limit, from, to);
    }

    public CandlesResponse candles(Timeframe timeframe, int limit, Instant from, Instant to) {
        List<CandleDto> candles = loadCandles(timeframe, limit, from, to).stream().map(MarketDataService::toDto).toList();
        return new CandlesResponse(Instrument.XAUUSD, timeframe.id(), candles.size(), TIMESTAMP_CONVENTION,
                dataStatus.current(), candles);
    }

    /**
     * Latest price is the close of the newest 5-minute candle (which may still be forming).
     * Daily change compares it with the close of the previous completed daily candle.
     */
    public OverviewResponse overview() {
        DataSource source = provider.source();
        Candle latest = store.findNewest(Timeframe.M5, source).orElse(null);
        List<Candle> daily = store.findLatest(Timeframe.D1, source, 2, null, null);

        BigDecimal price = latest == null ? null : latest.close();
        Candle today = null;
        Candle previousDay = null;
        if (latest != null && !daily.isEmpty()) {
            Candle newestDaily = daily.get(daily.size() - 1);
            boolean coversLatest = !newestDaily.openTime().isAfter(latest.openTime())
                    && newestDaily.openTime().plus(Timeframe.D1.duration()).isAfter(latest.openTime());
            if (coversLatest) {
                today = newestDaily;
                previousDay = daily.size() > 1 ? daily.get(0) : null;
            } else if (newestDaily.openTime().isBefore(latest.openTime())) {
                previousDay = newestDaily;
            }
        }
        BigDecimal previousClose = previousDay == null ? null : previousDay.close();
        BigDecimal change = price == null || previousClose == null ? null : price.subtract(previousClose);
        BigDecimal changePercent = change == null ? null
                : change.multiply(BigDecimal.valueOf(100)).divide(previousClose, 4, RoundingMode.HALF_UP);

        return new OverviewResponse(Instrument.XAUUSD, Instrument.XAUUSD_DESCRIPTION,
                plain(price), latest == null ? null : latest.openTime(),
                "Close of the latest 5m candle (open time shown); polled, not streamed",
                plain(previousClose), plain(change), plain(changePercent),
                today == null ? null : plain(today.open()),
                today == null ? null : plain(today.high()),
                today == null ? null : plain(today.low()),
                dataStatus.current());
    }

    public StatusResponse status() {
        DataSource source = provider.source();
        Map<String, SyncStateEntity> states = syncStates.findBySymbolAndDataSource(Instrument.XAUUSD, source.name())
                .stream().collect(Collectors.toMap(SyncStateEntity::getTimeframe, Function.identity()));

        List<TimeframeStatus> timeframes = Arrays.stream(Timeframe.values()).map(tf -> {
            SyncStateEntity state = states.get(tf.id());
            return new TimeframeStatus(tf.id(), store.count(tf, source),
                    store.findNewest(tf, source).map(Candle::openTime).orElse(null),
                    state == null ? null : state.getLastSuccessAt(),
                    state == null ? null : state.getLastAttemptAt(),
                    state == null ? null : state.getLastError());
        }).toList();

        ProviderError error = states.values().stream()
                .filter(s -> s.getLastError() != null && s.getLastErrorAt() != null)
                .max(Comparator.comparing(SyncStateEntity::getLastErrorAt))
                .map(s -> new ProviderError(s.getLastError(), s.getLastErrorAt()))
                .orElse(null);

        return new StatusResponse(dataStatus.current(), databaseStatus(), collection.isRunning(), error,
                rejections.countBySymbolAndDataSource(Instrument.XAUUSD, source.name()), provider.conventions(),
                timeframes);
    }

    public RefreshResponse refresh() {
        CollectionReport report = collection.refreshNow();
        List<RefreshTimeframe> timeframes = report.timeframes().stream()
                .map(o -> new RefreshTimeframe(o.timeframe().id(), o.result().name(), o.received(), o.inserted(),
                        o.updated(), o.rejected(), o.message()))
                .toList();
        return new RefreshResponse(report.hasFailures() ? "COMPLETED_WITH_ERRORS" : "COMPLETED",
                report.startedAt(), report.finishedAt(), timeframes, dataStatus.current());
    }

    private String databaseStatus() {
        try {
            jdbc.queryForObject("select 1", Integer.class);
            return "UP";
        } catch (RuntimeException e) {
            return "DOWN";
        }
    }

    static CandleDto toDto(Candle c) {
        return new CandleDto(c.openTime().getEpochSecond(), plain(c.open()), plain(c.high()), plain(c.low()),
                plain(c.close()), plain(c.volume()), c.complete());
    }

    /** Drops storage padding (2650.45000 → 2650.45) without switching to scientific notation. */
    static BigDecimal plain(BigDecimal value) {
        if (value == null) {
            return null;
        }
        BigDecimal stripped = value.stripTrailingZeros();
        return stripped.scale() < 0 ? stripped.setScale(0) : stripped;
    }
}
