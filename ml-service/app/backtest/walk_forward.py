"""Walk-forward backtest of the prediction model.

The history is cut into consecutive blocks. For each block the model is retrained using only
data that ended before the block began, calibrated on the most recent part of that data, and its
UP/DOWN calls are then traded through the block with the standard execution engine. Equity
carries from one block to the next, so the result is one continuous out-of-sample track record.

Everything that could be tuned is fixed BEFORE the run: the model configuration, the execution
settings, the probability thresholds that are reported, and the criteria for calling the result
a consistent edge (see ``CRITERIA``). Nothing is chosen by looking at the blocks.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from app.backtest.engine import ExecutionConfig, downsample_curve, simulate, summarise
from app.config import BASE_TIMEFRAME, CLASSES, DOWN, HIGHER_TIMEFRAMES, UP, PipelineConfig
from app.data.loader import CandleSource, resolve_data_source
from app.dataset.builder import InsufficientDataError, build_dataset, feature_frame, prepare_candles
from app.features.engineering import FEATURE_NAMES
from app.models.calibration import select_calibrator
from app.models.factory import MODEL_LABELS, build_model, predict_proba

#: Share of each fold's development rows held back (most recent) to fit the calibrator.
CALIBRATION_FRACTION = 0.15
#: Thresholds reported. The first is the primary one (the configured decision threshold);
#: the second is a fixed secondary reference. Neither is selected from results.
SECONDARY_THRESHOLD = 0.40

#: Pre-specified criteria, applied to the primary threshold only.
CRITERIA = {
    "min_trades_per_fold": 5,
    "min_share_of_folds_with_enough_trades": 0.75,
    "min_share_of_profitable_folds": 0.65,
    "min_profit_factor": 1.15,
    "requires_profit_in_rising_and_falling_markets": True,
}


def _fold_bounds(n_rows: int, folds: int, min_train_fraction: float) -> list[tuple[int, int]]:
    first = int(n_rows * min_train_fraction)
    block = (n_rows - first) // folds
    if block <= 0:
        raise InsufficientDataError("Not enough rows for the requested walk-forward backtest")
    return [(first + k * block, n_rows if k == folds - 1 else first + (k + 1) * block) for k in range(folds)]


def _signals(proba: np.ndarray, threshold: float) -> np.ndarray:
    top, confidence = proba.argmax(axis=1), proba.max(axis=1)
    return np.where((top == UP) & (confidence >= threshold), 1, np.where((top == DOWN) & (confidence >= threshold), -1, 0))


def _fold_stats(trades: list[dict], curve: pd.Series, start: pd.Timestamp, end: pd.Timestamp, equity_before: float) -> dict:
    inside = [t for t in trades if start <= pd.Timestamp(t["entry_time"]) < end]
    pnl = np.array([t["pnl"] for t in inside], dtype=float)
    wins, losses = pnl[pnl > 0], pnl[pnl < 0]
    segment = curve[(curve.index >= start) & (curve.index < end)]
    equity_after = float(segment.iloc[-1]) if len(segment) else equity_before
    return {
        "trades": len(inside),
        "long_trades": sum(t["direction"] == "LONG" for t in inside),
        "short_trades": sum(t["direction"] == "SHORT" for t in inside),
        "net_pnl": round(float(pnl.sum()), 2),
        "return_percent": (equity_after / equity_before - 1) * 100 if equity_before else 0.0,
        "win_rate": float((pnl > 0).mean() * 100) if len(pnl) else None,
        "profit_factor": float(wins.sum() / -losses.sum()) if len(wins) and len(losses) else None,
        "equity_after": equity_after,
    }


def _verdict(folds: list[dict], overall: dict) -> tuple[str, list[dict]]:
    """Applies the pre-specified criteria. Returns the verdict and each check with its outcome."""
    enough = [f for f in folds if f["trades"] >= CRITERIA["min_trades_per_fold"]]
    share_enough = len(enough) / len(folds)
    profitable = sum(f["net_pnl"] > 0 for f in folds) / len(folds)
    rising = sum(f["net_pnl"] for f in folds if f["market_return_percent"] > 0)
    falling = sum(f["net_pnl"] for f in folds if f["market_return_percent"] <= 0)
    has_both = any(f["market_return_percent"] > 0 for f in folds) and any(f["market_return_percent"] <= 0 for f in folds)
    pf = overall["profit_factor"]
    checks = [
        {"criterion": f"At least {CRITERIA['min_trades_per_fold']} trades in {CRITERIA['min_share_of_folds_with_enough_trades']:.0%} of blocks",
         "observed": f"{len(enough)} of {len(folds)} blocks", "passed": share_enough >= CRITERIA["min_share_of_folds_with_enough_trades"]},
        {"criterion": f"Profitable in at least {CRITERIA['min_share_of_profitable_folds']:.0%} of blocks",
         "observed": f"{profitable:.0%} of blocks", "passed": profitable >= CRITERIA["min_share_of_profitable_folds"]},
        {"criterion": f"Overall profit factor of at least {CRITERIA['min_profit_factor']}",
         "observed": "undefined" if pf is None else f"{pf:.2f}", "passed": pf is not None and pf >= CRITERIA["min_profit_factor"]},
        {"criterion": "Net profit both in blocks where gold rose and in blocks where it fell",
         "observed": f"rising ${rising:,.0f}, falling ${falling:,.0f}" if has_both else "only one market direction occurred",
         "passed": has_both and rising > 0 and falling > 0},
    ]
    if all(c["passed"] for c in checks):
        return "CONSISTENT_EDGE", checks
    # "Too few trades" is only the verdict when that is the sole shortfall; if the trades that
    # did happen also failed a performance criterion, the honest label is "no consistent edge".
    if all(c["passed"] for c in checks[1:]):
        return "INSUFFICIENT_TRADES", checks
    return "NO_CONSISTENT_EDGE", checks


def run_walk_forward_backtest(config: PipelineConfig, source: CandleSource, requested_source: str, *,
                              folds: int = 8, model_type: str = "xgboost", min_train_fraction: float = 0.4,
                              execution: ExecutionConfig | None = None) -> dict:
    from app.training.pipeline import load_raw

    data_source = resolve_data_source(source, requested_source)
    raw = load_raw(source, data_source)
    dataset = build_dataset(raw, config, data_source)
    labelled = dataset.frame
    if len(labelled) < config.min_training_rows * 2:
        raise InsufficientDataError(f"Only {len(labelled)} labelled rows from {data_source}; a walk-forward backtest "
                                    f"needs at least {config.min_training_rows * 2}.")
    cleaned, _ = prepare_candles(raw)
    candles = cleaned[BASE_TIMEFRAME].reset_index(drop=True)
    features = feature_frame({BASE_TIMEFRAME: candles, **{tf: cleaned[tf] for tf in HIGHER_TIMEFRAMES}}, config)
    usable = np.isfinite(features[FEATURE_NAMES].to_numpy(dtype=float)).all(axis=1)
    candle_time = candles["time"]

    thresholds = [config.decision_threshold] + ([SECONDARY_THRESHOLD] if SECONDARY_THRESHOLD != config.decision_threshold else [])
    proba_all = np.full((len(candles), len(CLASSES)), np.nan)
    fold_meta = []
    for number, (start_row, end_row) in enumerate(_fold_bounds(len(labelled), folds, min_train_fraction), start=1):
        block_start = labelled["time"].iloc[start_row]
        block_end = labelled["time"].iloc[end_row - 1] + pd.Timedelta(minutes=15)
        # Development rows: labels fully known before the block starts (their target time has passed).
        development = labelled[labelled["target_time"] <= block_start]
        cut = int(len(development) * (1 - CALIBRATION_FRACTION))
        fit_part = development.iloc[:max(cut - config.horizon_candles, 1)]
        calibration_part = development.iloc[cut:]
        model = build_model(model_type, config).fit(fit_part[FEATURE_NAMES].to_numpy(dtype=float), fit_part["label"].to_numpy(dtype=int))
        calibrator, selection = select_calibrator(
            predict_proba(model, calibration_part[FEATURE_NAMES].to_numpy(dtype=float)),
            calibration_part["label"].to_numpy(dtype=int), config.horizon_candles)

        in_block = ((candle_time >= block_start) & (candle_time < block_end)).to_numpy() & usable
        if in_block.any():
            proba_all[in_block] = calibrator.transform(predict_proba(model, features.loc[in_block, FEATURE_NAMES].to_numpy(dtype=float)))

        block_labels = labelled.iloc[start_row:end_row]
        predicted = calibrator.transform(predict_proba(model, block_labels[FEATURE_NAMES].to_numpy(dtype=float))).argmax(axis=1)
        truth = block_labels["label"].to_numpy(dtype=int)
        recalls = [float((predicted[truth == k] == k).mean()) for k in range(len(CLASSES)) if (truth == k).any()]
        block_candles = candles[(candle_time >= block_start) & (candle_time < block_end)]
        fold_meta.append({
            "fold": number, "start": block_start.isoformat(), "end": block_end.isoformat(),
            "train_rows": int(len(fit_part)), "calibration_rows": int(len(calibration_part)),
            "train_end": development["time"].iloc[-1].isoformat(),
            "calibration_method": selection["selected"],
            "market_return_percent": float(block_candles["close"].iloc[-1] / block_candles["open"].iloc[0] - 1) * 100,
            "classification_balanced_accuracy": float(np.mean(recalls)),
        })

    execution = execution or ExecutionConfig(max_holding_candles=config.horizon_candles)
    first_index = int(np.argmax((candle_time >= pd.Timestamp(fold_meta[0]["start"])).to_numpy()))
    variants = []
    for threshold in thresholds:
        signals = np.zeros(len(candles), dtype=int)
        defined = ~np.isnan(proba_all).any(axis=1)
        signals[defined] = _signals(proba_all[defined], threshold)
        result = simulate(candles, signals, execution, first_index)
        overall = summarise(result, execution, candles, first_index)
        equity, fold_results = execution.starting_balance, []
        for meta in fold_meta:
            stats = _fold_stats(result["trades"], result["curve"], pd.Timestamp(meta["start"]), pd.Timestamp(meta["end"]), equity)
            equity = stats.pop("equity_after")
            fold_results.append({**meta, **stats})
        r = np.array([t["r_multiple"] for t in result["trades"]], dtype=float)
        verdict, checks = _verdict(fold_results, overall)
        variants.append({
            "threshold": threshold, "is_primary": threshold == thresholds[0],
            "verdict": verdict, "checks": checks,
            "metrics": overall,
            "mean_r": float(r.mean()) if len(r) else None,
            # Naive interval: treats trades as independent, which overstates certainty.
            "mean_r_standard_error": float(r.std(ddof=1) / np.sqrt(len(r))) if len(r) > 1 else None,
            "profitable_folds": sum(f["net_pnl"] > 0 for f in fold_results),
            "folds": fold_results,
            "equity_curve": downsample_curve(result["curve"], execution.starting_balance, candle_time.iloc[first_index]),
        })

    return {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "data_source": data_source, "is_demo_data": data_source == "DEMO",
        "model_type": model_type, "model_label": MODEL_LABELS[model_type],
        "dataset_version": dataset.metadata["dataset_version"], "dataset_rows": len(labelled),
        "range": {"start": fold_meta[0]["start"], "end": fold_meta[-1]["end"]},
        "folds": folds, "min_train_fraction": min_train_fraction, "calibration_fraction": CALIBRATION_FRACTION,
        "horizon_candles": config.horizon_candles, "threshold_atr_multiple": config.threshold_atr_multiple,
        "execution": {"risk_percent": execution.risk_percent, "stop_atr_multiple": execution.stop_atr_multiple,
                      "reward_risk": execution.reward_risk, "spread": execution.spread, "slippage": execution.slippage,
                      "max_holding_candles": execution.max_holding_candles, "starting_balance": execution.starting_balance},
        "criteria": CRITERIA,
        "variants": variants,
        "notes": [
            "Each block is traded by a model trained only on data that ended before the block began.",
            "Model settings, execution settings, thresholds and pass criteria were fixed before the run.",
            "The secondary threshold is shown for reference; only the primary threshold is judged.",
            "Execution is idealised (see the backtest assumptions); real results would be worse.",
        ] + (["Run on the simulated demo dataset. The result says nothing about real XAUUSD."] if data_source == "DEMO" else []),
    }


def render(report: dict) -> str:
    lines = [f"# Walk-forward model backtest — {report['model_label']}", ""]
    if report["is_demo_data"]:
        lines += ["> Run on the simulated DEMO dataset. These numbers validate the pipeline only.", ""]
    lines += [f"Source `{report['data_source']}` · dataset `{report['dataset_version']}` · {report['folds']} blocks, "
              f"{report['range']['start'][:10]} → {report['range']['end'][:10]} · first model trained on "
              f"{report['min_train_fraction']:.0%} of the rows", ""]
    for variant in report["variants"]:
        m = variant["metrics"]
        role = "primary" if variant["is_primary"] else "secondary, not judged"
        lines += [f"## Threshold {variant['threshold']:.2f} ({role})", ""]
        if variant["is_primary"]:
            lines += [f"**Verdict: {variant['verdict']}**", "", "| Criterion (fixed in advance) | Observed | Passed |", "|---|---|---|"]
            lines += [f"| {c['criterion']} | {c['observed']} | {'yes' if c['passed'] else 'no'} |" for c in variant["checks"]]
            lines.append("")
        pf = "—" if m["profit_factor"] is None else f"{m['profit_factor']:.2f}"
        lines += [f"Total return {m['total_return_percent']:+.1f}% · buy & hold {m['buy_and_hold_return_percent']:+.1f}% · "
                  f"{m['trade_count']} trades · profit factor {pf} · max drawdown {m['max_drawdown_percent']:.1f}% · "
                  f"{variant['profitable_folds']} of {report['folds']} blocks profitable", "",
                  "| Block | Period | Gold | Trades (L/S) | Return | Profit factor | Class. bal. acc. |", "|---|---|---|---|---|---|---|"]
        for f in variant["folds"]:
            fold_pf = "—" if f["profit_factor"] is None else f"{f['profit_factor']:.2f}"
            lines.append(f"| {f['fold']} | {f['start'][:10]} → {f['end'][:10]} | {f['market_return_percent']:+.1f}% | "
                         f"{f['trades']} ({f['long_trades']}/{f['short_trades']}) | {f['return_percent']:+.1f}% | {fold_pf} | "
                         f"{f['classification_balanced_accuracy']:.3f} |")
        lines.append("")
    lines += ["## Notes"] + [f"- {note}" for note in report["notes"]] + [""]
    return "\n".join(lines)


def write(report: dict, directory: Path) -> Path:
    directory.mkdir(parents=True, exist_ok=False)
    (directory / "walkforward.json").write_text(json.dumps(report, indent=2))
    (directory / "walkforward.md").write_text(render(report))
    return directory


def latest_report(artifact_dir: Path, data_source: str | None = None) -> dict | None:
    """The newest stored walk-forward report, optionally for one data source."""
    reports = Path(artifact_dir) / "reports"
    if not reports.exists():
        return None
    for directory in sorted(reports.glob("walkforward-*"), reverse=True):
        path = directory / "walkforward.json"
        if path.exists():
            report = json.loads(path.read_text())
            if data_source is None or report["data_source"] == data_source.upper():
                return report
    return None
