package com.aurumai.prediction;

import com.aurumai.prediction.PredictionDtos.HistoryResponse;
import com.aurumai.prediction.PredictionDtos.LatestResponse;
import com.aurumai.prediction.PredictionDtos.StatusResponse;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.time.Instant;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Frontend-facing predictions API. The frontend never calls the ML service itself. */
@RestController
@Validated
@RequestMapping("/api/v1/predictions")
public class PredictionController {

    private final PredictionService predictions;
    private final PredictionOutcomeService outcomes;

    public PredictionController(PredictionService predictions, PredictionOutcomeService outcomes) {
        this.predictions = predictions;
        this.outcomes = outcomes;
    }

    @GetMapping("/latest")
    public LatestResponse latest() {
        return predictions.latest();
    }

    @GetMapping("/history")
    public HistoryResponse history(
            @RequestParam(defaultValue = "200") @Min(1) @Max(1000) int limit,
            @RequestParam(required = false) String predictionClass,
            @RequestParam(required = false) String outcomeStatus,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to) {
        return predictions.history(limit, predictionClass, outcomeStatus, from, to);
    }

    /** Generates a prediction for the newest completed candle; repeated calls for the same candle return the stored one. */
    @PostMapping("/generate")
    public LatestResponse generate() {
        outcomes.evaluatePending();
        return predictions.generate();
    }

    @GetMapping("/model")
    public JsonNode model() {
        return predictions.model();
    }

    @GetMapping("/status")
    public StatusResponse status() {
        return predictions.status();
    }
}
