"""Sensitivity of walk-forward results to the target definition (horizon × ATR multiple).

Only the development rows (train + validation) are used: the final test rows of each
configuration are never touched, so this grid cannot be used to tune against the test set. It
answers "does any signal depend on one particular horizon/threshold choice?", not "which setting
is best".
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from app.config import CLASSES, PipelineConfig
from app.data.loader import CandleSource, resolve_data_source
from app.dataset.builder import InsufficientDataError, build_dataset
from app.evaluation.splits import chronological_split
from app.evaluation.walk_forward import run_walk_forward
from app.models.factory import MODEL_LABELS, MODEL_TYPES

DEFAULT_HORIZONS = (4, 8, 12, 24)
DEFAULT_MULTIPLES = (0.2, 0.3, 0.5)


def run_sensitivity(config: PipelineConfig, source: CandleSource, requested_source: str,
                    horizons=DEFAULT_HORIZONS, multiples=DEFAULT_MULTIPLES) -> dict:
    from app.training.pipeline import load_raw

    data_source = resolve_data_source(source, requested_source)
    raw = load_raw(source, data_source)
    rows = []
    for horizon in horizons:
        for multiple in multiples:
            variant = config.model_copy(update={"horizon_candles": horizon, "threshold_atr_multiple": multiple})
            dataset = build_dataset(raw, variant, data_source)
            if len(dataset.frame) < variant.min_training_rows:
                raise InsufficientDataError(f"Only {len(dataset.frame)} labelled rows for horizon {horizon}; "
                                            f"at least {variant.min_training_rows} are required.")
            split = chronological_split(len(dataset.frame), variant.train_fraction, variant.validation_fraction, horizon)
            development = slice(0, split.validation.stop)
            times = dataset.frame["time"].iloc[development].reset_index(drop=True)
            walk_forward = run_walk_forward(dataset.X[development], dataset.y[development], times, variant)
            total = sum(dataset.metadata["class_distribution"].values())
            rows.append({
                "horizon_candles": horizon, "horizon_minutes": variant.horizon_minutes,
                "threshold_atr_multiple": multiple, "rows": len(dataset.frame),
                "class_share": {name: dataset.metadata["class_distribution"][name] / total for name in CLASSES},
                "walk_forward": {m: {k: walk_forward["summary"][m][k] for k in ("balanced_accuracy", "macro_f1", "log_loss")}
                                 for m in MODEL_TYPES},
            })
    return {
        "created_at": datetime.now(timezone.utc).isoformat(), "data_source": data_source,
        "is_demo_data": data_source == "DEMO", "folds": config.walk_forward_folds,
        "note": "Walk-forward on development rows only; uncalibrated probabilities; test rows untouched.",
        "grid": rows,
    }


def render(report: dict) -> str:
    lines = ["# Target sensitivity — walk-forward balanced accuracy", ""]
    if report["is_demo_data"]:
        lines += ["> Run on the simulated DEMO dataset. These numbers validate the pipeline only.", ""]
    lines += [f"Source `{report['data_source']}` · {report['folds']} expanding folds · {report['note']}", "",
              "| Horizon | ATR multiple | Rows | DOWN / SIDEWAYS / UP | " + " | ".join(MODEL_LABELS[m] for m in MODEL_TYPES) + " |",
              "|---|---|---|---|" + "---|" * len(MODEL_TYPES)]
    for row in report["grid"]:
        share = row["class_share"]
        cells = " | ".join(f"{row['walk_forward'][m]['balanced_accuracy']['mean']:.3f} ± "
                           f"{row['walk_forward'][m]['balanced_accuracy']['std']:.3f}" for m in MODEL_TYPES)
        lines.append(f"| {row['horizon_candles']} ({row['horizon_minutes']} min) | {row['threshold_atr_multiple']} | {row['rows']} | "
                     f"{share['DOWN']:.0%} / {share['SIDEWAYS']:.0%} / {share['UP']:.0%} | {cells} |")
    lines += ["", "Chance is 0.333. Values are mean ± standard deviation across folds.", ""]
    return "\n".join(lines)


def write(report: dict, directory: Path) -> Path:
    directory.mkdir(parents=True, exist_ok=False)
    (directory / "sensitivity.json").write_text(json.dumps(report, indent=2))
    (directory / "sensitivity.md").write_text(render(report))
    return directory
