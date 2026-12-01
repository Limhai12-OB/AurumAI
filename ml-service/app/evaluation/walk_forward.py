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
from app.models.factory import MODEL_TYPES, build_model, predict_proba

AGGREGATED = ("accuracy", "balanced_accuracy", "macro_f1", "log_loss", "brier_score")


def run_walk_forward(X: np.ndarray, y: np.ndarray, times: pd.Series, config: PipelineConfig) -> dict:
    folds = walk_forward_folds(len(y), config.walk_forward_folds, config.walk_forward_min_train_fraction,
                               config.horizon_candles)
    fold_reports = []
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
        fold_reports.append(entry)

    summary = {}
    for model_type in MODEL_TYPES:
        summary[model_type] = {}
        for metric in AGGREGATED:
            values = np.array([f["models"][model_type][metric] for f in fold_reports], dtype=float)
            summary[model_type][metric] = {"mean": float(np.nanmean(values)), "std": float(np.nanstd(values)),
                                           "min": float(np.nanmin(values)), "max": float(np.nanmax(values))}
    return {
        "method": "expanding window",
        "folds": len(folds),
        "min_train_fraction": config.walk_forward_min_train_fraction,
        "purge_rows": config.horizon_candles,
        "probabilities": "uncalibrated",
        "fold_results": fold_reports,
        "summary": summary,
    }
