package com.aurumai.prediction;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.http.HttpClient;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

@Component
public class HttpMlClient implements MlClient {

    private static final com.fasterxml.jackson.databind.ObjectMapper MAPPER = new com.fasterxml.jackson.databind.ObjectMapper();

    private final RestClient restClient;
    /** Same service, longer read timeout: used only for backtests. */
    private final RestClient backtestClient;

    @Autowired
    public HttpMlClient(MlProperties properties, RestClient.Builder builder) {
        this.restClient = client(builder, properties.baseUrl(), properties.timeout(), properties.timeout());
        this.backtestClient = client(builder, properties.baseUrl(), properties.timeout(), properties.backtestTimeout());
    }

    /** Test constructor: uses the supplied (mock-bound) client as is. */
    HttpMlClient(RestClient restClient) {
        this.restClient = restClient;
        this.backtestClient = restClient;
    }

    private static RestClient client(RestClient.Builder builder, String baseUrl, java.time.Duration connect, java.time.Duration read) {
        var requestFactory = new JdkClientHttpRequestFactory(HttpClient.newBuilder().connectTimeout(connect).build());
        requestFactory.setReadTimeout(read);
        return builder.clone().baseUrl(baseUrl).requestFactory(requestFactory).build();
    }

    @Override
    public Health health() {
        return call(() -> restClient.get().uri("/api/v1/ml/health").retrieve().body(Health.class));
    }

    @Override
    public Prediction predict(String dataSource) {
        return call(() -> restClient.post().uri("/api/v1/ml/predict")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("symbol", "XAUUSD", "timeframe", "15m", "dataSource", dataSource))
                .retrieve().body(Prediction.class));
    }

    @Override
    public JsonNode model() {
        return call(() -> restClient.get().uri("/api/v1/ml/model").retrieve().body(JsonNode.class));
    }

    @Override
    public JsonNode backtestStrategies() {
        return call(() -> restClient.get().uri("/api/v1/ml/backtest/strategies").retrieve().body(JsonNode.class));
    }

    @Override
    public JsonNode walkForwardReport(String dataSource) {
        return call(() -> restClient.get()
                .uri(uri -> uri.path("/api/v1/ml/backtest/walk-forward").queryParam("dataSource", dataSource).build())
                .retrieve().body(JsonNode.class));
    }

    @Override
    public JsonNode backtest(JsonNode request) {
        return call(() -> backtestClient.post().uri("/api/v1/ml/backtest")
                .contentType(MediaType.APPLICATION_JSON)
                .body(request)
                .exchange((httpRequest, response) -> {
                    JsonNode body = MAPPER.readTree(response.getBody());
                    int status = response.getStatusCode().value();
                    if (status == 422) {
                        // FastAPI validation errors carry "detail"; engine refusals carry "message".
                        String message = body.path("message").asText(null);
                        throw new MlRequestRejectedException(message != null ? message : "The backtest request was rejected as invalid.");
                    }
                    if (status >= 400) {
                        throw new MlServiceException(body.path("message").asText("The ML service failed to run the backtest."), null);
                    }
                    return body;
                }));
    }

    private static <T> T call(java.util.function.Supplier<T> request) {
        try {
            T body = request.get();
            if (body == null) {
                throw new MlServiceException("The ML service returned an empty response.", null);
            }
            return body;
        } catch (RestClientException e) {
            throw new MlServiceException("The ML service is unavailable or did not respond in time.", e);
        }
    }
}
