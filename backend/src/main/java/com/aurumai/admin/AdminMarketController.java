package com.aurumai.admin;

import com.aurumai.collection.MarketDataCollectionService;
import com.aurumai.collection.MarketDataCollectionService.BackfillReport;
import com.aurumai.domain.Timeframe;
import com.aurumai.market.BadRequestException;
import com.aurumai.market.MarketDataService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Administrative market data operations. Not part of the frontend API: every call must carry the
 * shared secret from {@code ADMIN_TOKEN} in the {@code X-Admin-Token} header, and the endpoints are
 * disabled entirely when no token is configured.
 */
@RestController
@RequestMapping("/api/v1/admin/market")
public class AdminMarketController {

    private static final Duration MAX_RANGE = Duration.ofDays(366L * 5);

    public record BackfillRequest(@NotBlank String timeframe, @NotNull Instant from, @NotNull Instant to) {
    }

    private final MarketDataCollectionService collection;
    private final String adminToken;

    public AdminMarketController(MarketDataCollectionService collection, @Value("${aurum.admin.token:}") String adminToken) {
        this.collection = collection;
        this.adminToken = adminToken == null ? "" : adminToken.trim();
    }

    /** Collects historical candles for one timeframe over a date range (see README, "Historical backfill"). */
    @PostMapping("/backfill")
    public BackfillReport backfill(@RequestHeader(value = "X-Admin-Token", required = false) String token,
            @Valid @RequestBody BackfillRequest request) {
        authorise(token);
        Timeframe timeframe = MarketDataService.parseTimeframe(request.timeframe());
        if (!request.from().isBefore(request.to())) {
            throw new BadRequestException("'from' must be earlier than 'to'.");
        }
        if (Duration.between(request.from(), request.to()).compareTo(MAX_RANGE) > 0) {
            throw new BadRequestException("The range may not exceed five years per request.");
        }
        return collection.backfill(timeframe, request.from(), request.to());
    }

    private void authorise(String token) {
        if (adminToken.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Administrative endpoints are disabled (no ADMIN_TOKEN configured).");
        }
        boolean matches = token != null && MessageDigest.isEqual(
                token.getBytes(StandardCharsets.UTF_8), adminToken.getBytes(StandardCharsets.UTF_8));
        if (!matches) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Invalid admin token.");
        }
    }
}
