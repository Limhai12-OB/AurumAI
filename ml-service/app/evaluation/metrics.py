"""Evaluation metrics for three-class probability forecasts."""
from __future__ import annotations

import numpy as np
from sklearn.metrics import (
    accuracy_score, balanced_accuracy_score, confusion_matrix, log_loss, precision_recall_fscore_support,
)

from app.config import CLASSES

_LABELS = list(range(len(CLASSES)))


def brier_score(y: np.ndarray, proba: np.ndarray) -> float:
    """Multiclass Brier score: mean squared distance between the forecast and the one-hot outcome (0–2)."""
    onehot = np.eye(len(CLASSES))[y]
    return float(np.mean(np.sum((proba - onehot) ** 2, axis=1)))


def reliability(y: np.ndarray, proba: np.ndarray, bins: int = 10) -> tuple[float, list[dict]]:
    """Expected calibration error of the top-class probability, with the per-bin table behind it."""
    confidence = proba.max(axis=1)
    correct = (proba.argmax(axis=1) == y).astype(float)
    edges = np.linspace(0.0, 1.0, bins + 1)
    table, ece = [], 0.0
    for low, high in zip(edges[:-1], edges[1:]):
        mask = (confidence > low) & (confidence <= high) if low > 0 else (confidence >= low) & (confidence <= high)
        if not mask.any():
            continue
        mean_confidence, hit_rate = float(confidence[mask].mean()), float(correct[mask].mean())
        ece += abs(hit_rate - mean_confidence) * mask.mean()
        table.append({"bin_low": round(float(low), 2), "bin_high": round(float(high), 2), "count": int(mask.sum()),
                      "mean_confidence": round(mean_confidence, 4), "observed_accuracy": round(hit_rate, 4)})
    return float(ece), table


def evaluate(y: np.ndarray, proba: np.ndarray, include_reliability: bool = True) -> dict:
    predicted = proba.argmax(axis=1)
    precision, recall, f1, support = precision_recall_fscore_support(y, predicted, labels=_LABELS, zero_division=0)
    ece, table = reliability(y, proba)
    result = {
        "rows": int(len(y)),
        "accuracy": float(accuracy_score(y, predicted)),
        "balanced_accuracy": float(balanced_accuracy_score(y, predicted)) if len(np.unique(y)) > 1 else float("nan"),
        "macro_precision": float(precision.mean()),
        "macro_recall": float(recall.mean()),
        "macro_f1": float(f1.mean()),
        "log_loss": float(log_loss(y, proba, labels=_LABELS)),
        "brier_score": brier_score(y, proba),
        "expected_calibration_error": ece,
        "per_class": {
            name: {"precision": float(precision[i]), "recall": float(recall[i]), "f1": float(f1[i]), "support": int(support[i])}
            for i, name in enumerate(CLASSES)
        },
        "confusion_matrix": confusion_matrix(y, predicted, labels=_LABELS).tolist(),
        "actual_distribution": {name: int((y == i).sum()) for i, name in enumerate(CLASSES)},
        "predicted_distribution": {name: int((predicted == i).sum()) for i, name in enumerate(CLASSES)},
    }
    if include_reliability:
        result["reliability"] = table
    return result


def threshold_table(y: np.ndarray, proba: np.ndarray, thresholds: list[float]) -> list[dict]:
    """For each decision threshold: how often a directional (UP/DOWN) call would be made and how
    often it would have been the correct class. Classification precision, not trading profit."""
    from app.config import DOWN, UP

    top = proba.argmax(axis=1)
    confidence = proba.max(axis=1)
    rows = []
    for threshold in thresholds:
        directional = ((top == UP) | (top == DOWN)) & (confidence >= threshold)
        count = int(directional.sum())
        rows.append({
            "threshold": round(float(threshold), 2),
            "directional_calls": count,
            "coverage": float(directional.mean()),
            "precision": float((top[directional] == y[directional]).mean()) if count else None,
        })
    return rows
