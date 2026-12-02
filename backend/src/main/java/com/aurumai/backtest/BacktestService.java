package com.aurumai.backtest;

import com.aurumai.domain.Timeframe;
import com.aurumai.market.BadRequestException;
import com.aurumai.market.MarketDataService;
import com.aurumai.prediction.MlClient;
import com.aurumai.provider.MarketDataProvider;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.Semaphore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Runs backtests through the ML service's engine on the candles of the active data source and
 * stores every run. The backend adds nothing to, and removes nothing from, the engine's result.
 */
@Service
public class BacktestService {

    private static final Logger log = LoggerFactory.getLogger(BacktestService.class);
    private static final Duration MAX_RANGE = Duration.ofDays(366L * 5);

    /** Summary row of a stored run. */
    public record RunSummary(long id, Instant createdAt, String dataSource, String strategyId, String strategyName,
            String timeframe, Instant from, Instant to, int tradeCount, BigDecimal totalReturnPercent,
            BigDecimal maxDrawdownPercent, BigDecimal winRate, BigDecimal profitFactor, String modelVersion) {
    }

    private final MlClient mlClient;
    private final MarketDataProvider provider;
    private final BacktestRunRepository runs;
    private final ObjectMapper mapper;
    private final Clock clock;
    /** One simulation at a time: they are CPU-bound in the ML service. */
    private final Semaphore running = new Semaphore(1);

    public BacktestService(MlClient mlClient, MarketDataProvider provider, BacktestRunRepository runs,
            ObjectMapper mapper, Clock clock) {
        this.mlClient = mlClient;
        this.provider = provider;
        this.runs = runs;
        this.mapper = mapper;
        this.clock = clock;
    }

    public JsonNode strategies() {
        return mlClient.backtestStrategies();
    }

    /** Walk-forward model backtest report for the active data source (produced by the ML CLI). */
    public JsonNode walkForward() {
        return mlClient.walkForwardReport(provider.source().name());
    }

    public JsonNode run(BacktestRequest request) {
        Timeframe timeframe = MarketDataService.parseTimeframe(request.timeframe());
        if (!request.from().isBefore(request.to())) {
            throw new BadRequestException("'from' must be earlier than 'to'.");
        }
        if (Duration.between(request.from(), request.to()).compareTo(MAX_RANGE) > 0) {
            throw new BadRequestException("The backtest range may not exceed five years.");
        }
        String dataSource = provider.source().name();
        ObjectNode payload = mapper.valueToTree(request);
        payload.remove(payload.properties().stream().filter(e -> e.getValue().isNull()).map(java.util.Map.Entry::getKey).toList());
        payload.put("timeframe", timeframe.id());
        payload.put("dataSource", dataSource);

        if (!running.tryAcquire()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Another backtest is running. Try again when it has finished.");
        }
        try {
            JsonNode result = mlClient.backtest(payload);
            BacktestRunEntity saved = store(payload, result, dataSource, timeframe);
            log.info("Backtest {} stored: {} {} on {} — {} trades, return {}%", saved.getId(), saved.strategyId,
                    saved.timeframe, dataSource, saved.tradeCount, saved.totalReturnPercent);
            return withId(result, saved.getId(), saved.createdAt);
        } finally {
            running.release();
        }
    }

    public List<RunSummary> recent(int limit) {
        return runs.findByDataSourceOrderByCreatedAtDesc(provider.source().name(), PageRequest.of(0, limit))
                .stream().map(BacktestService::summary).toList();
    }

    public JsonNode get(long id) {
        BacktestRunEntity run = runs.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No backtest run with id " + id + "."));
        try {
            return withId(mapper.readTree(run.resultJson), run.getId(), run.createdAt);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Stored backtest result " + id + " is not valid JSON", e);
        }
    }

    private BacktestRunEntity store(JsonNode payload, JsonNode result, String dataSource, Timeframe timeframe) {
        JsonNode metrics = result.path("metrics");
        BacktestRunEntity run = new BacktestRunEntity(clock.instant());
        run.dataSource = dataSource;
        run.strategyId = result.path("strategy").path("id").asText();
        run.strategyName = result.path("strategy").path("name").asText();
        run.timeframe = timeframe.id();
        run.rangeFrom = Instant.parse(result.path("data").path("actualFrom").asText().replace("+00:00", "Z"));
        run.rangeTo = Instant.parse(result.path("data").path("actualTo").asText().replace("+00:00", "Z"));
        run.tradeCount = metrics.path("tradeCount").asInt();
        run.totalReturnPercent = decimal(metrics.path("totalReturnPercent"));
        run.maxDrawdownPercent = decimal(metrics.path("maxDrawdownPercent"));
        run.winRate = metrics.path("winRate").isNumber() ? decimal(metrics.path("winRate")) : null;
        run.profitFactor = metrics.path("profitFactor").isNumber() ? decimal(metrics.path("profitFactor")) : null;
        run.modelVersion = result.path("model").path("modelVersion").asText(null);
        run.requestJson = payload.toString();
        run.resultJson = result.toString();
        return runs.save(run);
    }

    private static BigDecimal decimal(JsonNode node) {
        return BigDecimal.valueOf(node.asDouble()).setScale(4, RoundingMode.HALF_UP);
    }

    private static JsonNode withId(JsonNode result, long id, Instant createdAt) {
        ObjectNode copy = result.deepCopy();
        copy.put("id", id);
        copy.put("createdAt", createdAt.toString());
        return copy;
    }

    private static RunSummary summary(BacktestRunEntity r) {
        return new RunSummary(r.getId(), r.createdAt, r.dataSource, r.strategyId, r.strategyName, r.timeframe, r.rangeFrom,
                r.rangeTo, r.tradeCount, r.totalReturnPercent, r.maxDrawdownPercent, r.winRate, r.profitFactor, r.modelVersion);
    }
}
