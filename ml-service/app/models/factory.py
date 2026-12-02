"""Model definitions. Deliberately small and regularised: the aim is an honest benchmark, not a
tuned model. No hyperparameter search is run, so the test set is never used for tuning."""
from __future__ import annotations

import numpy as np
from sklearn.dummy import DummyClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.utils.class_weight import compute_sample_weight

from app.config import CLASSES, PipelineConfig

MODEL_TYPES = ("majority", "logreg", "xgboost")
MODEL_LABELS = {"majority": "Majority-class baseline", "logreg": "Logistic Regression", "xgboost": "XGBoost"}


class XGBoostModel:
    """XGBoost multiclass classifier with balanced sample weights (so the minority classes are
    not ignored). Wrapped so every model exposes the same fit / predict_proba interface."""

    def __init__(self, params: dict, seed: int):
        from xgboost import XGBClassifier

        self.model = XGBClassifier(
            objective="multi:softprob", num_class=len(CLASSES), tree_method="hist",
            random_state=seed, n_jobs=4, verbosity=0, **params,
        )

    def fit(self, X: np.ndarray, y: np.ndarray) -> "XGBoostModel":
        # XGBoost needs labels 0..k-1 with no holes, so a fold that lacks a class (say, no SIDEWAYS
        # rows) is fitted on re-indexed labels and mapped back to the full class order afterwards.
        self.classes_ = np.unique(y)
        positions = np.searchsorted(self.classes_, y)
        self.model.set_params(num_class=len(self.classes_))
        self.model.fit(X, positions, sample_weight=compute_sample_weight("balanced", y))
        return self

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        return self.model.predict_proba(X)

    def feature_importance(self) -> np.ndarray:
        """Gain-based importance, normalised to sum to 1."""
        return np.asarray(self.model.feature_importances_, dtype=float)


class SingleClassGuard:
    """Wraps a model so that a training set containing only one class is handled by predicting
    that class with certainty, instead of crashing deep inside the estimator. With two or more
    classes the wrapped model is used unchanged."""

    def __init__(self, model):
        self.model = model
        self.constant_class: int | None = None

    def fit(self, X: np.ndarray, y: np.ndarray) -> "SingleClassGuard":
        present = np.unique(y)
        if len(present) < 2:
            self.constant_class = int(present[0])
        else:
            self.constant_class = None
            self.model.fit(X, y)
        return self

    @property
    def classes_(self):
        return np.array([self.constant_class]) if self.constant_class is not None else self.model.classes_

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        if self.constant_class is not None:
            return np.ones((len(X), 1))
        return self.model.predict_proba(X)


def unwrap(model):
    """The underlying estimator of a (possibly guarded) model."""
    return model.model if isinstance(model, SingleClassGuard) else model


def build_model(model_type: str, config: PipelineConfig):
    if model_type == "majority":
        # Predicts the training-set class frequencies for every row.
        return DummyClassifier(strategy="prior")
    if model_type == "logreg":
        # The scaler is part of the pipeline, so it is always fitted on the training rows only.
        return SingleClassGuard(Pipeline([
            ("scale", StandardScaler()),
            ("model", LogisticRegression(random_state=config.random_seed, **config.logreg_params)),
        ]))
    if model_type == "xgboost":
        return SingleClassGuard(XGBoostModel(config.xgb_params, config.random_seed))
    raise ValueError(f"Unknown model type: {model_type}")


def predict_proba(model, X: np.ndarray) -> np.ndarray:
    """Class probabilities in CLASSES order, even if a class was absent from the training rows."""
    proba = np.asarray(model.predict_proba(X), dtype=float)
    classes = getattr(model, "classes_", None)
    if classes is not None and len(classes) != len(CLASSES):
        full = np.zeros((len(proba), len(CLASSES)))
        full[:, np.asarray(classes, dtype=int)] = proba
        proba = full
    # float32 model outputs can be off by ~1e-7; renormalise so every row sums to exactly 1.
    return proba / proba.sum(axis=1, keepdims=True)


def feature_importance(model, model_type: str) -> np.ndarray | None:
    """Importance per feature, normalised to sum to 1; None when the model has none to report
    (the baseline, or a model that only ever saw one class)."""
    if isinstance(model, SingleClassGuard) and model.constant_class is not None:
        return None
    model = unwrap(model)
    if model_type == "xgboost":
        return model.feature_importance()
    if model_type == "logreg":
        # Mean absolute standardised coefficient across classes, normalised to sum to 1.
        weights = np.abs(model.named_steps["model"].coef_).mean(axis=0)
        return weights / weights.sum() if weights.sum() > 0 else weights
    return None
