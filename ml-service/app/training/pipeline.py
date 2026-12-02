"""End-to-end training workflow: load → validate → dataset → split → fit → calibrate →
walk-forward → test evaluation → report → candidate artifacts. Nothing is promoted here."""
from __future__ import annotations

import platform
from datetime import datetime, timezone
from importlib.metadata import version as package_version

import numpy as np
import pandas as pd

from app.artifacts.store import ModelStore
from app.config import BASE_TIMEFRAME, CLASSES, HIGHER_TIMEFRAMES, PipelineConfig, Settings
from app.data.loader import CandleSource, resolve_data_source
from app.dataset.builder import Dataset, InsufficientDataError, build_dataset
from app.evaluation.bootstrap import block_bootstrap
from app.evaluation.metrics import evaluate, threshold_table
from app.evaluation.report import write_report
from app.evaluation.splits import Split, chronological_split
from app.evaluation.walk_forward import run_walk_forward
from app.features.engineering import FEATURE_NAMES
from app.models.calibration import ProbabilityCalibrator, select_calibrator
from app.models.factory import MODEL_LABELS, MODEL_TYPES, build_model, feature_importance, predict_proba

VERSION_PREFIX = {"logreg": "lr", "xgboost": "xgb"}
#: Calibration is called acceptable when the test-set expected calibration error is at most this.
MAX_ACCEPTABLE_ECE = 0.05
#: Balanced accuracy must beat chance (1/3) by this margin on test and in walk-forward.
SKILL_MARGIN = 0.02
THRESHOLD_GRID = [0.35, 0.40, 0.45, 0.50, 0.55, 0.60]

LIMITATIONS = [
    "Predicted classes are statistical labels over a fixed horizon, not trade recommendations.",
    "Classification accuracy is not profitability: spreads, slippage and position sizing are not modelled.",
    "Labels of neighbouring rows overlap, so the effective number of independent observations is "
    "roughly the row count divided by the horizon.",
    "No hyperparameter search was run; parameters are sensible defaults, not optimised values.",
    "Session features use fixed UTC windows and ignore daylight-saving shifts.",
    "Volume is not used because the data source provides no reliable volume for spot gold.",
]


def load_raw(source: CandleSource, data_source: str) -> dict[str, pd.DataFrame]:
    return {tf: source.load(data_source, tf) for tf in (BASE_TIMEFRAME, *HIGHER_TIMEFRAMES)}


def library_versions() -> dict:
    names = ("numpy", "pandas", "scikit-learn", "xgboost", "joblib")
    return {"python": platform.python_version(), **{n: package_version(n) for n in names}}


def _segment(dataset: Dataset, part: slice) -> dict:
    frame = dataset.frame.iloc[part]
    counts = np.bincount(frame["label"].to_numpy(), minlength=len(CLASSES))
    return {"rows": int(len(frame)), "start": frame["time"].iloc[0].isoformat(), "end": frame["time"].iloc[-1].isoformat(),
            "class_distribution": {name: int(counts[i]) for i, name in enumerate(CLASSES)}}


def _verdict(test: dict, majority_test: dict, walk_forward_summary: dict, intervals: dict | None = None) -> tuple[str, list[str]]:
    """BEATS_BASELINE only when point estimates clear the bar AND the block-bootstrap intervals
    exclude "no better than the baseline". A lucky point estimate is not enough."""
    chance = 1.0 / len(CLASSES)
    reasons = []
    if intervals is not None:
        improvement, accuracy = intervals["log_loss_improvement"], intervals["balanced_accuracy"]
        if not improvement["lower"] > 0:
            reasons.append(f"The 95% interval for the log-loss improvement over the baseline "
                           f"[{improvement['lower']:+.4f}, {improvement['upper']:+.4f}] includes zero.")
        if not accuracy["lower"] > chance:
            reasons.append(f"The 95% interval for test balanced accuracy "
                           f"[{accuracy['lower']:.3f}, {accuracy['upper']:.3f}] includes chance ({chance:.3f}).")
    if not test["log_loss"] < majority_test["log_loss"]:
        reasons.append(f"Test log loss {test['log_loss']:.4f} is not below the majority baseline "
                       f"{majority_test['log_loss']:.4f}.")
    if not test["balanced_accuracy"] > chance + SKILL_MARGIN:
        reasons.append(f"Test balanced accuracy {test['balanced_accuracy']:.3f} is not above chance "
                       f"({chance:.3f}) by {SKILL_MARGIN:.2f}.")
    wf_mean = walk_forward_summary["balanced_accuracy"]["mean"]
    if not wf_mean > chance + SKILL_MARGIN:
        reasons.append(f"Walk-forward mean balanced accuracy {wf_mean:.3f} is not above chance by {SKILL_MARGIN:.2f}.")
    if reasons:
        return "NO_SKILL_DEMONSTRATED", reasons
    return "BEATS_BASELINE", ["Beats the majority baseline on test log loss and exceeds chance in walk-forward "
                              "and on the test set, with block-bootstrap intervals that exclude no improvement. "
                              "This is evidence of a classification signal, not of profitability."]


def run_training(settings: Settings, config: PipelineConfig, source: CandleSource,
                 requested_source: str | None = None, save: bool = True) -> dict:
    """Runs the whole workflow and returns the report dictionary."""
    data_source = resolve_data_source(source, requested_source or settings.data_source)
    dataset = build_dataset(load_raw(source, data_source), config, data_source)
    rows = len(dataset.frame)
    if rows < config.min_training_rows:
        raise InsufficientDataError(
            f"Only {rows} labelled rows are available from source {data_source} "
            f"({dataset.metadata['candle_count']} clean 15m candles); at least {config.min_training_rows} "
            "are required. Collect more history (see README, 'Historical backfill') before training.")

    X, y, times = dataset.X, dataset.y, dataset.frame["time"]
    split: Split = chronological_split(rows, config.train_fraction, config.validation_fraction, config.horizon_candles)
    run_id = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")

    # Walk-forward uses only the development rows (train + validation); the test rows stay untouched.
    development = slice(0, split.validation.stop)
    walk_forward = run_walk_forward(X[development], y[development], times.iloc[development].reset_index(drop=True), config)

    models, results, calibrated = {}, {}, {}
    for model_type in MODEL_TYPES:
        model = build_model(model_type, config).fit(X[split.train], y[split.train])
        proba = {name: predict_proba(model, X[part]) for name, part in
                 (("train", split.train), ("validation", split.validation), ("test", split.test))}
        if model_type == "majority":
            calibrator, selection = ProbabilityCalibrator("none"), {"selected": "none"}
        else:
            calibrator, selection = select_calibrator(proba["validation"], y[split.validation], config.horizon_candles)
        calibrated_test = calibrator.transform(proba["test"])

        # Decision thresholds are examined on validation rows the calibrator has not seen.
        half = len(y[split.validation]) // 2
        holdout_calibrator = ProbabilityCalibrator(selection["selected"]).fit(
            proba["validation"][:max(half - config.horizon_candles, 1)], y[split.validation][:max(half - config.horizon_candles, 1)])
        thresholds = threshold_table(y[split.validation][half:], holdout_calibrator.transform(proba["validation"][half:]), THRESHOLD_GRID)

        models[model_type] = (model, calibrator)
        calibrated[model_type] = calibrated_test
        results[model_type] = {
            "train": evaluate(y[split.train], proba["train"], include_reliability=False),
            "validation": evaluate(y[split.validation], proba["validation"], include_reliability=False),
            "test_uncalibrated": evaluate(y[split.test], proba["test"]),
            "test": evaluate(y[split.test], calibrated_test),
            "calibration_selection": selection,
            "threshold_table": thresholds,
        }

    majority_test = results["majority"]["test"]
    comparison = []
    for model_type in MODEL_TYPES:
        r, wf = results[model_type], walk_forward["summary"][model_type]
        if model_type == "majority":
            verdict, reasons = "BASELINE", []
        else:
            # Model and baseline are resampled together, so the interval is for their difference.
            r["test_confidence_intervals"] = block_bootstrap(
                y[split.test], calibrated[model_type], calibrated["majority"], config.horizon_candles, seed=config.random_seed)
            verdict, reasons = _verdict(r["test"], majority_test, wf, r["test_confidence_intervals"]["intervals"])
        r["verdict"], r["verdict_reasons"] = verdict, reasons
        keys = ("accuracy", "balanced_accuracy", "macro_f1", "log_loss", "brier_score", "expected_calibration_error")
        comparison.append({
            "model_type": model_type, "label": MODEL_LABELS[model_type],
            "calibration": r["calibration_selection"]["selected"],
            "validation": {k: r["validation"][k] for k in keys},
            "test": {k: r["test"][k] for k in keys},
            "walk_forward_mean": {k: wf[k]["mean"] for k in wf},
            "verdict": verdict,
        })

    shared = {
        "run_id": run_id,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "data_source": data_source,
        "is_demo_data": data_source == "DEMO",
        "dataset_version": dataset.metadata["dataset_version"],
        "dataset_range": {"start": dataset.metadata["start"], "end": dataset.metadata["end"]},
        "dataset_rows": rows,
        "candle_count": dataset.metadata["candle_count"],
        "symbol": config.symbol, "timeframe": config.timeframe,
        "horizon_candles": config.horizon_candles, "horizon_minutes": config.horizon_minutes,
        "feature_schema_version": dataset.metadata["feature_schema_version"],
        "feature_names": FEATURE_NAMES,
        "features": dataset.metadata["features"],
        "target": {**dataset.metadata["label_definition"], "threshold_atr_multiple": config.threshold_atr_multiple,
                   "atr_period": config.atr_period, "horizon_gap_tolerance_candles": config.horizon_gap_tolerance_candles},
        "class_distribution": dataset.metadata["class_distribution"],
        "split": {"method": "chronological", "purge_rows": split.purge,
                  "train": _segment(dataset, split.train), "validation": _segment(dataset, split.validation),
                  "test": _segment(dataset, split.test)},
        "config": config.model_dump(),
        "random_seed": config.random_seed,
        "decision_threshold": config.decision_threshold,
        "comparison": comparison,
        "library_versions": library_versions(),
        "limitations": LIMITATIONS + ([
            "TRAINED ON SIMULATED DEMO DATA. Any pattern the model finds (for example the simulator's built-in "
            "session volatility cycle) is a property of the simulator, not of gold. This model demonstrates the "
            "pipeline only and says nothing about real XAUUSD."] if data_source == "DEMO" else []),
    }

    artifacts = {}
    for model_type in ("logreg", "xgboost"):
        model, calibrator = models[model_type]
        r = results[model_type]
        importance = feature_importance(model, model_type)
        ranked = sorted(zip(FEATURE_NAMES, importance.tolist()), key=lambda item: item[1], reverse=True)
        ece = r["test"]["expected_calibration_error"]
        version = f"{VERSION_PREFIX[model_type]}-{run_id}"
        metadata = {
            "model_version": version, "model_type": model_type, "model_label": MODEL_LABELS[model_type],
            "status": "CANDIDATE", **shared,
            "hyperparameters": config.logreg_params if model_type == "logreg" else config.xgb_params,
            "metrics": {"train": r["train"], "validation": r["validation"], "test": r["test"],
                        "test_uncalibrated": r["test_uncalibrated"], "majority_baseline_test": majority_test},
            "test_confidence_intervals": r["test_confidence_intervals"],
            "calibration": {
                "method": r["calibration_selection"]["selected"],
                "fitted_on": "validation split",
                "selection": r["calibration_selection"],
                "test_expected_calibration_error": ece,
                "quality": "ACCEPTABLE" if ece <= MAX_ACCEPTABLE_ECE else "POOR",
                "max_acceptable_ece": MAX_ACCEPTABLE_ECE,
            },
            "walk_forward": {**{k: walk_forward[k] for k in ("method", "folds", "min_train_fraction", "purge_rows", "probabilities")},
                             "summary": walk_forward["summary"][model_type],
                             "stability": walk_forward["stability"][model_type],
                             "feature_importance_stability": walk_forward["feature_importance_stability"][model_type],
                             "majority_summary": walk_forward["summary"]["majority"],
                             "fold_results": [{**{k: f[k] for k in f if k != "models"}, **f["models"][model_type],
                                               "majority_balanced_accuracy": f["models"]["majority"]["balanced_accuracy"],
                                               "majority_log_loss": f["models"]["majority"]["log_loss"]}
                                              for f in walk_forward["fold_results"]]},
            "evaluation_verdict": r["verdict"], "verdict_reasons": r["verdict_reasons"],
            "threshold_table": r["threshold_table"],
            "feature_importance": [{"feature": name, "importance": float(value)} for name, value in ranked],
            "feature_importance_kind": "Gain share" if model_type == "xgboost" else "Standardised coefficient share",
        }
        artifacts[model_type] = {"version": version, "bundle": {"model": model, "calibrator": calibrator}, "metadata": metadata}

    report = {**shared, "dataset": dataset.metadata, "walk_forward": walk_forward,
              "results": results, "model_versions": {t: a["version"] for t, a in artifacts.items()}}
    if save:
        store = ModelStore(settings.artifact_dir)
        dataset.save(settings.artifact_dir / "datasets")
        for artifact in artifacts.values():
            store.save(artifact["version"], artifact["bundle"], artifact["metadata"])
        report["report_dir"] = str(write_report(report, {t: a["metadata"] for t, a in artifacts.items()},
                                                settings.artifact_dir / "reports" / run_id))
    return report
