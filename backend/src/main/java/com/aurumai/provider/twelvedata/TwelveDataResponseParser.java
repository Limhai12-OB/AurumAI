package com.aurumai.provider.twelvedata;

import com.aurumai.provider.ProviderException;
import com.aurumai.provider.ProviderException.Kind;
import com.aurumai.provider.RawCandle;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;

/**
 * Parses Twelve Data {@code /time_series} responses.
 *
 * <p>Success: {@code {"meta": {...}, "values": [{"datetime","open","high","low","close"[,"volume"]}], "status": "ok"}}
 * with numbers encoded as strings. Errors: {@code {"code": 429, "message": "...", "status": "error"}};
 * the error body can arrive with a non-2xx or a 200 HTTP status, so the body is always inspected.
 *
 * <p>{@code datetime} is the candle open time. Requests are made with {@code timezone=UTC}; daily
 * candles carry a date only and are stored as 00:00 UTC of that date.
 */
final class TwelveDataResponseParser {

    private static final DateTimeFormatter DATE_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private final ObjectMapper mapper = new ObjectMapper();

    List<RawCandle> parse(String body, int httpStatus) {
        JsonNode root;
        try {
            root = mapper.readTree(body == null ? "" : body);
        } catch (JsonProcessingException e) {
            throw fromStatus(httpStatus, "Response was not valid JSON");
        }
        if (root == null || !root.isObject()) {
            throw fromStatus(httpStatus, "Response was empty or not a JSON object");
        }
        if ("error".equalsIgnoreCase(root.path("status").asText()) || root.has("code")) {
            int code = root.path("code").asInt(httpStatus);
            throw fromStatus(code, root.path("message").asText("No error message supplied"));
        }
        if (httpStatus >= 400) {
            throw fromStatus(httpStatus, "HTTP " + httpStatus);
        }
        JsonNode values = root.path("values");
        if (!values.isArray()) {
            throw new ProviderException(Kind.INVALID_RESPONSE, "Twelve Data response has no 'values' array");
        }
        List<RawCandle> candles = new ArrayList<>(values.size());
        for (JsonNode value : values) {
            candles.add(new RawCandle(
                    parseTime(value.path("datetime").asText(null)),
                    decimal(value.get("open")),
                    decimal(value.get("high")),
                    decimal(value.get("low")),
                    decimal(value.get("close")),
                    decimal(value.get("volume"))));
        }
        return candles;
    }

    /** Maps a Twelve Data error code to a classified exception. Messages never contain the API key. */
    static ProviderException fromStatus(int code, String message) {
        String detail = "Twelve Data error " + code + ": " + sanitise(message);
        return switch (code) {
            case 401 -> new ProviderException(Kind.AUTHENTICATION, detail);
            case 403 -> new ProviderException(Kind.PLAN_RESTRICTED,
                    detail + " (the API key's plan may not include XAU/USD market data)");
            case 429 -> new ProviderException(Kind.RATE_LIMITED, detail, java.time.Duration.ofMinutes(1), null);
            case 400, 404, 414 -> new ProviderException(Kind.BAD_REQUEST, detail);
            default -> code >= 500
                    ? new ProviderException(Kind.UNAVAILABLE, detail)
                    : new ProviderException(Kind.INVALID_RESPONSE, detail);
        };
    }

    private static String sanitise(String message) {
        if (message == null) {
            return "";
        }
        String flat = message.replaceAll("\\s+", " ").replace("**", "").trim();
        // Provider messages often continue with marketing links; the first sentence is the error.
        int firstSentenceEnd = flat.indexOf(". ");
        if (firstSentenceEnd > 0) {
            flat = flat.substring(0, firstSentenceEnd + 1);
        }
        return flat.length() > 200 ? flat.substring(0, 200) + "…" : flat;
    }

    private static Instant parseTime(String text) {
        if (text == null || text.isBlank()) {
            return null;
        }
        try {
            return text.length() <= 10
                    ? LocalDate.parse(text).atStartOfDay().toInstant(ZoneOffset.UTC)
                    : LocalDateTime.parse(text, DATE_TIME).toInstant(ZoneOffset.UTC);
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    private static BigDecimal decimal(JsonNode node) {
        if (node == null || node.isNull()) {
            return null;
        }
        try {
            return new BigDecimal(node.asText().trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
