package com.aurumai.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import com.aurumai.domain.Candle;
import com.aurumai.domain.DataSource;
import com.aurumai.domain.Timeframe;
import com.aurumai.persistence.CandleStore.UpsertResult;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/** Runs against the Flyway-migrated schema (H2 in PostgreSQL mode). */
@SpringBootTest
class CandleStoreTest {

    private static final Instant T0 = Instant.parse("2026-12-01T10:00:00Z");

    @Autowired
    private CandleStore store;

    @Autowired
    private CandleRepository repository;

    @BeforeEach
    void clean() {
        repository.deleteAll();
    }

    private static Candle candle(Instant time, String close, boolean complete) {
        BigDecimal value = new BigDecimal(close);
        return new Candle(time, value, value.add(BigDecimal.ONE), value.subtract(BigDecimal.ONE), value, null, complete);
    }

    @Test
    void storesCandlesAndNeverDuplicatesOnRecollection() {
        List<Candle> batch = List.of(candle(T0, "2650.10", true), candle(T0.plusSeconds(300), "2651.20", false));

        UpsertResult first = store.upsert(Timeframe.M5, DataSource.TWELVE_DATA, batch);
        UpsertResult second = store.upsert(Timeframe.M5, DataSource.TWELVE_DATA, batch);

        assertThat(first).isEqualTo(new UpsertResult(2, 0, 0));
        assertThat(second).isEqualTo(new UpsertResult(0, 0, 2));
        assertThat(store.count(Timeframe.M5, DataSource.TWELVE_DATA)).isEqualTo(2);
    }

    @Test
    void updatesTheFormingCandleInPlace() {
        store.upsert(Timeframe.M5, DataSource.TWELVE_DATA, List.of(candle(T0, "2650.10", false)));

        UpsertResult result = store.upsert(Timeframe.M5, DataSource.TWELVE_DATA, List.of(candle(T0, "2653.75", true)));

        assertThat(result).isEqualTo(new UpsertResult(0, 1, 0));
        Candle stored = store.findNewest(Timeframe.M5, DataSource.TWELVE_DATA).orElseThrow();
        assertThat(stored.close()).isEqualByComparingTo("2653.75");
        assertThat(stored.complete()).isTrue();
    }

    @Test
    void keepsTimeframesAndSourcesSeparate() {
        store.upsert(Timeframe.M5, DataSource.TWELVE_DATA, List.of(candle(T0, "2650", true)));
        store.upsert(Timeframe.H1, DataSource.TWELVE_DATA, List.of(candle(T0, "2651", true)));
        store.upsert(Timeframe.M5, DataSource.DEMO, List.of(candle(T0, "1111", true)));

        assertThat(store.count(Timeframe.M5, DataSource.TWELVE_DATA)).isEqualTo(1);
        assertThat(store.findNewest(Timeframe.M5, DataSource.TWELVE_DATA).orElseThrow().close()).isEqualByComparingTo("2650");
        assertThat(store.findNewest(Timeframe.M5, DataSource.DEMO).orElseThrow().close()).isEqualByComparingTo("1111");
    }

    @Test
    void returnsNewestCandlesChronologicallyWithLimitAndRange() {
        store.upsert(Timeframe.M5, DataSource.TWELVE_DATA, List.of(
                candle(T0, "1", true), candle(T0.plusSeconds(300), "2", true),
                candle(T0.plusSeconds(600), "3", true), candle(T0.plusSeconds(900), "4", false)));

        assertThat(store.findLatest(Timeframe.M5, DataSource.TWELVE_DATA, 2, null, null))
                .extracting(c -> c.close().intValue()).containsExactly(3, 4);
        assertThat(store.findLatest(Timeframe.M5, DataSource.TWELVE_DATA, 10, T0.plusSeconds(300), T0.plusSeconds(600)))
                .extracting(c -> c.close().intValue()).containsExactly(2, 3);
        assertThat(store.findLatest(Timeframe.M5, DataSource.TWELVE_DATA, 10, null, null).get(0).volume()).isNull();
    }
}
