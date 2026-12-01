package com.aurumai.backtest;

import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BacktestRunRepository extends JpaRepository<BacktestRunEntity, Long> {

    List<BacktestRunEntity> findByDataSourceOrderByCreatedAtDesc(String dataSource, Pageable pageable);
}
