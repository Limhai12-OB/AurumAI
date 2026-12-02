package com.aurumai.provider.massive;

import com.aurumai.provider.ProviderException;
import com.aurumai.provider.ProviderException.Kind;
import com.aurumai.provider.RawCandle;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * Parses Massive (Polygon.io) aggregate responses.
 *
 * <p>Success: {@code {"status":"OK","resultsCount":n,"results":[{"t":ms,"o":..,"h":..,"l":..,"c":..,"v":..,"n":..}],"next_url":"..."}}.
 * {@code t} is the START of the bar in Unix milliseconds (UTC). {@code results} is absent when the
 * range holds no bars. Errors: {@code {"status":"ERROR","error":"..."}} with a 4xx/5xx status
 * (verified for 401); plan restrictions use status 403.
 *
 * <p>Forex bars are built from quotes, so {@code v} is a quote count rather than traded volume.
 * It is deliberately not mapped: candles from this provider carry no volume.
 */
final class MassiveResponseParser {

    record Page(List<RawCandle> candles, String nextUrl) {
    }

    private final ObjectMapper mapper = new ObjectMapper();

    Page parse(String body, int httpStatus) {
        JsonNode root;
        try {
            root = mapper.readTree(body == null ? "" : body);
        } catch (JsonProcessingException e) {
            throw fromStatus(httpStatus, "Response was not valid JSON");
        }
        if (root == null || !root.isObject()) {
            throw fromStatus(httpStatus, "Response was empty or not a JSON object");
        }
        String status = root.path("status").asText("");
        if (httpStatus >= 400 || "ERROR".equalsIgnoreCase(status) || "NOT_AUTHORIZED".equalsIgnoreCase(status)) {
            String message = root.path("error").asText(root.path("message").asText("No error message supplied"));
            int code = httpStatus >= 400 ? httpStatus : ("NOT_AUTHORIZED".equalsIgnoreCase(status) ? 403 : 400);
            throw fromStatus(code, message);
        }
        JsonNode results = root.path("results");
        List<RawCandle> candles = new ArrayList<>();
        if (results.isArray()) {
            for (JsonNode bar : results) {
                candles.add(new RawCandle(
                        bar.path("t").isNumber() ? Instant.ofEpochMilli(bar.path("t").asLong()) : null,
                        decimal(bar.get("o")), decimal(bar.get("h")), decimal(bar.get("l")), decimal(bar.get("c")),
                        null));
            }
        } else if (!root.has("resultsCount") && !root.has("queryCount")) {
            throw new ProviderException(Kind.INVALID_RESPONSE, "Massive response has neither results nor a result count");
        }
        String next = root.path("next_url").asText(null);
        return new Page(candles, next == null || next.isBlank() ? null : next);
    }

    /** Maps an HTTP status to a classified exception. Messages never contain the API key. */
    static ProviderException fromStatus(int code, String message) {
        String flat = message == null ? "" : message.replaceAll("\\s+", " ").trim();
        String detail = "Massive error " + code + ": " + (flat.length() > 200 ? flat.substring(0, 200) + "…" : flat);
        return switch (code) {
            case 401 -> new ProviderException(Kind.AUTHENTICATION, detail);
            case 403 -> new ProviderException(Kind.PLAN_RESTRICTED,
                    detail + " (the API key's plan may not include this forex data or date range)");
            case 429 -> new ProviderException(Kind.RATE_LIMITED, detail, Duration.ofMinutes(1), null);
            case 400, 404 -> new ProviderException(Kind.BAD_REQUEST, detail);
            default -> code >= 500
                    ? new ProviderException(Kind.UNAVAILABLE, detail)
                    : new ProviderException(Kind.INVALID_RESPONSE, detail);
        };
    }

    private static BigDecimal decimal(JsonNode node) {
        if (node == null || !node.isNumber()) {
            return null;
        }
        return node.decimalValue();
    }
}
