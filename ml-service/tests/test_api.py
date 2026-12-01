import pytest
from fastapi.testclient import TestClient

from app.api.main import create_app
from app.artifacts.store import ModelStore
from app.training.pipeline import run_training
from tests.conftest import FakeSource


@pytest.fixture(scope="module")
def environment(tmp_path_factory, candles):
    from app.config import PipelineConfig, Settings

    settings = Settings(artifact_dir=tmp_path_factory.mktemp("api-artifacts"), max_data_age_minutes=10**9)
    config = PipelineConfig(min_training_rows=1000, walk_forward_folds=2, xgb_params={"n_estimators": 15, "max_depth": 2})
    source = FakeSource(candles)
    report = run_training(settings, config, source)
    return settings, source, report


def test_service_runs_without_a_model(tmp_path, candles):
    from app.config import Settings

    client = TestClient(create_app(Settings(artifact_dir=tmp_path), FakeSource(candles)))

    health = client.get("/api/v1/ml/health").json()
    assert health == {"status": "UP", "modelStatus": "UNAVAILABLE", "activeModelVersion": None,
                      "featureSchemaVersion": "v1", "featureSchemaStatus": "NO_MODEL"}
    assert client.get("/api/v1/ml/model").json()["modelStatus"] == "UNAVAILABLE"
    prediction = client.post("/api/v1/ml/predict", json={"symbol": "XAUUSD", "timeframe": "15m"}).json()
    assert prediction["predictionStatus"] == "MODEL_UNAVAILABLE"
    assert prediction["prediction"] is None and prediction["probabilities"] is None


def test_prediction_and_model_information_with_an_active_model(environment):
    settings, source, report = environment
    ModelStore(settings.artifact_dir).promote(report["model_versions"]["xgboost"])
    client = TestClient(create_app(settings, source))

    health = client.get("/api/v1/ml/health").json()
    assert health["modelStatus"] == "ACTIVE" and health["featureSchemaStatus"] == "COMPATIBLE"
    assert health["activeModelVersion"] == report["model_versions"]["xgboost"]

    body = client.post("/api/v1/ml/predict", json={"symbol": "XAUUSD", "timeframe": "15m", "dataSource": "TEST"}).json()
    assert body["predictionStatus"] == "OK"
    assert set(body["probabilities"]) == {"up", "down", "sideways"}
    assert sum(body["probabilities"].values()) == pytest.approx(1.0)
    for key in ("prediction", "decision", "decisionReasons", "modelVersion", "timestamp", "dataTimestamp", "targetTimestamp",
                "predictionHorizonCandles", "predictionHorizonMinutes", "calibrationStatus", "calibrationQuality",
                "featureSchemaVersion", "referencePrice", "targetThresholdReturn"):
        assert key in body, key

    model = client.get("/api/v1/ml/model").json()
    assert model["modelStatus"] == "ACTIVE" and model["modelType"] == "xgboost"
    assert model["featureCount"] == len(model["features"]) and model["horizonCandles"] == 12
    assert set(model["metrics"]) >= {"train", "validation", "test"}
    assert set(model["metrics"]["test"]["perClass"]) == {"DOWN", "SIDEWAYS", "UP"}   # data keys are not camel-cased
    assert "walkForward" in model and "featureImportance" in model and "datasetRange" in model
    # Nothing about the server's filesystem or internal configuration leaks.
    assert "config" not in model and str(settings.artifact_dir) not in client.get("/api/v1/ml/model").text


def test_model_trained_on_another_source_is_not_applied(environment):
    settings, source, _ = environment
    client = TestClient(create_app(settings, source))
    body = client.post("/api/v1/ml/predict", json={"dataSource": "DEMO"}).json()
    assert body["predictionStatus"] == "MODEL_UNAVAILABLE" and "trained on TEST" in body["message"]


def test_request_validation(environment):
    settings, source, _ = environment
    client = TestClient(create_app(settings, source))
    assert client.post("/api/v1/ml/predict", json={"symbol": "EURUSD"}).status_code == 422
    assert client.post("/api/v1/ml/predict", json={"timeframe": "1h"}).status_code == 422
    assert client.post("/api/v1/ml/predict", json={"dataSource": "x; drop table"}).status_code == 422


def test_training_is_not_exposed_over_http(environment):
    settings, source, _ = environment
    client = TestClient(create_app(settings, source))
    paths = {route.path for route in client.app.routes}
    assert not any("train" in p or "promote" in p for p in paths)
    assert client.post("/api/v1/ml/train").status_code == 404


def test_data_store_failure_returns_503_without_inventing_a_prediction(environment):
    settings, _, _ = environment

    class BrokenSource:
        def available_sources(self):
            raise ConnectionError("database down")

        def load(self, *args, **kwargs):
            raise ConnectionError("database down")

    response = TestClient(create_app(settings, BrokenSource())).post("/api/v1/ml/predict", json={})
    assert response.status_code == 503 and "prediction" not in response.json()
