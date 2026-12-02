"""Phase 3 quality-assurance tests: risks that the original suite did not cover."""
from datetime import timedelta

import joblib
import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.api.main import create_app
from app.artifacts.store import IncompatibleArtifactError, ModelStore, validate_artifact
from app.config import CLASSES, DOWN, SIDEWAYS, UP, PipelineConfig, Settings
from app.dataset.builder import build_dataset, feature_frame, prepare_candles
from app.evaluation.bootstrap import block_bootstrap
from app.evaluation.metrics import evaluate
from app.evaluation.splits import chronological_split, walk_forward_folds
from app.features.engineering import FEATURE_NAMES, MAX_HIGHER_TIMEFRAME_AGE, align_higher_timeframe, higher_timeframe_features
from app.inference.predictor import LOOKBACK, Predictor
from app.models.calibration import ProbabilityCalibrator
from app.models.factory import build_model, feature_importance, predict_proba
from app.training.pipeline import _verdict, run_training
from tests.conftest import FakeSource, aggregate, make_candles

FAST = {"n_estimators": 15, "max_depth": 2, "learning_rate": 0.1}


@pytest.fixture(scope="module")
def trained(tmp_path_factory, candles):
    settings = Settings(artifact_dir=tmp_path_factory.mktemp("audit-artifacts"))
    config = PipelineConfig(min_training_rows=1000, walk_forward_folds=3, xgb_params=FAST)
    source = FakeSource(candles)
    return settings, config, source, run_training(settings, config, source)


# --- Class handling -----------------------------------------------------------------------

@pytest.mark.parametrize("model_type", ["majority", "logreg", "xgboost"])
@pytest.mark.parametrize("present", [[DOWN, UP], [DOWN, SIDEWAYS], [SIDEWAYS, UP], [SIDEWAYS]])
def test_models_survive_training_rows_that_lack_a_class(model_type, present):
    rng = np.random.default_rng(0)
    X, y = rng.normal(size=(240, 6)), rng.choice(present, 240)
    model = build_model(model_type, PipelineConfig(xgb_params=FAST)).fit(X, y)

    proba = predict_proba(model, X[:10])

    assert proba.shape == (10, len(CLASSES)) and np.allclose(proba.sum(axis=1), 1.0)
    absent = [k for k in range(len(CLASSES)) if k not in present]
    assert np.all(proba[:, absent] == 0)                      # an unseen class gets no probability
    assert set(proba.argmax(axis=1)) <= set(present)
    if len(present) == 1 and model_type != "majority":
        assert feature_importance(model, model_type) is None


def test_metrics_and_calibration_handle_a_fold_without_one_class():
    rng = np.random.default_rng(1)
    y = rng.choice([DOWN, UP], 400)                           # no SIDEWAYS outcomes at all
    proba = rng.dirichlet(np.ones(3), 400)

    metrics = evaluate(y, proba)
    assert metrics["per_class"]["SIDEWAYS"]["support"] == 0 and metrics["per_class"]["SIDEWAYS"]["recall"] == 0.0
    assert len(metrics["confusion_matrix"]) == 3 and sum(map(sum, metrics["confusion_matrix"])) == 400
    assert np.isfinite(metrics["log_loss"]) and np.isfinite(metrics["brier_score"])
    for method in ("sigmoid", "isotonic"):
        out = ProbabilityCalibrator(method).fit(proba, y).transform(proba)
        assert np.allclose(out.sum(axis=1), 1.0) and np.isfinite(out).all()


def test_probability_columns_map_to_the_named_classes(trained):
    """Internal column order is DOWN, SIDEWAYS, UP; every API exposes probabilities by name."""
    settings, _, source, report = trained
    store = ModelStore(settings.artifact_dir)
    store.promote(report["model_versions"]["logreg"])

    class Fixed:
        def predict_proba(self, X):
            return np.tile([0.2, 0.3, 0.5], (len(X), 1))     # DOWN 0.2, SIDEWAYS 0.3, UP 0.5

    bundle, _ = store.load_active()
    bundle["model"], bundle["calibrator"] = Fixed(), ProbabilityCalibrator("none")
    result = Predictor(settings, store, source).predict("TEST")
    assert result["probabilities"] == {"up": 0.5, "down": 0.2, "sideways": 0.3} and result["prediction"] == "UP"
    assert (CLASSES[DOWN], CLASSES[SIDEWAYS], CLASSES[UP]) == ("DOWN", "SIDEWAYS", "UP")
    store.deactivate()


# --- Leakage --------------------------------------------------------------------------------

def test_purged_splits_keep_every_training_outcome_before_evaluation_even_across_gaps(candles):
    """Purging is by rows, while labels are defined on candles. With weekend gaps and excluded
    rows in between, a training row's outcome must still be known before evaluation begins."""
    config = PipelineConfig(min_training_rows=1000)
    frame = build_dataset(FakeSource(candles).frames, config, "TEST").frame
    assert frame["time"].diff().max() > pd.Timedelta(days=2)             # the data really has gaps

    split = chronological_split(len(frame), 0.70, 0.15, config.horizon_candles)
    for earlier, later in ((split.train, split.validation), (split.validation, split.test)):
        assert frame["target_time"].iloc[earlier].max() <= frame["time"].iloc[later.start]
    for fold in walk_forward_folds(split.validation.stop, 4, 0.4, config.horizon_candles):
        assert frame["target_time"].iloc[fold.train].max() <= frame["time"].iloc[fold.evaluate.start]


def test_scaler_and_calibrator_are_fitted_without_test_rows(trained):
    settings, config, source, report = trained
    frame = build_dataset(source.frames, config, "TEST").frame
    split = chronological_split(len(frame), config.train_fraction, config.validation_fraction, config.horizon_candles)
    X = frame[FEATURE_NAMES].to_numpy(dtype=float)
    bundle = joblib.load(ModelStore(settings.artifact_dir).models_dir / report["model_versions"]["logreg"] / "model.joblib")

    scaler = bundle["model"].model.named_steps["scale"]
    assert np.allclose(scaler.mean_, X[split.train].mean(axis=0))                      # training rows only
    assert not np.allclose(scaler.mean_, X[:split.test.stop].mean(axis=0))
    assert scaler.n_samples_seen_ == split.train.stop - split.train.start
    metadata = ModelStore(settings.artifact_dir).metadata(report["model_versions"]["logreg"])
    assert metadata["calibration"]["fitted_on"] == "validation split"
    selection = metadata["calibration"]["selection"]
    assert selection["fit_rows"] + selection["holdout_rows"] <= split.validation.stop - split.validation.start


def test_stale_higher_timeframe_context_is_treated_as_missing():
    candles = make_candles(2000, skip_weekends=False)
    hourly = aggregate(candles, 60)
    stale = hourly[hourly["time"] < candles["time"].iloc[400]]           # 1h history stops early
    decision = candles["time"] + pd.Timedelta(minutes=15)

    aligned = align_higher_timeframe(decision, higher_timeframe_features(stale, "1h"))

    last_available = stale["time"].iloc[-1] + pd.Timedelta(hours=1)
    too_old = (decision - last_available) > MAX_HIGHER_TIMEFRAME_AGE
    assert too_old.any() and aligned.loc[too_old].isna().all().all()
    fresh = (decision > last_available) & ~too_old
    assert aligned.loc[fresh, "h1_rsi_14"].notna().all()                 # a weekend-sized delay is still fine


# --- Training / inference consistency -------------------------------------------------------

def test_inference_features_match_training_features(candles):
    """The same code computes both; inference only sees a recent window. The window must be long
    enough that long EMAs agree with their full-history values."""
    config = PipelineConfig()
    long_history = make_candles(9000, seed=11)
    source = FakeSource(long_history)
    full, _ = prepare_candles(source.frames)
    training_row = feature_frame(full, config).iloc[-1][FEATURE_NAMES].to_numpy(dtype=float)

    window, _ = prepare_candles({tf: source.load("TEST", tf, latest=LOOKBACK[tf]) for tf in LOOKBACK})
    inference_row = feature_frame(window, config).iloc[-1][FEATURE_NAMES].to_numpy(dtype=float)

    assert np.isfinite(inference_row).all()
    assert np.max(np.abs(training_row - inference_row)) < 1e-8


# --- Artifacts ------------------------------------------------------------------------------

def test_damaged_or_incomplete_artifacts_fail_safely(trained, tmp_path):
    settings, _, source, report = trained
    store = ModelStore(settings.artifact_dir)
    version = report["model_versions"]["xgboost"]
    store.promote(version)
    model_file = store.models_dir / version / "model.joblib"
    original = model_file.read_bytes()
    try:
        model_file.write_bytes(b"not a model")
        store._cache = None
        with pytest.raises(IncompatibleArtifactError):
            store.load_active()
        result = Predictor(settings, store, source).predict("TEST")
        assert result["prediction_status"] == "MODEL_UNAVAILABLE" and result["probabilities"] is None

        client = TestClient(create_app(settings, source))
        assert client.get("/api/v1/ml/health").json()["modelStatus"] == "UNAVAILABLE"
        body = client.post("/api/v1/ml/predict", json={"dataSource": "TEST"}).json()
        assert body["predictionStatus"] == "MODEL_UNAVAILABLE" and body["prediction"] is None
        with pytest.raises(IncompatibleArtifactError):
            store.promote(version)                                        # cannot (re)promote a damaged model
    finally:
        model_file.write_bytes(original)
        store._cache = None

    metadata = store.metadata(version)
    bundle = joblib.load(model_file)
    validate_artifact(bundle, metadata)
    with pytest.raises(IncompatibleArtifactError, match="missing: feature_names"):
        validate_artifact(bundle, {k: v for k, v in metadata.items() if k != "feature_names"})
    with pytest.raises(IncompatibleArtifactError, match="model and a calibrator"):
        validate_artifact({"model": bundle["model"]}, metadata)
    store.deactivate()


# --- Uncertainty and stability --------------------------------------------------------------

def _autocorrelated_outcomes(n: int, run: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    return np.repeat(rng.integers(0, 3, n // run + 1), run)[:n]


def test_block_bootstrap_is_reproducible_and_wider_than_naive_resampling():
    n, run = 3000, 40
    y = _autocorrelated_outcomes(n, run=run, seed=3)                      # outcomes persist, like overlapping labels
    rng = np.random.default_rng(4)
    # The forecast is right or wrong for a whole run at a time, so its errors are dependent too.
    right_run = np.repeat(rng.random(n // run + 1) < 0.7, run)[:n]
    called = np.where(right_run, y, (y + 1) % 3)
    proba = np.full((n, 3), 0.25)
    proba[np.arange(n), called] = 0.5
    baseline = np.tile(np.bincount(y, minlength=3) / n, (n, 1))

    blocks = block_bootstrap(y, proba, baseline, horizon=12, resamples=400, seed=7)
    again = block_bootstrap(y, proba, baseline, horizon=12, resamples=400, seed=7)
    naive_rows = block_bootstrap(y, proba, baseline, horizon=1, resamples=400, seed=7)    # blocks of 5 rows

    assert blocks == again and blocks["block_rows"] == 60
    for name, interval in blocks["intervals"].items():
        assert interval["lower"] <= interval["estimate"] <= interval["upper"], name
    width = lambda r: r["intervals"]["accuracy"]["upper"] - r["intervals"]["accuracy"]["lower"]
    assert width(blocks) > 1.5 * width(naive_rows)                       # dependence widens the honest interval
    assert blocks["intervals"]["log_loss_improvement"]["lower"] > 0      # a genuinely informative forecast


def test_block_bootstrap_does_not_find_an_edge_that_is_not_there():
    n = 3000
    y = _autocorrelated_outcomes(n, run=40, seed=5)
    baseline = np.tile(np.bincount(y, minlength=3) / n, (n, 1))
    noise = np.random.default_rng(6).dirichlet(np.ones(3) * 30, n)       # uninformative, slightly noisy forecast

    result = block_bootstrap(y, noise, baseline, horizon=12, resamples=400, seed=7)

    assert result["intervals"]["log_loss_improvement"]["lower"] <= 0
    assert result["intervals"]["balanced_accuracy"]["lower"] <= 1 / 3 <= result["intervals"]["balanced_accuracy"]["upper"]


def test_verdict_requires_the_intervals_to_support_it():
    test = {"log_loss": 1.05, "balanced_accuracy": 0.40}
    baseline = {"log_loss": 1.10}
    walk_forward = {"balanced_accuracy": {"mean": 0.39}}
    supported = {"log_loss_improvement": {"lower": 0.01, "upper": 0.09}, "balanced_accuracy": {"lower": 0.36, "upper": 0.44}}
    lucky = {"log_loss_improvement": {"lower": -0.01, "upper": 0.11}, "balanced_accuracy": {"lower": 0.32, "upper": 0.48}}

    assert _verdict(test, baseline, walk_forward, supported)[0] == "BEATS_BASELINE"
    verdict, reasons = _verdict(test, baseline, walk_forward, lucky)
    assert verdict == "NO_SKILL_DEMONSTRATED" and len(reasons) == 2 and "includes zero" in reasons[0]


def test_training_records_intervals_stability_and_importance_agreement(trained):
    settings, config, _, report = trained
    metadata = ModelStore(settings.artifact_dir).metadata(report["model_versions"]["xgboost"])

    intervals = metadata["test_confidence_intervals"]
    assert intervals["method"] == "moving block bootstrap" and intervals["block_rows"] == config.horizon_candles * 5
    assert set(intervals["intervals"]) == {"accuracy", "balanced_accuracy", "log_loss", "log_loss_improvement"}
    stability = metadata["walk_forward"]["stability"]
    assert stability["folds"] == config.walk_forward_folds and 0 <= stability["folds_above_chance"] <= stability["folds"]
    importance = metadata["walk_forward"]["feature_importance_stability"]
    assert importance["folds"] == config.walk_forward_folds and -1 <= importance["mean_rank_correlation"] <= 1
    assert len(importance["features"]) == 10 and all(0 <= f["folds_in_top"] <= importance["folds"] for f in importance["features"])
    assert [row["threshold"] for row in metadata["threshold_table"]] == [0.35, 0.4, 0.45, 0.5, 0.55, 0.6]
    # A random walk must not be reported as skill once uncertainty is taken into account.
    assert metadata["evaluation_verdict"] == "NO_SKILL_DEMONSTRATED"


def test_prediction_is_wait_whenever_the_model_is_not_eligible():
    config = PipelineConfig()
    eligible = {"is_demo_data": False, "evaluation_verdict": "BEATS_BASELINE", "calibration": {"quality": "ACCEPTABLE"}}
    passing = {"variants": [{"is_primary": True, "verdict": "CONSISTENT_EDGE"}]}
    assert Predictor._decide(UP, 0.7, eligible, config, stale=False, walk_forward=passing)[0] == "UP"
    blockers = [
        dict(metadata={**eligible, "is_demo_data": True}),
        dict(metadata={**eligible, "evaluation_verdict": "NO_SKILL_DEMONSTRATED"}),
        dict(metadata={**eligible, "calibration": {"quality": "POOR"}}),
        dict(stale=True),
        dict(walk_forward=None),
        dict(confidence=0.40),
        dict(top=SIDEWAYS),
    ]
    for blocker in blockers:
        arguments = {"top": UP, "confidence": 0.7, "metadata": eligible, "stale": False, "walk_forward": passing, **blocker}
        decision, reasons = Predictor._decide(arguments["top"], arguments["confidence"], arguments["metadata"], config,
                                              stale=arguments["stale"], walk_forward=arguments["walk_forward"])
        assert decision == "WAIT" and reasons, blocker
