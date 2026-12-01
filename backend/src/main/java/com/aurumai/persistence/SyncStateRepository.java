package com.aurumai.persistence;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SyncStateRepository extends JpaRepository<SyncStateEntity, Long> {

    Optional<SyncStateEntity> findBySymbolAndTimeframeAndDataSource(String symbol, String timeframe, String dataSource);

    List<SyncStateEntity> findBySymbolAndDataSource(String symbol, String dataSource);
}
