"""Training workflow, artifacts and inference on synthetic candles."""
from datetime import timedelta

import numpy as np
import pytest

from app.artifacts.store import ModelNotFoundError, ModelStore
from app.dataset.builder import InsufficientDataError
from app.features.engineering import FEATURE_NAMES
from app.inference.predictor import Predictor
from app.training.pipeline import run_training
from tests.conftest import FakeSource, make_candles


@pytest.fixture(scope="module")
def trained(tmp_path_factory, candles):
    from app.config import PipelineConfig, Settings

    settings = Settings(artifact_dir=tmp_path_factory.mktemp("artifacts"))
    config = PipelineConfig(min_training_rows=1000, walk_forward_folds=3,
                            xgb_params={"n_estimators": 25, "max_depth": 2, "learning_rate": 0.1})
    source = FakeSource(candles)
    report = run_training(settings, config, source)
    return settings, config, source, report


def test_training_refuses_insufficient_history(settings, config):
    with pytest.raises(InsufficientDataError, match="at least 1000"):
        run_training(settings, config, FakeSource(make_candles(900)))
    assert ModelStore(settings.artifact_dir).versions() == []


def test_training_produces_candidates_without_promoting(trained):
    settings, _, _, report = trained
    store = ModelStore(settings.artifact_dir)

    assert set(report["model_versions"]) == {"logreg", "xgboost"}
    assert sorted(store.versions()) == sorted(report["model_versions"].values())
    assert store.active_version() is None and store.load_active() is None
    assert (settings.artifact_dir / "datasets" / report["dataset_version"] / "dataset.csv.gz").exists()
    for name in ("report.json", "report.md", "walk_forward.png", "confusion_matrix_xgboost.png", "calibration_logreg.png"):
        assert (settings.artifact_dir / "reports" / report["run_id"] / name).exists(), name


def test_metadata_is_complete_and_splits_do_not_overlap(trained):
    settings, config, _, report = trained
    metadata = ModelStore(settings.artifact_dir).metadata(report["model_versions"]["xgboost"])

    for key in ("model_version", "model_type", "trained_at", "dataset_version", "dataset_range", "feature_names", "target",
                "hyperparameters", "metrics", "walk_forward", "calibration", "evaluation_verdict", "status",
                "library_versions", "random_seed", "comparison", "feature_importance", "limitations"):
        assert key in metadata, key
    assert metadata["status"] == "CANDIDATE" and metadata["feature_names"] == FEATURE_NAMES
    assert set(metadata["metrics"]) == {"train", "validation", "test", "test_uncalibrated", "majority_baseline_test"}
    split = metadata["split"]
    assert split["train"]["end"] < split["validation"]["start"] < split["validation"]["end"] < split["test"]["start"]
    assert [row["model_type"] for row in metadata["comparison"]] == ["majority", "logreg", "xgboost"]
    assert np.isclose(sum(item["importance"] for item in metadata["feature_importance"]), 1.0, atol=1e-4)
    assert metadata["walk_forward"]["folds"] == config.walk_forward_folds


def test_a_random_walk_is_not_reported_as_predictable(trained):
    """The synthetic series has no structure; an honest pipeline must not claim skill on it."""
    _, _, _, report = trained
    for row in report["comparison"]:
        assert row["test"]["balanced_accuracy"] < 0.42
    assert all(r["verdict"] in ("BASELINE", "NO_SKILL_DEMONSTRATED") for r in report["comparison"])


def test_training_is_reproducible(trained, tmp_path):
    from app.config import Settings

    _, config, source, first = trained
    second = run_training(Settings(artifact_dir=tmp_path), config, source, save=False)
    assert second["dataset_version"] == first["dataset_version"]
    for a, b in zip(first["comparison"], second["comparison"]):
        assert a["test"] == pytest.approx(b["test"], rel=1e-9)


def test_artifacts_are_never_overwritten_and_unknown_versions_are_rejected(trained):
    settings, _, _, report = trained
    store = ModelStore(settings.artifact_dir)
    with pytest.raises(FileExistsError):
        store.save(report["model_versions"]["logreg"], {}, {})
    with pytest.raises(ModelNotFoundError):
        store.promote("xgb-does-not-exist")


def test_prediction_lifecycle(trained):
    settings, config, source, report = trained
    store = ModelStore(settings.artifact_dir)
    predictor = Predictor(settings, store, source)
    last_close = source.frames["15m"]["time"].iloc[-1].to_pydatetime() + timedelta(minutes=15)

    # No model promoted: explicit unavailability, no probabilities.
    result = predictor.predict()
    assert result["prediction_status"] == "MODEL_UNAVAILABLE" and result["probabilities"] is None

    version = report["model_versions"]["xgboost"]
    store.promote(version)
    result = predictor.predict("TEST", now=last_close + timedelta(minutes=5))
    assert result["prediction_status"] == "OK" and result["model_version"] == version
    assert result["prediction"] in ("UP", "DOWN", "SIDEWAYS")
    assert sum(result["probabilities"].values()) == pytest.approx(1.0)
    assert all(0 <= p <= 1 for p in result["probabilities"].values())
    assert result["data_timestamp"] == last_close.isoformat()
    assert result["prediction_horizon_candles"] == config.horizon_candles and result["prediction_horizon_minutes"] == 180
    assert result["target_threshold_return"] > 0 and result["calibration_status"]
    # The model showed no skill, so it must not issue a directional call.
    assert result["decision"] == "WAIT" and result["decision_reasons"]

    # Old data is flagged, and the decision stays WAIT.
    stale = predictor.predict("TEST", now=last_close + timedelta(hours=6))
    assert stale["prediction_status"] == "STALE_DATA" and stale["decision"] == "WAIT"

    # A model is only applied to the data source it was trained on.
    mismatch = predictor.predict("TWELVE_DATA")
    assert mismatch["prediction_status"] == "MODEL_UNAVAILABLE" and mismatch["probabilities"] is None

    # Too little history for the feature warm-up.
    short = Predictor(settings, store, FakeSource(make_candles(120)))
    assert short.predict("TEST")["prediction_status"] == "INSUFFICIENT_DATA"

    store.deactivate()
    assert predictor.predict()["prediction_status"] == "MODEL_UNAVAILABLE"


def test_prediction_uses_only_completed_candles(trained):
    settings, _, source, report = trained
    store = ModelStore(settings.artifact_dir)
    store.promote(report["model_versions"]["logreg"])
    forming = source.frames["15m"].copy()
    forming.loc[forming.index[-1], "complete"] = False
    forming.loc[forming.index[-1], "close"] *= 1.2      # a wild in-progress price must not matter
    with_forming = FakeSource(source.frames["15m"])
    with_forming.frames["15m"] = forming
    without_last = FakeSource(source.frames["15m"].iloc[:-1].reset_index(drop=True))
    without_last.frames["1h"], without_last.frames["4h"] = with_forming.frames["1h"], with_forming.frames["4h"]

    a = Predictor(settings, store, with_forming).predict("TEST")
    b = Predictor(settings, store, without_last).predict("TEST")

    assert a["data_timestamp"] == b["data_timestamp"]
    assert a["probabilities"] == pytest.approx(b["probabilities"])
    store.deactivate()


def test_feature_schema_mismatch_disables_the_model(trained, monkeypatch):
    settings, _, source, report = trained
    store = ModelStore(settings.artifact_dir)
    store.promote(report["model_versions"]["logreg"])
    monkeypatch.setattr("app.inference.predictor.FEATURE_NAMES", FEATURE_NAMES[:-1])
    result = Predictor(settings, store, source).predict("TEST")
    assert result["prediction_status"] == "MODEL_UNAVAILABLE" and "feature schema" in result["message"]
    store.deactivate()


def test_demo_trained_models_are_labelled_and_never_directional(tmp_path, candles):
    from app.config import PipelineConfig, Settings

    settings = Settings(artifact_dir=tmp_path)
    config = PipelineConfig(min_training_rows=1000, walk_forward_folds=2, xgb_params={"n_estimators": 10, "max_depth": 2})
    source = FakeSource(candles, name="DEMO")
    report = run_training(settings, config, source)
    assert report["is_demo_data"] and any("SIMULATED" in item for item in report["limitations"])

    store = ModelStore(settings.artifact_dir)
    version = report["model_versions"]["logreg"]
    # Even if evaluation had looked favourable, a demo model must not produce UP/DOWN decisions.
    metadata = store.metadata(version)
    metadata["evaluation_verdict"], metadata["calibration"]["quality"] = "BEATS_BASELINE", "ACCEPTABLE"
    decision, reasons = Predictor._decide(2, 0.9, metadata, config, stale=False)
    assert decision == "WAIT" and "simulated" in reasons[0]

    store.promote(version)
    result = Predictor(settings, store, source).predict("DEMO")
    assert result["prediction_status"] == "DEMO" and result["decision"] == "WAIT"
    assert sum(result["probabilities"].values()) == pytest.approx(1.0)


def test_directional_calls_require_a_passing_walk_forward_backtest():
    from app.config import PipelineConfig

    config = PipelineConfig()
    metadata = {"is_demo_data": False, "evaluation_verdict": "BEATS_BASELINE", "calibration": {"quality": "ACCEPTABLE"}}
    passing = {"variants": [{"is_primary": True, "verdict": "CONSISTENT_EDGE"}, {"is_primary": False, "verdict": "NO_CONSISTENT_EDGE"}]}
    failing = {"variants": [{"is_primary": True, "verdict": "NO_CONSISTENT_EDGE"}, {"is_primary": False, "verdict": "CONSISTENT_EDGE"}]}

    assert Predictor._decide(2, 0.6, metadata, config, stale=False, walk_forward=passing)[0] == "UP"
    assert Predictor._decide(0, 0.6, metadata, config, stale=False, walk_forward=passing)[0] == "DOWN"
    # A classification edge alone never produces a directional call.
    decision, reasons = Predictor._decide(2, 0.6, metadata, config, stale=False, walk_forward=failing)
    assert decision == "WAIT" and "no consistent edge" in reasons[0]
    decision, reasons = Predictor._decide(2, 0.6, metadata, config, stale=False, walk_forward=None)
    assert decision == "WAIT" and "No walk-forward backtest" in reasons[0]
    assert Predictor._decide(1, 0.9, metadata, config, stale=False, walk_forward=passing)[0] == "WAIT"
