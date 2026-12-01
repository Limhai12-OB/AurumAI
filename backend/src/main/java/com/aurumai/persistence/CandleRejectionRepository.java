package com.aurumai.persistence;

import org.springframework.data.jpa.repository.JpaRepository;

public interface CandleRejectionRepository extends JpaRepository<CandleRejectionEntity, Long> {

    long countBySymbolAndDataSource(String symbol, String dataSource);
}
