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
        self.model.fit(X, y, sample_weight=compute_sample_weight("balanced", y))
        return self

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        return self.model.predict_proba(X)

    def feature_importance(self) -> np.ndarray:
        """Gain-based importance, normalised to sum to 1."""
        return np.asarray(self.model.feature_importances_, dtype=float)


def build_model(model_type: str, config: PipelineConfig):
    if model_type == "majority":
        # Predicts the training-set class frequencies for every row.
        return DummyClassifier(strategy="prior")
    if model_type == "logreg":
        # The scaler is part of the pipeline, so it is always fitted on the training rows only.
        return Pipeline([
            ("scale", StandardScaler()),
            ("model", LogisticRegression(random_state=config.random_seed, **config.logreg_params)),
        ])
    if model_type == "xgboost":
        return XGBoostModel(config.xgb_params, config.random_seed)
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
    if model_type == "xgboost":
        return model.feature_importance()
    if model_type == "logreg":
        # Mean absolute standardised coefficient across classes, normalised to sum to 1.
        weights = np.abs(model.named_steps["model"].coef_).mean(axis=0)
        return weights / weights.sum() if weights.sum() > 0 else weights
    return None
