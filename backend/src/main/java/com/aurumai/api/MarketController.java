package com.aurumai.api;

import com.aurumai.api.dto.Dtos.CandlesResponse;
import com.aurumai.api.dto.Dtos.IndicatorsResponse;
import com.aurumai.api.dto.Dtos.OverviewResponse;
import com.aurumai.api.dto.Dtos.RefreshResponse;
import com.aurumai.api.dto.Dtos.StatusResponse;
import com.aurumai.api.dto.RefreshRequest;
import com.aurumai.indicator.IndicatorService;
import com.aurumai.market.MarketDataService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.time.Instant;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping("/api/v1/market")
public class MarketController {

    private final MarketDataService marketData;
    private final IndicatorService indicators;

    public MarketController(MarketDataService marketData, IndicatorService indicators) {
        this.marketData = marketData;
        this.indicators = indicators;
    }

    @GetMapping("/overview")
    public OverviewResponse overview(@RequestParam(defaultValue = "XAUUSD") String symbol) {
        MarketDataService.requireSupportedSymbol(symbol);
        return marketData.overview();
    }

    @GetMapping("/candles")
    public CandlesResponse candles(
            @RequestParam(defaultValue = "XAUUSD") String symbol,
            @RequestParam String timeframe,
            @RequestParam(defaultValue = "500") @Min(1) @Max(MarketDataService.MAX_LIMIT) int limit,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to) {
        MarketDataService.requireSupportedSymbol(symbol);
        return marketData.candles(MarketDataService.parseTimeframe(timeframe), limit, from, to);
    }

    @GetMapping("/indicators")
    public IndicatorsResponse indicators(
            @RequestParam(defaultValue = "XAUUSD") String symbol,
            @RequestParam String timeframe,
            @RequestParam(defaultValue = "500") @Min(1) @Max(MarketDataService.MAX_LIMIT) int limit) {
        MarketDataService.requireSupportedSymbol(symbol);
        return indicators.indicators(MarketDataService.parseTimeframe(timeframe), limit);
    }

    @GetMapping("/status")
    public StatusResponse status() {
        return marketData.status();
    }

    /** Controlled refresh of all timeframes; guarded by a run lock and a cooldown. */
    @PostMapping("/refresh")
    public RefreshResponse refresh(@Valid @RequestBody(required = false) RefreshRequest request) {
        return marketData.refresh();
    }
}
