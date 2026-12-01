package com.aurumai.prediction;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

class HttpMlClientTest {

    private MockRestServiceServer server;
    private HttpMlClient client;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder().baseUrl("http://ml.test");
        server = MockRestServiceServer.bindTo(builder).build();
        client = new HttpMlClient(builder.build());
    }

    @Test
    void parsesAPredictionAndSendsTheActiveDataSource() {
        server.expect(requestTo("http://ml.test/api/v1/ml/predict")).andExpect(method(HttpMethod.POST))
                .andExpect(content().json("{\"symbol\":\"XAUUSD\",\"timeframe\":\"15m\",\"dataSource\":\"DEMO\"}"))
                .andRespond(withSuccess("""
                        {"predictionStatus":"DEMO","message":"demo","prediction":"SIDEWAYS","decision":"WAIT",
                         "decisionReasons":["a","b"],"probabilities":{"up":0.31,"down":0.29,"sideways":0.40},
                         "predictionHorizonCandles":12,"predictionHorizonMinutes":180,"referencePrice":2650.45,
                         "targetThresholdReturn":0.0021,"modelVersion":"xgb-1","modelType":"xgboost","modelDataSource":"DEMO",
                         "featureSchemaVersion":"v1","calibrationStatus":"CALIBRATED_SIGMOID","calibrationQuality":"ACCEPTABLE",
                         "evaluationVerdict":"NO_SKILL_DEMONSTRATED","timestamp":"2026-12-01T10:00:00+00:00",
                         "dataTimestamp":"2025-01-16T17:30:00+00:00","targetTimestamp":"2025-01-16T20:30:00+00:00",
                         "someFutureField":true}""", MediaType.APPLICATION_JSON));

        MlClient.Prediction prediction = client.predict("DEMO");

        assertThat(prediction.predictionStatus()).isEqualTo("DEMO");
        assertThat(prediction.probabilities().sideways()).isEqualByComparingTo("0.40");
        assertThat(prediction.dataTimestamp()).isEqualTo(Instant.parse("2025-01-16T17:30:00Z"));
        assertThat(prediction.decisionReasons()).containsExactly("a", "b");
        server.verify();
    }

    @Test
    void parsesModelUnavailableWithoutProbabilities() {
        server.expect(requestTo("http://ml.test/api/v1/ml/predict")).andRespond(withSuccess(
                "{\"predictionStatus\":\"MODEL_UNAVAILABLE\",\"message\":\"No model\",\"prediction\":null,\"probabilities\":null}",
                MediaType.APPLICATION_JSON));

        MlClient.Prediction prediction = client.predict("DEMO");

        assertThat(prediction.predictionStatus()).isEqualTo("MODEL_UNAVAILABLE");
        assertThat(prediction.probabilities()).isNull();
    }

    @Test
    void wrapsServerErrorsAndReadsHealth() {
        server.expect(requestTo("http://ml.test/api/v1/ml/model")).andRespond(withServerError());
        server.expect(requestTo("http://ml.test/api/v1/ml/health")).andRespond(withSuccess(
                "{\"status\":\"UP\",\"modelStatus\":\"UNAVAILABLE\",\"activeModelVersion\":null,\"featureSchemaStatus\":\"NO_MODEL\"}",
                MediaType.APPLICATION_JSON));

        assertThatThrownBy(client::model).isInstanceOf(MlServiceException.class);
        assertThat(client.health().modelStatus()).isEqualTo("UNAVAILABLE");
    }

    @Test
    void backtestReturnsTheEngineResultAndClassifiesRefusals() throws Exception {
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        server.expect(requestTo("http://ml.test/api/v1/ml/backtest")).andExpect(method(HttpMethod.POST))
                .andRespond(withSuccess("{\"metrics\":{\"tradeCount\":3}}", MediaType.APPLICATION_JSON));
        server.expect(requestTo("http://ml.test/api/v1/ml/backtest"))
                .andRespond(org.springframework.test.web.client.response.MockRestResponseCreators
                        .withStatus(org.springframework.http.HttpStatus.UNPROCESSABLE_ENTITY)
                        .contentType(MediaType.APPLICATION_JSON).body("{\"message\":\"Unknown strategy\"}"));
        server.expect(requestTo("http://ml.test/api/v1/ml/backtest"))
                .andRespond(org.springframework.test.web.client.response.MockRestResponseCreators
                        .withStatus(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE)
                        .contentType(MediaType.APPLICATION_JSON).body("{\"message\":\"store down\"}"));
        var request = mapper.readTree("{\"strategyId\":\"ema_cross\"}");

        assertThat(client.backtest(request).at("/metrics/tradeCount").asInt()).isEqualTo(3);
        assertThatThrownBy(() -> client.backtest(request)).isInstanceOf(MlRequestRejectedException.class).hasMessage("Unknown strategy");
        assertThatThrownBy(() -> client.backtest(request)).isInstanceOf(MlServiceException.class).hasMessage("store down");
    }
}
