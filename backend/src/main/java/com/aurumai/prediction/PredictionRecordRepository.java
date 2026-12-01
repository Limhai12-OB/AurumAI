package com.aurumai.prediction;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PredictionRecordRepository extends JpaRepository<PredictionRecordEntity, Long> {

    Optional<PredictionRecordEntity> findFirstBySymbolAndDataSourceOrderByMarketDataTimestampDescCreatedAtDesc(
            String symbol, String dataSource);

    Optional<PredictionRecordEntity> findBySymbolAndTimeframeAndDataSourceAndModelVersionAndMarketDataTimestamp(
            String symbol, String timeframe, String dataSource, String modelVersion, Instant marketDataTimestamp);

    @Query("""
            select p from PredictionRecordEntity p
            where p.symbol = :symbol and p.dataSource = :source
              and (:predictionClass is null or p.predictionClass = :predictionClass)
              and (:outcomeStatus is null or p.outcomeStatus = :outcomeStatus)
              and p.marketDataTimestamp >= :from and p.marketDataTimestamp <= :to
            order by p.marketDataTimestamp desc, p.createdAt desc
            """)
    List<PredictionRecordEntity> search(@Param("symbol") String symbol, @Param("source") String source,
            @Param("predictionClass") String predictionClass, @Param("outcomeStatus") String outcomeStatus,
            @Param("from") Instant from, @Param("to") Instant to, Pageable pageable);

    List<PredictionRecordEntity> findByOutcomeStatusAndTargetTimestampLessThanEqual(String outcomeStatus, Instant time);

    long countBySymbolAndDataSource(String symbol, String dataSource);

    long countBySymbolAndDataSourceAndOutcomeStatus(String symbol, String dataSource, String outcomeStatus);

    @Query("""
            select count(p) from PredictionRecordEntity p
            where p.symbol = :symbol and p.dataSource = :source and p.outcomeStatus = 'EVALUATED'
              and p.actualClass = p.predictionClass
            """)
    long countCorrect(@Param("symbol") String symbol, @Param("source") String source);
}
