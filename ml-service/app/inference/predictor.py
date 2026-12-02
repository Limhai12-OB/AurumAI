"""Generates a prediction from the active model and the newest completed candles.

There is no fallback: when the model, the data or the feature schema is not usable the result
says so explicitly and carries no probabilities.
"""
from __future__ import annotations

from datetime import datetime, timezone

import numpy as np
import pandas as pd

from app.artifacts.store import IncompatibleArtifactError, ModelStore
from app.backtest.walk_forward import latest_report
from app.config import BASE_TIMEFRAME, CLASSES, DOWN, HIGHER_TIMEFRAMES, SIDEWAYS, UP, PipelineConfig, Settings
from app.data.loader import CandleSource
from app.dataset.builder import feature_frame, prepare_candles
from app.features import indicators as ind
from app.features.engineering import FEATURE_NAMES, FEATURE_SCHEMA_VERSION
from app.labels.targets import threshold_return
from app.models.factory import predict_proba

#: Newest candles loaded per timeframe. Long EMAs keep a trace of where they were started, which
#: fades by (1 − 2/(n+1)) per candle; these windows make that trace smaller than 1e-9 of the
#: starting offset, so inference features equal training features to numerical precision.
LOOKBACK = {"15m": 3000, "1h": 1000, "4h": 800}

OK, DEMO, STALE_DATA = "OK", "DEMO", "STALE_DATA"
INSUFFICIENT_DATA, MODEL_UNAVAILABLE = "INSUFFICIENT_DATA", "MODEL_UNAVAILABLE"


def _unavailable(status: str, message: str, metadata: dict | None = None) -> dict:
    return {
        "prediction_status": status, "message": message, "prediction": None, "decision": None,
        "decision_reasons": [], "probabilities": None,
        "model_version": metadata.get("model_version") if metadata else None,
        "model_type": metadata.get("model_type") if metadata else None,
    }


class Predictor:
    def __init__(self, settings: Settings, store: ModelStore, source: CandleSource):
        self.settings = settings
        self.store = store
        self.source = source

    def predict(self, requested_source: str | None = None, now: datetime | None = None) -> dict:
        try:
            active = self.store.load_active()
        except IncompatibleArtifactError as error:
            # A damaged or incomplete artifact means "no usable model", never a guessed prediction.
            return _unavailable(MODEL_UNAVAILABLE, f"The active model cannot be used: {error}")
        if active is None:
            return _unavailable(MODEL_UNAVAILABLE, "No model has been promoted. Train and promote a model first.")
        bundle, metadata = active

        if metadata["feature_names"] != FEATURE_NAMES or metadata["feature_schema_version"] != FEATURE_SCHEMA_VERSION:
            return _unavailable(MODEL_UNAVAILABLE, "The active model was trained with a different feature schema "
                                                   "than this service computes. Retrain or promote a compatible model.", metadata)
        data_source = metadata["data_source"]
        if requested_source and requested_source.upper() != data_source:
            return _unavailable(MODEL_UNAVAILABLE, f"The active model was trained on {data_source} data but the "
                                                   f"application is serving {requested_source.upper()} data. A model is only "
                                                   "applied to the data source it was trained on.", metadata)

        config = PipelineConfig(**metadata["config"])
        raw = {tf: self.source.load(data_source, tf, latest=LOOKBACK[tf]) for tf in (BASE_TIMEFRAME, *HIGHER_TIMEFRAMES)}
        cleaned, _ = prepare_candles(raw)
        base = cleaned[BASE_TIMEFRAME]
        if base.empty:
            return _unavailable(INSUFFICIENT_DATA, f"No completed {BASE_TIMEFRAME} candles are stored for {data_source}.", metadata)

        features = feature_frame(cleaned, config)
        last = features.iloc[-1]
        missing = [name for name in FEATURE_NAMES if not np.isfinite(last[name])]
        if missing:
            return _unavailable(INSUFFICIENT_DATA, f"{len(missing)} features cannot be calculated from the stored history "
                                                   f"(e.g. {', '.join(missing[:4])}). More candles are needed.", metadata)

        raw_proba = predict_proba(bundle["model"], last[FEATURE_NAMES].to_numpy(dtype=float).reshape(1, -1))
        proba = bundle["calibrator"].transform(raw_proba)[0]
        proba = proba / proba.sum()

        atr = ind.atr(base["high"].to_numpy(float), base["low"].to_numpy(float), base["close"].to_numpy(float), config.atr_period)
        threshold = float(threshold_return(atr[-1:], base["close"].to_numpy(float)[-1:], config)[0])
        decision_time: pd.Timestamp = last["decision_time"]
        now = now or datetime.now(timezone.utc)
        age_minutes = (now - decision_time.to_pydatetime()).total_seconds() / 60

        is_demo = data_source == "DEMO"
        stale = not is_demo and age_minutes > self.settings.max_data_age_minutes
        status = DEMO if is_demo else STALE_DATA if stale else OK
        top = int(np.argmax(proba))
        walk_forward = latest_report(self.settings.artifact_dir, data_source)
        decision, reasons = self._decide(top, float(proba[top]), metadata, config, stale, walk_forward)

        return {
            "prediction_status": status,
            "message": ("Demo prediction: the model was trained on, and is applied to, simulated data." if is_demo
                        else f"The newest completed candle closed {age_minutes:.0f} minutes ago; the prediction may be out of date."
                        if stale else "Prediction generated from the newest completed candle."),
            "symbol": config.symbol, "timeframe": config.timeframe,
            "prediction_horizon_candles": config.horizon_candles,
            "prediction_horizon_minutes": config.horizon_minutes,
            "prediction": CLASSES[top],
            "decision": decision, "decision_reasons": reasons,
            "decision_threshold": config.decision_threshold,
            "probabilities": {"up": float(proba[UP]), "down": float(proba[DOWN]), "sideways": float(proba[SIDEWAYS])},
            "reference_price": float(last["close"]),
            "target_threshold_return": threshold,
            "model_version": metadata["model_version"], "model_type": metadata["model_type"],
            "model_data_source": data_source,
            "feature_schema_version": metadata["feature_schema_version"],
            "calibration_status": ("CALIBRATED_" + metadata["calibration"]["method"].upper()
                                   if metadata["calibration"]["method"] != "none" else "UNCALIBRATED"),
            "calibration_quality": metadata["calibration"]["quality"],
            "evaluation_verdict": metadata["evaluation_verdict"],
            "timestamp": now.isoformat(),
            "data_timestamp": decision_time.isoformat(),
            "target_timestamp": (decision_time + pd.Timedelta(minutes=config.horizon_minutes)).isoformat(),
        }

    @staticmethod
    def _decide(top: int, confidence: float, metadata: dict, config: PipelineConfig, stale: bool,
                walk_forward: dict | None = None) -> tuple[str, list[str]]:
        """UP or DOWN only when every gate passes; otherwise WAIT with the reasons."""
        reasons = []
        if metadata.get("is_demo_data"):
            reasons.append("The model was trained on simulated demo data, so it never issues a directional call.")
        if stale:
            reasons.append("Market data is stale.")
        if metadata["evaluation_verdict"] != "BEATS_BASELINE":
            reasons.append("The model did not demonstrate skill over the baseline in evaluation.")
        # Beating a classification baseline is not enough: the calls must also have held up when
        # traded block by block out of sample.
        primary = next((v for v in (walk_forward or {}).get("variants", []) if v.get("is_primary")), None)
        if primary is None:
            reasons.append("No walk-forward backtest of this model's calls has been run on this data source.")
        elif primary["verdict"] != "CONSISTENT_EDGE":
            reasons.append("The model's calls showed no consistent edge in the walk-forward backtest.")
        if metadata["calibration"]["quality"] != "ACCEPTABLE":
            reasons.append("The model's probabilities are poorly calibrated.")
        if top not in (UP, DOWN):
            reasons.append("The most likely class is SIDEWAYS.")
        elif confidence < config.decision_threshold:
            reasons.append(f"The {CLASSES[top]} probability {confidence:.0%} is below the decision threshold "
                           f"{config.decision_threshold:.0%}.")
        if reasons:
            return "WAIT", reasons
        return CLASSES[top], [f"{CLASSES[top]} probability {confidence:.0%} meets the decision threshold "
                              f"{config.decision_threshold:.0%} and the model passed its quality gates."]
