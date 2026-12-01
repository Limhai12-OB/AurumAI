"""Probability calibration fitted on validation data only.

Each class is calibrated one-vs-rest — a sigmoid (Platt scaling on the logit of the model
probability) or an isotonic regression — and the rows are renormalised to sum to 1. The method is
chosen on held-out validation rows; the test set is never used here.
"""
from __future__ import annotations

import numpy as np
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import log_loss

from app.config import CLASSES

METHODS = ("none", "sigmoid", "isotonic")
_EPS = 1e-6


def _logit(p: np.ndarray) -> np.ndarray:
    clipped = np.clip(p, _EPS, 1 - _EPS)
    return np.log(clipped / (1 - clipped))


def normalise(proba: np.ndarray) -> np.ndarray:
    proba = np.clip(np.asarray(proba, dtype=float), 0.0, None)
    totals = proba.sum(axis=1, keepdims=True)
    uniform = np.full_like(proba, 1.0 / proba.shape[1])
    return np.where(totals > 0, proba / np.where(totals > 0, totals, 1.0), uniform)


class ProbabilityCalibrator:
    def __init__(self, method: str = "none"):
        if method not in METHODS:
            raise ValueError(f"Unknown calibration method: {method}")
        self.method = method
        self._models: list = []

    def fit(self, proba: np.ndarray, y: np.ndarray) -> "ProbabilityCalibrator":
        self._models = []
        if self.method == "none":
            return self
        for k in range(len(CLASSES)):
            target = (y == k).astype(int)
            if target.min() == target.max():
                self._models.append(None)  # class absent (or universal) in the calibration rows
            elif self.method == "sigmoid":
                self._models.append(LogisticRegression(C=1e6, max_iter=1000).fit(_logit(proba[:, [k]]), target))
            else:
                self._models.append(IsotonicRegression(y_min=0.0, y_max=1.0, out_of_bounds="clip").fit(proba[:, k], target))
        return self

    def transform(self, proba: np.ndarray) -> np.ndarray:
        proba = np.asarray(proba, dtype=float)
        if self.method == "none":
            return normalise(proba)
        out = np.empty_like(proba)
        for k, model in enumerate(self._models):
            if model is None:
                out[:, k] = proba[:, k]
            elif self.method == "sigmoid":
                out[:, k] = model.predict_proba(_logit(proba[:, [k]]))[:, 1]
            else:
                out[:, k] = model.predict(proba[:, k])
        return normalise(out)


def select_calibrator(proba_val: np.ndarray, y_val: np.ndarray, purge: int) -> tuple[ProbabilityCalibrator, dict]:
    """Chooses the method with the lowest log loss on the second half of validation after fitting
    on the first half (with a purge gap between them), then refits it on all validation rows."""
    half = len(y_val) // 2
    fit_slice, check_slice = slice(0, max(half - purge, 1)), slice(half, len(y_val))
    scores: dict[str, float] = {}
    labels = list(range(len(CLASSES)))
    for method in METHODS:
        calibrator = ProbabilityCalibrator(method).fit(proba_val[fit_slice], y_val[fit_slice])
        scores[method] = float(log_loss(y_val[check_slice], calibrator.transform(proba_val[check_slice]), labels=labels))
    best = min(scores, key=scores.get)
    final = ProbabilityCalibrator(best).fit(proba_val, y_val)
    return final, {"selected": best, "holdout_log_loss": scores,
                   "fit_rows": int(fit_slice.stop), "holdout_rows": int(len(y_val) - half)}
