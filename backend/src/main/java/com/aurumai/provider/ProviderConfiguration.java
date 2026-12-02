package com.aurumai.provider;

import com.aurumai.config.MarketDataProperties;
import com.aurumai.provider.demo.DemoMarketDataProvider;
import com.aurumai.provider.massive.MassiveProvider;
import com.aurumai.provider.twelvedata.TwelveDataProvider;
import java.time.Clock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.client.RestClient;

/** Selects the active provider from configuration. Exactly one provider is active per run. */
@Configuration
public class ProviderConfiguration {

    private static final Logger log = LoggerFactory.getLogger(ProviderConfiguration.class);

    @Bean
    public MarketDataProvider marketDataProvider(MarketDataProperties properties, RestClient.Builder builder, Clock clock) {
        String choice = properties.provider().trim().toLowerCase();
        switch (choice) {
            case "demo":
                log.warn("Market data provider: DEMO. Candles are simulated, not real XAUUSD prices.");
                return new DemoMarketDataProvider();
            case "twelvedata":
                if (!properties.hasApiKey()) {
                    throw new IllegalStateException(
                            "MARKET_DATA_PROVIDER=twelvedata requires MARKET_DATA_API_KEY to be set.");
                }
                log.info("Market data provider: Twelve Data ({})", properties.baseUrlOr(TwelveDataProvider.DEFAULT_BASE_URL));
                return new TwelveDataProvider(properties, builder, clock);
            case "massive", "polygon":
                if (!properties.hasApiKey()) {
                    throw new IllegalStateException(
                            "MARKET_DATA_PROVIDER=massive requires MARKET_DATA_API_KEY to be set.");
                }
                log.info("Market data provider: Massive / Polygon.io ({})", properties.baseUrlOr(MassiveProvider.DEFAULT_BASE_URL));
                if (properties.requestsPerMinute() > 5) {
                    log.warn("MARKET_DATA_REQUESTS_PER_MINUTE is {}. Massive's free plan has historically allowed 5 requests "
                            + "per minute; lower it if collection reports rate-limit errors.", properties.requestsPerMinute());
                }
                return new MassiveProvider(properties, builder, clock);
            case "auto":
                if (properties.hasApiKey()) {
                    log.info("Market data provider: Twelve Data ({})", properties.baseUrlOr(TwelveDataProvider.DEFAULT_BASE_URL));
                    return new TwelveDataProvider(properties, builder, clock);
                }
                log.warn("No MARKET_DATA_API_KEY configured: running in DEMO mode with a simulated dataset. "
                        + "Set MARKET_DATA_API_KEY to enable real XAUUSD data.");
                return new DemoMarketDataProvider();
            default:
                throw new IllegalStateException("Unknown MARKET_DATA_PROVIDER '" + properties.provider()
                        + "'. Supported values: auto, twelvedata, massive, demo.");
        }
    }
}
