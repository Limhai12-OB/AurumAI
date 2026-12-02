"""FastAPI application: health, model information and prediction.

Training, evaluation and promotion are CLI-only (``python -m app.cli``) and are deliberately
not exposed over HTTP. Responses use camelCase keys and never include filesystem paths.
"""
from __future__ import annotations

import logging
import re

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.artifacts.store import ModelStore
from app.backtest.runner import BacktestError, BacktestRequest, run_backtest
from app.backtest.strategies import STRATEGIES
from app.backtest.walk_forward import latest_report
from app.config import BASE_TIMEFRAME, SYMBOL, Settings
from app.data.loader import PostgresCandleSource
from app.features.engineering import FEATURE_NAMES, FEATURE_SCHEMA_VERSION
from app.inference.predictor import Predictor

log = logging.getLogger("aurumai.ml")

#: Metadata keys that are internal or bulky and are not part of the model information response.
_HIDDEN_MODEL_KEYS = {"feature_names", "config", "run_id"}


class PredictRequest(BaseModel):
    symbol: str = Field(SYMBOL, pattern=r"(?i)^XAUUSD$")
    timeframe: str = Field(BASE_TIMEFRAME, pattern=r"(?i)^15m$")
    #: The data source the application is currently serving (TWELVE_DATA or DEMO).
    data_source: str | None = Field(None, alias="dataSource", pattern=r"^[A-Za-z_]{2,32}$")

    model_config = {"populate_by_name": True}


def _camel(key: str) -> str:
    return re.sub(r"_([a-z0-9])", lambda m: m.group(1).upper(), key)


def camelize(value, keep_keys: bool = False):
    """Recursively converts snake_case keys to camelCase. Data keys (class names, feature names)
    are left alone for dictionaries listed in ``_DATA_DICTS``."""
    if isinstance(value, dict):
        return {(k if keep_keys else _camel(k)): camelize(v, keep_keys=k in _DATA_DICTS) if isinstance(v, dict) else camelize(v)
                for k, v in value.items()}
    if isinstance(value, list):
        return [camelize(v) for v in value]
    if isinstance(value, float) and value != value:  # NaN is not valid JSON
        return None
    return value


_DATA_DICTS = {"per_class", "class_distribution", "actual_distribution", "predicted_distribution", "holdout_log_loss",
               "library_versions", "hyperparameters", "parameters", "exit_reasons", "excluded_candles"}


def create_app(settings: Settings | None = None, source=None) -> FastAPI:
    settings = settings or Settings.from_env()
    store = ModelStore(settings.artifact_dir)
    source = source or PostgresCandleSource(settings.database_url)
    predictor = Predictor(settings, store, source)
    app = FastAPI(title="AurumAI ML service", version="0.6.0", docs_url=None, redoc_url=None)

    def active_metadata() -> dict | None:
        try:
            loaded = store.load_active()
        except Exception as error:  # a damaged artifact must not take the service down
            log.error("The active model could not be loaded: %s", error)
            return None
        return loaded[1] if loaded else None

    @app.get("/api/v1/ml/health")
    def health():
        metadata = active_metadata()
        schema_ok = bool(metadata) and metadata["feature_names"] == FEATURE_NAMES
        return camelize({
            "status": "UP",
            "model_status": "ACTIVE" if metadata else "UNAVAILABLE",
            "active_model_version": metadata["model_version"] if metadata else None,
            "feature_schema_version": FEATURE_SCHEMA_VERSION,
            "feature_schema_status": "COMPATIBLE" if schema_ok else ("NO_MODEL" if not metadata else "MISMATCH"),
        })

    @app.get("/api/v1/ml/model")
    def model():
        metadata = active_metadata()
        if metadata is None:
            return camelize({"model_status": "UNAVAILABLE",
                             "message": "No model has been promoted. Train and promote a model first."})
        public = {k: v for k, v in metadata.items() if k not in _HIDDEN_MODEL_KEYS}
        public["model_status"] = "ACTIVE"
        public["feature_count"] = len(metadata["feature_names"])
        return camelize(public)

    @app.post("/api/v1/ml/predict")
    def predict(request: PredictRequest):
        try:
            return camelize(predictor.predict(request.data_source))
        except Exception:
            log.exception("Prediction failed")
            return JSONResponse(status_code=503, content={"message": "The prediction could not be computed "
                                                                     "(market data store or model artifact unavailable)."})

    @app.get("/api/v1/ml/backtest/strategies")
    def backtest_strategies():
        return camelize({"strategies": [strategy.public() for strategy in STRATEGIES.values()]})

    @app.get("/api/v1/ml/backtest/walk-forward")
    def walk_forward_report(dataSource: str | None = None):
        """The newest stored walk-forward backtest (produced by the CLI), or an explicit NOT_RUN."""
        if dataSource is not None and not re.fullmatch(r"[A-Za-z_]{2,32}", dataSource):
            return JSONResponse(status_code=422, content={"message": "Invalid data source."})
        report = latest_report(settings.artifact_dir, dataSource)
        if report is None:
            return camelize({"status": "NOT_RUN", "message": "No walk-forward backtest has been run"
                             + (f" on {dataSource.upper()} data" if dataSource else "") + ". Run: python -m app.cli walkforward"})
        return camelize({"status": "AVAILABLE", **report})

    @app.post("/api/v1/ml/backtest")
    def backtest(request: BacktestRequest):
        """Read-only simulation on stored candles. Bounded by the candle limit in the runner."""
        try:
            return camelize(run_backtest(request, source, store))
        except BacktestError as error:
            return JSONResponse(status_code=422, content={"message": str(error)})
        except Exception:
            log.exception("Backtest failed")
            return JSONResponse(status_code=503, content={"message": "The backtest could not be run "
                                                                     "(market data store or model artifact unavailable)."})

    return app


def app_factory() -> FastAPI:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    return create_app()
