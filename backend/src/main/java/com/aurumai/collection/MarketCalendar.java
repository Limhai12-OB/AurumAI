package com.aurumai.collection;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;

/**
 * Approximate XAUUSD trading week: closed from Friday 22:00 UTC to Sunday 22:00 UTC.
 * Exact hours vary by venue, daylight saving and holidays; this is only used to avoid spending
 * provider requests over the weekend and to explain why data is not updating.
 */
public final class MarketCalendar {

    private MarketCalendar() {
    }

    public static boolean isOpen(Instant instant) {
        OffsetDateTime time = instant.atOffset(ZoneOffset.UTC);
        DayOfWeek day = time.getDayOfWeek();
        int hour = time.getHour();
        if (day == DayOfWeek.SATURDAY) {
            return false;
        }
        if (day == DayOfWeek.FRIDAY) {
            return hour < 22;
        }
        if (day == DayOfWeek.SUNDAY) {
            return hour >= 22;
        }
        return true;
    }
}
