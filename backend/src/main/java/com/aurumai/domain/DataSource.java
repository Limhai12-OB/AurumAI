package com.aurumai.domain;

/** Origin of stored candles. Candles from different sources are never mixed in a query. */
public enum DataSource {
    TWELVE_DATA("Twelve Data", false),
    MASSIVE("Massive (Polygon.io)", false),
    DEMO("Demo dataset (simulated)", true);

    private final String label;
    private final boolean demo;

    DataSource(String label, boolean demo) {
        this.label = label;
        this.demo = demo;
    }

    public String label() {
        return label;
    }

    public boolean isDemo() {
        return demo;
    }
}
