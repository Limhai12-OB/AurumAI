package com.aurumai.collection;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Checks once a minute which timeframes are due. The check itself is free: provider calls are
 * only made for due timeframes, and never more often than the configured refresh interval.
 * The first tick shortly after startup performs the initial backfill.
 */
@Component
@ConditionalOnProperty(name = "aurum.market-data.scheduled-refresh-enabled", havingValue = "true", matchIfMissing = true)
public class CollectionScheduler {

    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(CollectionScheduler.class);

    private final MarketDataCollectionService collectionService;

    public CollectionScheduler(MarketDataCollectionService collectionService) {
        this.collectionService = collectionService;
    }

    @Scheduled(initialDelay = 2_000, fixedDelay = 60_000)
    public void tick() {
        try {
            collectionService.collectDue();
        } catch (RuntimeException e) {
            // Typically the database being unreachable; the next tick tries again.
            log.error("Scheduled market data collection failed: {}", e.getMessage());
        }
    }
}
