"""Builds the ML dataset from stored candles: clean → features → labels → exclusions → metadata.

The result is deterministic for a given set of candles and configuration; its version is a hash
of both, so the same inputs always produce the same dataset version.
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from app.config import BASE_TIMEFRAME, CLASSES, HIGHER_TIMEFRAMES, TIMEFRAME_MINUTES, PipelineConfig
from app.dataset.quality import clean_candles
from app.features.engineering import FEATURE_NAMES, FEATURE_SCHEMA_VERSION, FEATURE_SPECS, build_features
from app.labels.targets import compute_labels

META_COLUMNS = ["time", "decision_time", "target_time", "reference_price", "future_return", "threshold_return", "label"]


class InsufficientDataError(RuntimeError):
    """Raised when there is not enough validated history to do what was asked."""


@dataclass
class Dataset:
    frame: pd.DataFrame          # META_COLUMNS + FEATURE_NAMES, chronological, no NaN
    metadata: dict

    @property
    def X(self) -> np.ndarray:
        return self.frame[FEATURE_NAMES].to_numpy(dtype=float)

    @property
    def y(self) -> np.ndarray:
        return self.frame["label"].to_numpy(dtype=int)

    def save(self, directory: Path) -> Path:
        """Writes a reproducible snapshot. An existing snapshot of the same version is left as is."""
        target = directory / self.metadata["dataset_version"]
        if not (target / "metadata.json").exists():
            target.mkdir(parents=True, exist_ok=True)
            self.frame.to_csv(target / "dataset.csv.gz", index=False, compression="gzip")
            (target / "metadata.json").write_text(json.dumps(self.metadata, indent=2))
        return target


def prepare_candles(raw: dict[str, pd.DataFrame]) -> tuple[dict[str, pd.DataFrame], dict]:
    """Cleans the base and higher-timeframe candles; returns them with per-timeframe quality reports."""
    cleaned, quality = {}, {}
    for timeframe in (BASE_TIMEFRAME, *HIGHER_TIMEFRAMES):
        frame = raw.get(timeframe)
        if frame is None:
            frame = pd.DataFrame(columns=["time", "open", "high", "low", "close", "volume", "complete", "validation_status"])
        cleaned[timeframe], quality[timeframe] = clean_candles(frame, timeframe)
    return cleaned, quality


def feature_frame(cleaned: dict[str, pd.DataFrame], config: PipelineConfig) -> pd.DataFrame:
    """Candle times plus features for every base candle (labels not required). Used for inference."""
    base = cleaned[BASE_TIMEFRAME]
    features = build_features(base, {tf: cleaned[tf] for tf in HIGHER_TIMEFRAMES}, config.atr_period)
    frame = pd.DataFrame({
        "time": base["time"],
        "decision_time": base["time"] + pd.Timedelta(minutes=TIMEFRAME_MINUTES[BASE_TIMEFRAME]),
        "close": base["close"],
    })
    return pd.concat([frame, features], axis=1)


def build_dataset(raw: dict[str, pd.DataFrame], config: PipelineConfig, data_source: str) -> Dataset:
    cleaned, quality = prepare_candles(raw)
    base = cleaned[BASE_TIMEFRAME]
    if base.empty:
        raise InsufficientDataError(f"No validated, completed {BASE_TIMEFRAME} candles are stored for source {data_source}.")

    features = feature_frame(cleaned, config)
    labels = compute_labels(base, config)
    frame = pd.concat([features.drop(columns=["close"]), labels], axis=1)

    exclusions: dict[str, int] = {}
    label_excluded = frame["exclusion"].notna()
    for reason, count in frame.loc[label_excluded, "exclusion"].value_counts().items():
        exclusions[str(reason)] = int(count)
    warm_up = frame[FEATURE_NAMES].isna().any(axis=1) & ~label_excluded
    exclusions["feature_warm_up_or_missing"] = int(warm_up.sum())
    missing_by_feature = frame.loc[warm_up, FEATURE_NAMES].isna().sum()
    kept = frame[~label_excluded & ~warm_up].reset_index(drop=True)
    kept["label"] = kept["label"].astype(int)
    kept = kept[META_COLUMNS + FEATURE_NAMES]

    counts = np.bincount(kept["label"].to_numpy(), minlength=len(CLASSES)) if len(kept) else np.zeros(len(CLASSES), dtype=int)
    definition = {
        "symbol": config.symbol, "timeframe": config.timeframe, "data_source": data_source,
        "feature_schema_version": FEATURE_SCHEMA_VERSION, "feature_names": FEATURE_NAMES,
        "horizon_candles": config.horizon_candles, "threshold_atr_multiple": config.threshold_atr_multiple,
        "atr_period": config.atr_period, "horizon_gap_tolerance_candles": config.horizon_gap_tolerance_candles,
    }
    content_hash = hashlib.sha256(pd.util.hash_pandas_object(kept, index=False).to_numpy().tobytes()).hexdigest()
    version = hashlib.sha256((json.dumps(definition, sort_keys=True) + content_hash).encode()).hexdigest()[:12]

    metadata = {
        "dataset_version": version,
        "created_at": datetime.now(timezone.utc).isoformat(),
        **definition,
        "is_demo_data": data_source == "DEMO",
        "candle_count": int(len(base)),
        "rows": int(len(kept)),
        "start": kept["time"].iloc[0].isoformat() if len(kept) else None,
        "end": kept["time"].iloc[-1].isoformat() if len(kept) else None,
        "feature_count": len(FEATURE_NAMES),
        "features": [{"name": s.name, "group": s.group, "description": s.description} for s in FEATURE_SPECS],
        "label_definition": {
            "classes": list(CLASSES),
            "reference_price": "Close of the 15m candle that ends at the decision time",
            "future_price": f"Close of the candle {config.horizon_candles} candles later",
            "threshold": "threshold_atr_multiple × ATR(14) / close × sqrt(horizon_candles), all known at decision time",
            "rule": "UP if future_return > threshold; DOWN if future_return < −threshold; otherwise SIDEWAYS",
            "overlap": f"Consecutive rows share {config.horizon_candles - 1} of {config.horizon_candles} future candles; "
                       "splits are purged by the horizon.",
        },
        "class_distribution": {name: int(counts[i]) for i, name in enumerate(CLASSES)},
        "exclusions": exclusions,
        "warm_up_missing_by_feature": {k: int(v) for k, v in missing_by_feature[missing_by_feature > 0].items()},
        "quality": quality,
    }
    return Dataset(kept, metadata)
