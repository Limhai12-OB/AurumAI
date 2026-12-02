"""Block-bootstrap confidence intervals for metrics on time-ordered predictions.

Rows are not independent: each label covers the next ``horizon`` candles, so neighbouring rows
share most of their outcome, and volatility clusters. Resampling single rows would make every
interval far too narrow. Instead whole contiguous blocks are resampled with replacement (moving
block bootstrap), which keeps the dependence inside a block intact.

The intervals describe sampling uncertainty over this one test period. They do not cover the
risk that a different period behaves differently.
"""
from __future__ import annotations

import numpy as np
from sklearn.metrics import balanced_accuracy_score, log_loss

from app.config import CLASSES

_LABELS = list(range(len(CLASSES)))
DEFAULT_RESAMPLES = 1000
#: Block length as a multiple of the forecast horizon.
BLOCK_HORIZON_MULTIPLE = 5


def _row_log_loss(y: np.ndarray, proba: np.ndarray) -> np.ndarray:
    return -np.log(np.clip(proba[np.arange(len(y)), y], 1e-15, 1.0))


def block_bootstrap(y: np.ndarray, proba: np.ndarray, baseline_proba: np.ndarray, horizon: int,
                    resamples: int = DEFAULT_RESAMPLES, seed: int = 42, confidence: float = 0.95) -> dict:
    """Percentile intervals for accuracy, balanced accuracy, log loss and the log-loss improvement
    over the baseline (baseline − model, positive = model better; the two are resampled together)."""
    n = len(y)
    block = max(1, min(n, horizon * BLOCK_HORIZON_MULTIPLE))
    blocks_needed = int(np.ceil(n / block))
    starts_available = n - block + 1
    rng = np.random.default_rng(seed)

    predicted = proba.argmax(axis=1)
    correct = (predicted == y).astype(float)
    model_loss, baseline_loss = _row_log_loss(y, proba), _row_log_loss(y, baseline_proba)
    offsets = np.arange(block)

    samples = {"accuracy": [], "balanced_accuracy": [], "log_loss": [], "log_loss_improvement": []}
    for _ in range(resamples):
        starts = rng.integers(0, starts_available, size=blocks_needed)
        index = (starts[:, None] + offsets[None, :]).ravel()[:n]
        samples["accuracy"].append(correct[index].mean())
        samples["log_loss"].append(model_loss[index].mean())
        samples["log_loss_improvement"].append(baseline_loss[index].mean() - model_loss[index].mean())
        resampled_truth = y[index]
        samples["balanced_accuracy"].append(
            balanced_accuracy_score(resampled_truth, predicted[index]) if len(np.unique(resampled_truth)) > 1 else np.nan)

    alpha = (1 - confidence) / 2
    point = {
        "accuracy": float(correct.mean()),
        "balanced_accuracy": float(balanced_accuracy_score(y, predicted)) if len(np.unique(y)) > 1 else float("nan"),
        "log_loss": float(log_loss(y, proba, labels=_LABELS)),
        "log_loss_improvement": float(baseline_loss.mean() - model_loss.mean()),
    }
    intervals = {}
    for name, values in samples.items():
        values = np.asarray(values, dtype=float)
        intervals[name] = {"estimate": point[name],
                           "lower": float(np.nanquantile(values, alpha)), "upper": float(np.nanquantile(values, 1 - alpha))}
    return {"method": "moving block bootstrap", "confidence": confidence, "resamples": resamples,
            "block_rows": int(block), "rows": int(n), "seed": seed, "intervals": intervals}
