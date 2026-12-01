package com.aurumai.prediction;

import com.aurumai.domain.Candle;
import com.aurumai.domain.DataSource;
import com.aurumai.domain.Instrument;
import com.aurumai.domain.Timeframe;
import com.aurumai.market.BadRequestException;
import com.aurumai.persistence.CandleStore;
import com.aurumai.prediction.PredictionDtos.Attempt;
import com.aurumai.prediction.PredictionDtos.HistoryResponse;
import com.aurumai.prediction.PredictionDtos.HistorySummary;
import com.aurumai.prediction.PredictionDtos.LatestResponse;
import com.aurumai.prediction.PredictionDtos.Outcome;
import com.aurumai.prediction.PredictionDtos.PredictionDto;
import com.aurumai.prediction.PredictionDtos.Probabilities;
import com.aurumai.prediction.PredictionDtos.StatusResponse;
import com.aurumai.provider.MarketDataProvider;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

/**
 * Application-side prediction workflow: asks the ML service for a prediction, validates what comes
 * back, stores it with its full context and reports an explicit state to the frontend. It never
 * substitutes a made-up or demo prediction when the model or the ML service is unavailable.
 */
@Service
public class PredictionService {

    private static final Logger log = LoggerFactory.getLogger(PredictionService.class);

    public static final String VALID = "VALID";
    public static final String STALE = "STALE";
    public static final String DEMO = "DEMO";
    public static final String NOT_GENERATED = "NOT_GENERATED";
    public static final String MODEL_UNAVAILABLE = "MODEL_UNAVAILABLE";
    public static final String INSUFFICIENT_DATA = "INSUFFICIENT_DATA";
    public static final String SERVICE_UNAVAILABLE = "SERVICE_UNAVAILABLE";

    static final Timeframe MODEL_TIMEFRAME = Timeframe.M15;
    private static final Set<String> CLASSES = Set.of("UP", "DOWN", "SIDEWAYS");
    private static final Set<String> DECISIONS = Set.of("UP", "DOWN", "WAIT");
    private static final Set<String> OUTCOME_STATUSES = Set.of("PENDING", "EVALUATED", "UNAVAILABLE");
    private static final BigDecimal SUM_TOLERANCE = new BigDecimal("0.001");
    private static final String REASON_SEPARATOR = " | ";
    /** After a failed automatic attempt, wait this long before asking the ML service again. */
    private static final Duration AUTO_RETRY_DELAY = Duration.ofMinutes(5);

    private final MlClient mlClient;
    private final MlProperties properties;
    private final MarketDataProvider provider;
    private final CandleStore candles;
    private final PredictionRecordRepository records;
    private final Clock clock;
    private final AtomicReference<Attempt> lastAttempt = new AtomicReference<>();

    public PredictionService(MlClient mlClient, MlProperties properties, MarketDataProvider provider,
            CandleStore candles, PredictionRecordRepository records, Clock clock) {
        this.mlClient = mlClient;
        this.properties = properties;
        this.provider = provider;
        this.candles = candles;
        this.records = records;
        this.clock = clock;
    }

    /** Generates (or returns the already stored) prediction for the newest completed 15m candle. */
    public synchronized LatestResponse generate() {
        DataSource source = provider.source();
        if (latestCompletedClose(source).isEmpty()) {
            return failed(INSUFFICIENT_DATA, "No completed 15m candles are stored yet.");
        }
        MlClient.Prediction response;
        try {
            response = mlClient.predict(source.name());
        } catch (MlServiceException e) {
            log.warn("Prediction not generated: {}", e.getMessage());
            return failed(SERVICE_UNAVAILABLE, e.getMessage());
        }
        String status = response.predictionStatus() == null ? "" : response.predictionStatus();
        switch (status) {
            case "MODEL_UNAVAILABLE":
                return failed(MODEL_UNAVAILABLE, response.message());
            case "INSUFFICIENT_DATA":
                return failed(INSUFFICIENT_DATA, response.message());
            case "OK", "DEMO", "STALE_DATA":
                break;
            default:
                return failed(SERVICE_UNAVAILABLE, "The ML service returned an unknown prediction status.");
        }
        String problem = validate(response, source);
        if (problem != null) {
            log.error("Rejected ML service response: {}", problem);
            return failed(SERVICE_UNAVAILABLE, "The ML service returned an invalid prediction (" + problem + "). It was not stored.");
        }

        PredictionRecordEntity record = records
                .findBySymbolAndTimeframeAndDataSourceAndModelVersionAndMarketDataTimestamp(Instrument.XAUUSD,
                        MODEL_TIMEFRAME.id(), source.name(), response.modelVersion(), response.dataTimestamp())
                .orElseGet(() -> store(response, source, status));
        lastAttempt.set(new Attempt(clock.instant(), record.predictionStatus, response.message()));
        return latest();
    }

    /** Scheduler hook: generates only when a candle has completed that has no prediction yet. */
    public void generateIfNewCandle() {
        if (!properties.autoGenerate()) {
            return;
        }
        DataSource source = provider.source();
        Optional<Instant> newestClose = latestCompletedClose(source);
        if (newestClose.isEmpty()) {
            return;
        }
        Optional<PredictionRecordEntity> newest = newestRecord(source);
        if (newest.isPresent() && !newest.get().getMarketDataTimestamp().isBefore(newestClose.get())) {
            return;
        }
        Attempt previous = lastAttempt.get();
        boolean failedRecently = previous != null && !isStored(previous.state())
                && Duration.between(previous.at(), clock.instant()).compareTo(AUTO_RETRY_DELAY) < 0;
        if (!failedRecently) {
            generate();
        }
    }

    public LatestResponse latest() {
        DataSource source = provider.source();
        Optional<PredictionRecordEntity> newest = newestRecord(source);
        Attempt attempt = lastAttempt.get();
        if (newest.isEmpty()) {
            if (attempt != null && !isStored(attempt.state())) {
                return new LatestResponse(attempt.state(), attempt.message(), null);
            }
            return new LatestResponse(NOT_GENERATED, "No prediction has been generated yet.", null);
        }
        PredictionRecordEntity record = newest.get();
        PredictionDto dto = toDto(record);
        boolean failedSince = attempt != null && !isStored(attempt.state()) && attempt.at().isAfter(record.getCreatedAt());
        if (failedSince) {
            // The newest attempt failed; show why, alongside the older prediction for reference.
            return new LatestResponse(attempt.state(), attempt.message(), dto);
        }
        if (DEMO.equals(record.predictionStatus)) {
            return new LatestResponse(DEMO, "Demo prediction: produced by a model trained on simulated data, "
                    + "applied to the simulated demo dataset. It carries no information about real XAUUSD.", dto);
        }
        boolean newerCandle = latestCompletedClose(source).map(close -> close.isAfter(record.marketDataTimestamp)).orElse(false);
        if (newerCandle || STALE.equals(record.predictionStatus)) {
            return new LatestResponse(STALE, newerCandle
                    ? "Newer candles have completed since this prediction was generated."
                    : "This prediction was generated from market data that was already out of date.", dto);
        }
        return new LatestResponse(VALID, "Generated from the newest completed 15m candle.", dto);
    }

    public HistoryResponse history(int limit, String predictionClass, String outcomeStatus, Instant from, Instant to) {
        String klass = normalise(predictionClass, CLASSES, "predictionClass");
        String outcome = normalise(outcomeStatus, OUTCOME_STATUSES, "outcomeStatus");
        if (from != null && to != null && !from.isBefore(to)) {
            throw new BadRequestException("'from' must be earlier than 'to'.");
        }
        String source = provider.source().name();
        List<PredictionDto> predictions = records.search(Instrument.XAUUSD, source, klass, outcome,
                        from == null ? Instant.EPOCH : from, to == null ? Instant.parse("2999-12-31T00:00:00Z") : to,
                        PageRequest.of(0, limit))
                .stream().map(PredictionService::toDto).toList();
        long total = records.countBySymbolAndDataSource(Instrument.XAUUSD, source);
        long evaluated = records.countBySymbolAndDataSourceAndOutcomeStatus(Instrument.XAUUSD, source, "EVALUATED");
        long correct = records.countCorrect(Instrument.XAUUSD, source);
        long pending = records.countBySymbolAndDataSourceAndOutcomeStatus(Instrument.XAUUSD, source, "PENDING");
        HistorySummary summary = new HistorySummary(total, evaluated, correct,
                evaluated == 0 ? null : (double) correct / evaluated, pending);
        return new HistoryResponse(source, summary, predictions.size(), predictions);
    }

    public StatusResponse status() {
        MlClient.Health health = null;
        try {
            health = mlClient.health();
        } catch (MlServiceException e) {
            log.debug("ML service health check failed: {}", e.getMessage());
        }
        return new StatusResponse(health != null,
                health == null ? "UNKNOWN" : health.modelStatus(),
                health == null ? null : health.activeModelVersion(),
                health == null ? "UNKNOWN" : health.featureSchemaStatus(),
                properties.autoGenerate(), latest().state(), lastAttempt.get());
    }

    /** Model information from the ML service, or an explicit unavailable marker. */
    public JsonNode model() {
        try {
            return mlClient.model();
        } catch (MlServiceException e) {
            return JsonNodeFactory.instance.objectNode()
                    .put("modelStatus", SERVICE_UNAVAILABLE)
                    .put("message", e.getMessage());
        }
    }

    private Optional<PredictionRecordEntity> newestRecord(DataSource source) {
        return records.findFirstBySymbolAndDataSourceOrderByMarketDataTimestampDescCreatedAtDesc(Instrument.XAUUSD, source.name());
    }

    /** Close time of the newest completed 15m candle for the active source. */
    private Optional<Instant> latestCompletedClose(DataSource source) {
        List<Candle> newest = candles.findLatest(MODEL_TIMEFRAME, source, 2, null, null);
        for (int i = newest.size() - 1; i >= 0; i--) {
            if (newest.get(i).complete()) {
                return Optional.of(newest.get(i).openTime().plus(MODEL_TIMEFRAME.duration()));
            }
        }
        return Optional.empty();
    }

    /** Application-level checks on the ML response. Returns a description of the first problem, or null. */
    private String validate(MlClient.Prediction r, DataSource source) {
        if (r.prediction() == null || !CLASSES.contains(r.prediction())) {
            return "unknown prediction class";
        }
        if (r.decision() == null || !DECISIONS.contains(r.decision())) {
            return "unknown decision";
        }
        MlClient.Probabilities p = r.probabilities();
        if (p == null || p.up() == null || p.down() == null || p.sideways() == null) {
            return "missing probabilities";
        }
        for (BigDecimal value : List.of(p.up(), p.down(), p.sideways())) {
            if (value.signum() < 0 || value.compareTo(BigDecimal.ONE) > 0) {
                return "probability outside [0, 1]";
            }
        }
        if (p.up().add(p.down()).add(p.sideways()).subtract(BigDecimal.ONE).abs().compareTo(SUM_TOLERANCE) > 0) {
            return "probabilities do not sum to 1";
        }
        if (r.modelVersion() == null || r.modelType() == null || r.featureSchemaVersion() == null
                || r.calibrationStatus() == null || r.calibrationQuality() == null || r.evaluationVerdict() == null) {
            return "missing model metadata";
        }
        if (r.dataTimestamp() == null || r.timestamp() == null || r.targetTimestamp() == null
                || r.predictionHorizonCandles() == null || r.predictionHorizonMinutes() == null) {
            return "missing timestamps or horizon";
        }
        if (r.referencePrice() == null || r.referencePrice().signum() <= 0
                || r.targetThresholdReturn() == null || r.targetThresholdReturn().signum() <= 0) {
            return "missing reference price or target threshold";
        }
        if (r.modelDataSource() == null || !r.modelDataSource().equals(source.name())) {
            return "model data source does not match the active data source";
        }
        Instant newestClose = latestCompletedClose(source).orElse(null);
        if (newestClose != null && r.dataTimestamp().isAfter(newestClose.plus(MODEL_TIMEFRAME.duration()))) {
            return "data timestamp is ahead of the stored candles";
        }
        return null;
    }

    private PredictionRecordEntity store(MlClient.Prediction r, DataSource source, String mlStatus) {
        PredictionRecordEntity e = new PredictionRecordEntity(Instrument.XAUUSD, MODEL_TIMEFRAME.id(), source.name());
        e.horizonCandles = r.predictionHorizonCandles();
        e.horizonMinutes = r.predictionHorizonMinutes();
        e.predictionTimestamp = r.timestamp();
        e.marketDataTimestamp = r.dataTimestamp();
        e.targetTimestamp = r.targetTimestamp();
        e.referencePrice = r.referencePrice();
        e.targetThresholdReturn = r.targetThresholdReturn();
        e.predictionClass = r.prediction();
        e.decision = r.decision();
        String reasons = r.decisionReasons() == null ? "" : String.join(REASON_SEPARATOR, r.decisionReasons());
        e.decisionReasons = reasons.length() > 1000 ? reasons.substring(0, 1000) : reasons;
        e.upProbability = r.probabilities().up();
        e.downProbability = r.probabilities().down();
        e.sidewaysProbability = r.probabilities().sideways();
        e.modelVersion = r.modelVersion();
        e.modelType = r.modelType();
        e.featureSchemaVersion = r.featureSchemaVersion();
        e.calibrationStatus = r.calibrationStatus();
        e.calibrationQuality = r.calibrationQuality();
        e.evaluationVerdict = r.evaluationVerdict();
        e.predictionStatus = switch (mlStatus) {
            case "DEMO" -> DEMO;
            case "STALE_DATA" -> STALE;
            default -> VALID;
        };
        e.outcomeStatus = "PENDING";
        e.createdAt = clock.instant();
        try {
            PredictionRecordEntity saved = records.save(e);
            log.info("Stored prediction {} [{}] for {} (model {}, status {})", saved.predictionClass, saved.decision,
                    saved.marketDataTimestamp, saved.modelVersion, saved.predictionStatus);
            return saved;
        } catch (DataIntegrityViolationException duplicate) {
            // Another request stored the same candle/model pair first; use that row.
            return records.findBySymbolAndTimeframeAndDataSourceAndModelVersionAndMarketDataTimestamp(Instrument.XAUUSD,
                    MODEL_TIMEFRAME.id(), source.name(), r.modelVersion(), r.dataTimestamp()).orElseThrow(() -> duplicate);
        }
    }

    private LatestResponse failed(String state, String message) {
        lastAttempt.set(new Attempt(clock.instant(), state, message));
        return latest();
    }

    private static boolean isStored(String state) {
        return VALID.equals(state) || STALE.equals(state) || DEMO.equals(state);
    }

    private static String normalise(String value, Set<String> allowed, String name) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String upper = value.trim().toUpperCase();
        if (!allowed.contains(upper)) {
            throw new BadRequestException("Invalid " + name + " '" + value + "'. Allowed: " + String.join(", ", allowed.stream().sorted().toList()));
        }
        return upper;
    }

    static PredictionDto toDto(PredictionRecordEntity e) {
        Boolean correct = "EVALUATED".equals(e.outcomeStatus) ? e.predictionClass.equals(e.actualClass) : null;
        Outcome outcome = new Outcome(e.outcomeStatus, e.actualClass, strip(e.actualReturn), strip(e.outcomePrice), correct,
                e.outcomeNote, e.evaluatedAt);
        List<String> reasons = e.decisionReasons == null || e.decisionReasons.isBlank() ? List.of()
                : Arrays.asList(e.decisionReasons.split(" \\| "));
        return new PredictionDto(e.getId(), e.symbol, e.timeframe, e.dataSource, e.horizonCandles, e.horizonMinutes,
                e.predictionClass, e.decision, reasons,
                new Probabilities(strip(e.upProbability), strip(e.downProbability), strip(e.sidewaysProbability)),
                strip(e.referencePrice), strip(e.targetThresholdReturn), e.modelVersion, e.modelType,
                e.featureSchemaVersion, e.calibrationStatus, e.calibrationQuality, e.evaluationVerdict,
                e.predictionStatus, e.predictionTimestamp, e.marketDataTimestamp, e.targetTimestamp, outcome);
    }

    private static BigDecimal strip(BigDecimal value) {
        if (value == null) {
            return null;
        }
        BigDecimal stripped = value.stripTrailingZeros();
        return stripped.scale() < 0 ? stripped.setScale(0) : stripped;
    }
}
