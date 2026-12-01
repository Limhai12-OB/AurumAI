"""Configuration for the ML service.

``PipelineConfig`` holds everything that defines a dataset or a model (and is therefore stored
with every artifact). ``Settings`` holds deployment configuration read from the environment.
"""
from __future__ import annotations

import os
from pathlib import Path

from pydantic import BaseModel, Field

SYMBOL = "XAUUSD"
BASE_TIMEFRAME = "15m"
TIMEFRAME_MINUTES = {"5m": 5, "15m": 15, "1h": 60, "4h": 240, "1d": 1440}
HIGHER_TIMEFRAMES = ("1h", "4h")

# Class encoding used everywhere (labels, probability columns, confusion matrices).
CLASSES = ("DOWN", "SIDEWAYS", "UP")
DOWN, SIDEWAYS, UP = 0, 1, 2


class PipelineConfig(BaseModel):
    """Experimental configuration. These are starting values, not validated trading parameters."""

    symbol: str = SYMBOL
    timeframe: str = BASE_TIMEFRAME

    # --- Target -------------------------------------------------------------------------
    horizon_candles: int = Field(12, ge=1, le=96)
    #: threshold_return = threshold_atr_multiple * ATR / close * sqrt(horizon_candles)
    threshold_atr_multiple: float = Field(0.3, gt=0, le=5)
    atr_period: int = 14
    #: The candle `horizon_candles` ahead may start this many candles later than nominal
    #: (covers the daily maintenance break) before the row is excluded as spanning a gap.
    horizon_gap_tolerance_candles: int = Field(4, ge=0)

    # --- Splits -------------------------------------------------------------------------
    train_fraction: float = Field(0.70, gt=0, lt=1)
    validation_fraction: float = Field(0.15, gt=0, lt=1)
    walk_forward_folds: int = Field(5, ge=2, le=20)
    walk_forward_min_train_fraction: float = Field(0.4, gt=0, lt=1)
    #: Below this many labelled rows training is refused rather than producing an unreliable model.
    min_training_rows: int = 5000

    # --- Models -------------------------------------------------------------------------
    random_seed: int = 42
    logreg_params: dict = Field(default_factory=lambda: {"C": 0.1, "max_iter": 2000, "class_weight": "balanced"})
    xgb_params: dict = Field(default_factory=lambda: {
        "n_estimators": 300, "max_depth": 3, "learning_rate": 0.03, "subsample": 0.8,
        "colsample_bytree": 0.8, "min_child_weight": 20, "reg_lambda": 5.0, "gamma": 0.5,
    })

    # --- Decision -----------------------------------------------------------------------
    #: Minimum calibrated probability for UP/DOWN to be reported as a directional lean.
    decision_threshold: float = Field(0.45, gt=0.34, lt=1)

    @property
    def horizon_minutes(self) -> int:
        return self.horizon_candles * TIMEFRAME_MINUTES[self.timeframe]

    @classmethod
    def from_env(cls) -> "PipelineConfig":
        overrides = {}
        for env, field, cast in (
            ("ML_HORIZON_CANDLES", "horizon_candles", int),
            ("ML_TARGET_ATR_MULTIPLE", "threshold_atr_multiple", float),
            ("ML_DECISION_THRESHOLD", "decision_threshold", float),
            ("ML_RANDOM_SEED", "random_seed", int),
            ("ML_MIN_TRAINING_ROWS", "min_training_rows", int),
        ):
            if os.environ.get(env):
                overrides[field] = cast(os.environ[env])
        return cls(**overrides)


class Settings(BaseModel):
    database_url: str = "postgresql://aurumai:aurumai@localhost:5432/aurumai"
    artifact_dir: Path = Path("artifacts")
    #: TWELVE_DATA, DEMO, or auto (TWELVE_DATA when it has candles, otherwise DEMO).
    data_source: str = "auto"
    #: A prediction is flagged stale when the newest completed candle closed longer ago than this.
    max_data_age_minutes: int = 45

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            database_url=os.environ.get("ML_DATABASE_URL", cls.model_fields["database_url"].default),
            artifact_dir=Path(os.environ.get("ML_ARTIFACT_DIR", "artifacts")),
            data_source=os.environ.get("ML_DATA_SOURCE", "auto"),
            max_data_age_minutes=int(os.environ.get("ML_MAX_DATA_AGE_MINUTES", "45")),
        )
