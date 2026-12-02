"""Walk-forward evaluation: refit each model on an expanding history and score it on the next
unseen block. Preprocessing lives inside each model, so it is refitted per fold on that fold's
training rows only. Probabilities here are uncalibrated (calibration would need a further
hold-out inside every fold); compare ranking metrics rather than log loss across model types.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from app.config import PipelineConfig
from app.evaluation.metrics import evaluate
from app.evaluation.splits import walk_forward_folds
from app.features.engineering import FEATURE_NAMES
from app.models.factory import MODEL_TYPES, build_model, feature_importance, predict_proba

AGGREGATED = ("accuracy", "balanced_accuracy", "macro_f1", "log_loss", "brier_score")
TOP_FEATURES = 10


def _importance_stability(per_fold: list[np.ndarray], feature_count: int) -> dict | None:
    """How consistently the same features matter from fold to fold: mean and spread of each
    feature's importance, the average rank correlation between folds, and how many of the top
    features are shared by every fold. Low agreement means the ranking is mostly noise."""
    names = FEATURE_NAMES if feature_count == len(FEATURE_NAMES) else [f"feature_{i}" for i in range(feature_count)]
    if len(per_fold) < 2:
        return None
    matrix = np.vstack(per_fold)
    ranks = np.argsort(np.argsort(-matrix, axis=1), axis=1).astype(float)
    correlations = [float(np.corrcoef(ranks[i], ranks[j])[0, 1]) for i in range(len(ranks)) for j in range(i + 1, len(ranks))]
    top_sets = [set(np.argsort(-row)[:TOP_FEATURES].tolist()) for row in matrix]
    order = np.argsort(-matrix.mean(axis=0))[:TOP_FEATURES]
    return {
        "folds": len(per_fold),
        "mean_rank_correlation": float(np.nanmean(correlations)),
        "top_features_shared_by_all_folds": len(set.intersection(*top_sets)),
        "top_features_considered": TOP_FEATURES,
        "features": [{"feature": names[i], "mean_importance": float(matrix[:, i].mean()),
                      "std_importance": float(matrix[:, i].std()),
                      "folds_in_top": int(sum(i in top for top in top_sets))} for i in order],
    }


def run_walk_forward(X: np.ndarray, y: np.ndarray, times: pd.Series, config: PipelineConfig) -> dict:
    folds = walk_forward_folds(len(y), config.walk_forward_folds, config.walk_forward_min_train_fraction,
                               config.horizon_candles)
    fold_reports = []
    importances: dict[str, list[np.ndarray]] = {model_type: [] for model_type in MODEL_TYPES}
    for fold in folds:
        entry = {
            "fold": fold.number,
            "train_rows": int(fold.train.stop - fold.train.start),
            "evaluation_rows": int(fold.evaluate.stop - fold.evaluate.start),
            "train_end": times.iloc[fold.train.stop - 1].isoformat(),
            "evaluation_start": times.iloc[fold.evaluate.start].isoformat(),
            "evaluation_end": times.iloc[fold.evaluate.stop - 1].isoformat(),
            "models": {},
        }
        for model_type in MODEL_TYPES:
            model = build_model(model_type, config).fit(X[fold.train], y[fold.train])
            metrics = evaluate(y[fold.evaluate], predict_proba(model, X[fold.evaluate]), include_reliability=False)
            entry["models"][model_type] = {k: metrics[k] for k in AGGREGATED}
            importance = feature_importance(model, model_type)
            if importance is not None and len(importance) == X.shape[1]:
                importances[model_type].append(importance)
        fold_reports.append(entry)

    summary = {}
    for model_type in MODEL_TYPES:
        summary[model_type] = {}
        for metric in AGGREGATED:
            values = np.array([f["models"][model_type][metric] for f in fold_reports], dtype=float)
            summary[model_type][metric] = {"mean": float(np.nanmean(values)), "std": float(np.nanstd(values)),
                                           "min": float(np.nanmin(values)), "max": float(np.nanmax(values))}
    chance = 1.0 / 3.0
    stability, importance_stability = {}, {}
    for model_type in MODEL_TYPES:
        if model_type == "majority":
            continue
        accuracy = np.array([f["models"][model_type]["balanced_accuracy"] for f in fold_reports], dtype=float)
        loss = np.array([f["models"][model_type]["log_loss"] for f in fold_reports], dtype=float)
        baseline_loss = np.array([f["models"]["majority"]["log_loss"] for f in fold_reports], dtype=float)
        stability[model_type] = {
            "folds": len(fold_reports),
            "folds_above_chance": int((accuracy > chance).sum()),
            "folds_with_lower_log_loss_than_baseline": int((loss < baseline_loss).sum()),
            "balanced_accuracy_range": float(np.nanmax(accuracy) - np.nanmin(accuracy)),
            "worst_fold_balanced_accuracy": float(np.nanmin(accuracy)),
        }
        importance_stability[model_type] = _importance_stability(importances[model_type], X.shape[1])

    return {
        "stability": stability,
        "feature_importance_stability": importance_stability,
        "method": "expanding window",
        "folds": len(folds),
        "min_train_fraction": config.walk_forward_min_train_fraction,
        "purge_rows": config.horizon_candles,
        "probabilities": "uncalibrated",
        "fold_results": fold_reports,
        "summary": summary,
    }
