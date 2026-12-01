package com.aurumai.domain;

/** The single instrument supported in this phase. Provider-specific symbols live in the provider adapters. */
public final class Instrument {

    public static final String XAUUSD = "XAUUSD";
    public static final String XAUUSD_DESCRIPTION = "Gold / US Dollar";

    private Instrument() {
    }

    public static boolean isSupported(String symbol) {
        return XAUUSD.equalsIgnoreCase(symbol);
    }
}
