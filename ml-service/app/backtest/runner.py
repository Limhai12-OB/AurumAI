"""Runs a backtest request: loads candles, builds signals, simulates, and reports the result
together with exactly what data it was run on."""
from __future__ import annotations

from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd
from pydantic import BaseModel, Field, field_validator

from app.artifacts.store import ModelNotFoundError, ModelStore
from app.backtest.engine import MAX_TRADES_RETURNED, ExecutionConfig, downsample_curve, simulate, summarise
from app.backtest.strategies import STRATEGIES, rule_signals
from app.config import BASE_TIMEFRAME, DOWN, HIGHER_TIMEFRAMES, TIMEFRAME_MINUTES, UP, PipelineConfig
from app.data.loader import CandleSource
from app.dataset.builder import feature_frame, prepare_candles
from app.dataset.quality import clean_candles
from app.features.engineering import FEATURE_NAMES
from app.models.factory import predict_proba

#: Candles loaded before the requested start so indicators are warmed up when trading begins.
WARM_UP_CANDLES = 500
MIN_CANDLES = 200
MAX_CANDLES = 150_000


class BacktestError(ValueError):
    """The request cannot be run as asked (bad parameters or not enough data)."""


class BacktestRequest(BaseModel):
    strategy_id: str = Field(alias="strategyId")
    timeframe: str
    start: datetime = Field(alias="from")
    end: datetime = Field(alias="to")
    data_source: str = Field(alias="dataSource", pattern=r"^[A-Za-z_]{2,32}$")
    starting_balance: float = Field(10_000, alias="startingBalance", ge=100, le=1e9)
    risk_percent: float = Field(1.0, alias="riskPercent", ge=0.1, le=10)
    stop_atr_multiple: float = Field(1.5, alias="stopAtrMultiple", ge=0.25, le=10)
    reward_risk: float = Field(2.0, alias="rewardRisk", ge=0.25, le=10)
    spread: float = Field(0.30, ge=0, le=20)
    slippage: float = Field(0.05, ge=0, le=20)
    commission_per_lot: float = Field(0.0, alias="commissionPerLot", ge=0, le=100)
    direction: str = Field("both", pattern=r"^(both|long|short)$")
    max_holding_candles: int | None = Field(None, alias="maxHoldingCandles", ge=1, le=5000)
    parameters: dict[str, float] = Field(default_factory=dict)
    model_version: str | None = Field(None, alias="modelVersion", pattern=r"^[A-Za-z0-9_.-]{1,64}$")

    model_config = {"populate_by_name": True}

    @field_validator("start", "end")
    @classmethod
    def _utc(cls, value: datetime) -> datetime:
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _model_signals(request: BacktestRequest, store: ModelStore, source: CandleSource, params: dict,
                   base: pd.DataFrame, warnings: list[str]) -> tuple[np.ndarray, dict, pd.Timestamp]:
    """Signals from a saved model, restricted to dates the model never saw in training or validation."""
    version = request.model_version or store.active_version()
    if version is None:
        raise BacktestError("No model is active. Train and promote a model, or pass a model version.")
    try:
        metadata = store.metadata(version)
    except ModelNotFoundError as error:
        raise BacktestError(str(error)) from error
    if metadata["data_source"] != request.data_source.upper():
        raise BacktestError(f"Model {version} was trained on {metadata['data_source']} data but the backtest uses "
                            f"{request.data_source.upper()} data.")
    if metadata["feature_names"] != FEATURE_NAMES:
        raise BacktestError(f"Model {version} uses a different feature schema than this service computes.")

    out_of_sample_from = pd.Timestamp(metadata["split"]["test"]["start"])
    bundle = joblib.load(store.models_dir / version / "model.joblib")
    config = PipelineConfig(**metadata["config"])
    higher = {tf: clean_candles(source.load(metadata["data_source"], tf), tf)[0] for tf in HIGHER_TIMEFRAMES}
    features = feature_frame({BASE_TIMEFRAME: base, **higher}, config)
    usable = np.isfinite(features[FEATURE_NAMES].to_numpy(dtype=float)).all(axis=1)

    signals = np.zeros(len(base), dtype=int)
    if usable.any():
        proba = bundle["calibrator"].transform(predict_proba(bundle["model"], features.loc[usable, FEATURE_NAMES].to_numpy(dtype=float)))
        top, confidence = proba.argmax(axis=1), proba.max(axis=1)
        calls = np.where((top == UP) & (confidence >= params["probability_threshold"]), 1,
                         np.where((top == DOWN) & (confidence >= params["probability_threshold"]), -1, 0))
        signals[np.flatnonzero(usable)] = calls
    info = {"model_version": version, "model_type": metadata["model_type"], "is_demo_model": metadata["is_demo_data"],
            "evaluation_verdict": metadata["evaluation_verdict"], "out_of_sample_from": out_of_sample_from.isoformat(),
            "horizon_candles": config.horizon_candles}
    if metadata["evaluation_verdict"] != "BEATS_BASELINE":
        warnings.append("This model did not demonstrate skill over the baseline in evaluation.")
    return signals, info, out_of_sample_from


def run_backtest(request: BacktestRequest, source: CandleSource, store: ModelStore) -> dict:
    strategy = STRATEGIES.get(request.strategy_id)
    if strategy is None:
        raise BacktestError(f"Unknown strategy '{request.strategy_id}'. Available: {', '.join(STRATEGIES)}")
    timeframe = request.timeframe.lower()
    if timeframe not in strategy.timeframes:
        raise BacktestError(f"{strategy.name} supports the timeframe(s) {', '.join(strategy.timeframes)}.")
    if request.start >= request.end:
        raise BacktestError("'from' must be earlier than 'to'.")
    try:
        params = strategy.resolve(request.parameters)
    except ValueError as error:
        raise BacktestError(str(error)) from error

    data_source = request.data_source.upper()
    step = pd.Timedelta(minutes=TIMEFRAME_MINUTES[timeframe])
    warm_up_start = pd.Timestamp(request.start) - step * WARM_UP_CANDLES * 2  # ×2 covers weekends
    raw = source.load(data_source, timeframe, start=warm_up_start.to_pydatetime(), end=request.end)
    candles, quality = clean_candles(raw, timeframe)
    warnings: list[str] = []
    model_info = None

    start = pd.Timestamp(request.start)
    if strategy.uses_model:
        # The model needs the full feature history, so reload without the warm-up cut-off.
        full, _ = clean_candles(source.load(data_source, timeframe, end=request.end), timeframe)
        signals_full, model_info, oos_from = _model_signals(request, store, source, params, full, warnings)
        if pd.Timestamp(request.end) <= oos_from:
            raise BacktestError(f"The requested range ends before {oos_from.date()}, inside the period the model was "
                                "trained and validated on. A backtest there would be in-sample and is not run.")
        if start < oos_from:
            warnings.append(f"Start moved to {oos_from.date()}: earlier dates were used to train or validate the model.")
            start = oos_from
        candles, signals = full, signals_full
    else:
        try:
            signals = rule_signals(strategy.id, candles, params)
        except ValueError as error:
            raise BacktestError(str(error)) from error

    in_range = candles["time"] >= start
    first_index = int(np.argmax(in_range.to_numpy())) if in_range.any() else len(candles)
    available = len(candles) - first_index
    if available < MIN_CANDLES:
        raise BacktestError(f"Only {available} completed {timeframe} candles are stored for {data_source} in the requested "
                            f"range; at least {MIN_CANDLES} are needed. Collect more history first.")
    if available > MAX_CANDLES:
        raise BacktestError(f"The range covers {available} candles; the limit is {MAX_CANDLES}. Shorten the range.")
    if candles["time"].iloc[first_index] - start > pd.Timedelta(days=4):
        warnings.append(f"Stored data starts at {candles['time'].iloc[first_index].date()}, later than the requested start.")
    if pd.Timestamp(request.end) - (candles["time"].iloc[-1] + step) > pd.Timedelta(days=4):
        warnings.append(f"Stored data ends at {candles['time'].iloc[-1].date()}, earlier than the requested end.")

    max_holding = request.max_holding_candles
    if strategy.uses_model and max_holding is None:
        max_holding = model_info["horizon_candles"]
    config = ExecutionConfig(
        starting_balance=request.starting_balance, risk_percent=request.risk_percent,
        stop_atr_multiple=request.stop_atr_multiple, reward_risk=request.reward_risk, spread=request.spread,
        slippage=request.slippage, commission_per_lot=request.commission_per_lot, direction=request.direction,
        max_holding_candles=max_holding)

    result = simulate(candles, signals, config, first_index)
    if result["open_position_closed_at_end"]:
        warnings.append("A position was still open on the last candle and was closed at its close.")
    if result["skipped_signals_no_atr"]:
        warnings.append(f"{result['skipped_signals_no_atr']} signals were skipped because ATR was not yet defined.")
    if not result["trades"]:
        warnings.append("The strategy produced no trades in this range.")
    if data_source == "DEMO":
        warnings.insert(0, "Run on the simulated demo dataset. The result says nothing about real XAUUSD.")

    trades = result["trades"]
    return {
        "strategy": {"id": strategy.id, "name": strategy.name, "parameters": params},
        "execution": {
            "starting_balance": config.starting_balance, "risk_percent": config.risk_percent,
            "stop_atr_multiple": config.stop_atr_multiple, "reward_risk": config.reward_risk, "spread": config.spread,
            "slippage": config.slippage, "commission_per_lot": config.commission_per_lot,
            "direction": config.direction, "max_holding_candles": config.max_holding_candles,
        },
        "data": {
            "data_source": data_source, "is_demo_data": data_source == "DEMO", "timeframe": timeframe,
            "requested_from": pd.Timestamp(request.start).isoformat(), "requested_to": pd.Timestamp(request.end).isoformat(),
            "actual_from": candles["time"].iloc[first_index].isoformat(),
            "actual_to": (candles["time"].iloc[-1] + step).isoformat(),
            "candles": available,
            "excluded_candles": {k: v for k, v in quality["exclusions"].items() if v},
            "gaps": quality["gaps"]["count"],
        },
        "model": model_info,
        "metrics": summarise(result, config, candles, first_index),
        "equity_curve": downsample_curve(result["curve"], config.starting_balance, candles["time"].iloc[first_index]),
        "trades": trades[:MAX_TRADES_RETURNED],
        "trades_truncated": len(trades) > MAX_TRADES_RETURNED,
        "warnings": warnings,
        "assumptions": [
            "Signals from a candle's close are executed at the next candle's open.",
            "If a candle touches both stop and target, the stop is assumed to have been hit first.",
            "Candle prices are treated as mid prices; each fill pays half the spread plus slippage.",
            "Fractional lots, no margin or leverage limits, no financing costs, unlimited liquidity.",
        ],
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
