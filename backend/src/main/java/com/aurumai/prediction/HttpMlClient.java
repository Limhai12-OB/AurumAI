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

    private final RestClient restClient;

    @Autowired
    public HttpMlClient(MlProperties properties, RestClient.Builder builder) {
        var requestFactory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(properties.timeout()).build());
        requestFactory.setReadTimeout(properties.timeout());
        this.restClient = builder.baseUrl(properties.baseUrl()).requestFactory(requestFactory).build();
    }

    /** Test constructor: uses the supplied (mock-bound) client as is. */
    HttpMlClient(RestClient restClient) {
        this.restClient = restClient;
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
