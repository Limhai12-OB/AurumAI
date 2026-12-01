package com.aurumai.prediction;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Once a minute: resolve predictions whose horizon has elapsed, then predict for any new candle. */
@Component
@ConditionalOnProperty(name = "aurum.market-data.scheduled-refresh-enabled", havingValue = "true", matchIfMissing = true)
public class PredictionScheduler {

    private static final Logger log = LoggerFactory.getLogger(PredictionScheduler.class);

    private final PredictionService predictions;
    private final PredictionOutcomeService outcomes;

    public PredictionScheduler(PredictionService predictions, PredictionOutcomeService outcomes) {
        this.predictions = predictions;
        this.outcomes = outcomes;
    }

    @Scheduled(initialDelay = 20_000, fixedDelay = 60_000)
    public void tick() {
        try {
            outcomes.evaluatePending();
            predictions.generateIfNewCandle();
        } catch (RuntimeException e) {
            log.error("Scheduled prediction work failed: {}", e.getMessage());
        }
    }
}
