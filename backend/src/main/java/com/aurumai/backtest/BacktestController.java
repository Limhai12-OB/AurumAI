package com.aurumai.backtest;

import com.aurumai.backtest.BacktestService.RunSummary;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.util.List;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Backtesting API. Simulations run on stored candles only; nothing here places or routes orders. */
@RestController
@Validated
@RequestMapping("/api/v1/backtests")
public class BacktestController {

    private final BacktestService backtests;

    public BacktestController(BacktestService backtests) {
        this.backtests = backtests;
    }

    @GetMapping("/strategies")
    public JsonNode strategies() {
        return backtests.strategies();
    }

    /** Latest walk-forward backtest of the model: retrained and traded block by block. Read-only. */
    @GetMapping("/walk-forward")
    public JsonNode walkForward() {
        return backtests.walkForward();
    }

    @PostMapping
    public JsonNode run(@Valid @RequestBody BacktestRequest request) {
        return backtests.run(request);
    }

    @GetMapping
    public List<RunSummary> recent(@RequestParam(defaultValue = "20") @Min(1) @Max(100) int limit) {
        return backtests.recent(limit);
    }

    @GetMapping("/{id}")
    public JsonNode get(@PathVariable long id) {
        return backtests.get(id);
    }
}
