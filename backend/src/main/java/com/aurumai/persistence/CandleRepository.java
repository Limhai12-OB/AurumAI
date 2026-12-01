package com.aurumai.persistence;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CandleRepository extends JpaRepository<CandleEntity, Long> {

    /** Newest candles first; callers reverse to chronological order. */
    @Query("""
            select c from CandleEntity c
            where c.symbol = :symbol and c.timeframe = :timeframe and c.dataSource = :source
              and c.candleTimestamp >= :from and c.candleTimestamp <= :to
            order by c.candleTimestamp desc
            """)
    List<CandleEntity> findNewest(@Param("symbol") String symbol, @Param("timeframe") String timeframe,
            @Param("source") String source, @Param("from") Instant from, @Param("to") Instant to, Pageable pageable);

    @Query("""
            select c from CandleEntity c
            where c.symbol = :symbol and c.timeframe = :timeframe and c.dataSource = :source
              and c.candleTimestamp >= :from
            order by c.candleTimestamp asc
            """)
    List<CandleEntity> findOldest(@Param("symbol") String symbol, @Param("timeframe") String timeframe,
            @Param("source") String source, @Param("from") Instant from, Pageable pageable);

    List<CandleEntity> findBySymbolAndTimeframeAndDataSourceAndCandleTimestampBetween(
            String symbol, String timeframe, String dataSource, Instant from, Instant to);

    Optional<CandleEntity> findFirstBySymbolAndTimeframeAndDataSourceOrderByCandleTimestampDesc(
            String symbol, String timeframe, String dataSource);

    long countBySymbolAndTimeframeAndDataSource(String symbol, String timeframe, String dataSource);
}
