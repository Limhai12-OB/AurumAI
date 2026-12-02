"""Writes the evaluation report for a training run: ``report.json``, ``report.md`` and charts."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from app.config import CLASSES
from app.models.factory import MODEL_LABELS, MODEL_TYPES


def _fmt(value, digits: int = 4) -> str:
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return "—"
    return f"{value:.{digits}f}"


def _metric_table(rows: list[tuple[str, dict]]) -> str:
    header = "| Model | Accuracy | Balanced acc. | Macro F1 | Log loss | Brier | ECE |\n|---|---|---|---|---|---|---|\n"
    body = "".join(
        f"| {name} | {_fmt(m['accuracy'], 3)} | {_fmt(m['balanced_accuracy'], 3)} | {_fmt(m['macro_f1'], 3)} | "
        f"{_fmt(m['log_loss'])} | {_fmt(m['brier_score'])} | {_fmt(m.get('expected_calibration_error'))} |\n"
        for name, m in rows)
    return header + body


def _per_class_table(metrics: dict) -> str:
    out = "| Class | Precision | Recall | F1 | Support |\n|---|---|---|---|---|\n"
    for name in CLASSES:
        c = metrics["per_class"][name]
        out += f"| {name} | {_fmt(c['precision'], 3)} | {_fmt(c['recall'], 3)} | {_fmt(c['f1'], 3)} | {c['support']} |\n"
    return out


def _confusion_table(matrix: list[list[int]]) -> str:
    out = "| actual ↓ / predicted → | " + " | ".join(CLASSES) + " |\n|---|" + "---|" * len(CLASSES) + "\n"
    for name, row in zip(CLASSES, matrix):
        out += f"| {name} | " + " | ".join(str(v) for v in row) + " |\n"
    return out


def render_markdown(report: dict, model_metadata: dict) -> str:
    dataset, split, results = report["dataset"], report["split"], report["results"]
    lines = [f"# AurumAI model evaluation — run {report['run_id']}", ""]
    if report["is_demo_data"]:
        lines += ["> **Trained on the simulated DEMO dataset.** These numbers validate the pipeline; they say "
                  "nothing about real XAUUSD and must not be read as model performance.", ""]
    lines += [
        "## Dataset",
        f"- Source: `{report['data_source']}` · symbol {report['symbol']} · timeframe {report['timeframe']}",
        f"- Dataset version: `{report['dataset_version']}` · feature schema {report['feature_schema_version']} "
        f"({len(report['feature_names'])} features)",
        f"- Range: {report['dataset_range']['start']} → {report['dataset_range']['end']}",
        f"- Clean 15m candles: {report['candle_count']} · labelled rows: {report['dataset_rows']}",
        f"- Target: {report['horizon_candles']} candles ({report['horizon_minutes']} min) ahead; "
        f"threshold = {report['target']['threshold_atr_multiple']} × ATR({report['target']['atr_period']})/close × √h",
        f"- Class distribution: " + ", ".join(f"{k} {v} ({v / max(report['dataset_rows'], 1):.1%})"
                                               for k, v in report["class_distribution"].items()),
        f"- Exclusions: " + (", ".join(f"{k}: {v}" for k, v in dataset["exclusions"].items()) or "none"),
        "",
        "### Data quality",
        "| Timeframe | Input rows | Kept | Duplicates | Incomplete | Invalid | Gaps (weekend+ / intraday) | Missing candles |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for timeframe, q in dataset["quality"].items():
        ex, gaps = q["exclusions"], q["gaps"]
        lines.append(f"| {timeframe} | {q['input_rows']} | {q['rows']} | {ex.get('duplicate_timestamp', 0)} | "
                     f"{ex.get('incomplete_candle', 0)} | {ex.get('invalid_ohlc', 0) + ex.get('not_validated', 0)} | "
                     f"{gaps.get('weekend_or_longer', 0)} / {gaps.get('intraday', 0)} | {gaps.get('missing_candles', 0)} |")
    lines += ["", "## Chronological split", f"Purge between segments: {split['purge_rows']} rows (the label horizon).", "",
              "| Segment | Rows | From | To | DOWN / SIDEWAYS / UP |", "|---|---|---|---|---|"]
    for name in ("train", "validation", "test"):
        s = split[name]
        d = s["class_distribution"]
        lines.append(f"| {name} | {s['rows']} | {s['start']} | {s['end']} | {d['DOWN']} / {d['SIDEWAYS']} / {d['UP']} |")

    lines += ["", "## Final test set (calibrated probabilities)",
              _metric_table([(MODEL_LABELS[t], results[t]["test"]) for t in MODEL_TYPES]),
              "## Validation set (uncalibrated)",
              _metric_table([(MODEL_LABELS[t], results[t]["validation"]) for t in MODEL_TYPES]),
              "## Training set (uncalibrated, in-sample)",
              _metric_table([(MODEL_LABELS[t], results[t]["train"]) for t in MODEL_TYPES])]

    wf = report["walk_forward"]
    lines += ["## Walk-forward (expanding window, uncalibrated)",
              f"{wf['folds']} folds over the development rows (train + validation); the first fold trains on "
              f"{wf['min_train_fraction']:.0%} of them; {wf['purge_rows']} rows purged before each evaluation block.", "",
              "| Model | Balanced acc. mean ± sd | min – max | Macro F1 mean | Log loss mean |", "|---|---|---|---|---|"]
    for t in MODEL_TYPES:
        s = wf["summary"][t]
        lines.append(f"| {MODEL_LABELS[t]} | {_fmt(s['balanced_accuracy']['mean'], 3)} ± {_fmt(s['balanced_accuracy']['std'], 3)} | "
                     f"{_fmt(s['balanced_accuracy']['min'], 3)} – {_fmt(s['balanced_accuracy']['max'], 3)} | "
                     f"{_fmt(s['macro_f1']['mean'], 3)} | {_fmt(s['log_loss']['mean'])} |")
    lines += ["", "| Fold | Train rows | Evaluation period | " + " | ".join(f"{MODEL_LABELS[t]} bal. acc." for t in MODEL_TYPES) + " |",
              "|---|---|---|" + "---|" * len(MODEL_TYPES)]
    for f in wf["fold_results"]:
        lines.append(f"| {f['fold']} | {f['train_rows']} | {f['evaluation_start'][:10]} → {f['evaluation_end'][:10]} | "
                     + " | ".join(_fmt(f["models"][t]["balanced_accuracy"], 3) for t in MODEL_TYPES) + " |")

    for model_type, metadata in model_metadata.items():
        r, calibration = results[model_type], metadata["calibration"]
        lines += ["", f"## {MODEL_LABELS[model_type]} — `{metadata['model_version']}`",
                  f"**Verdict: {metadata['evaluation_verdict']}**", ""]
        lines += [f"- {reason}" for reason in metadata["verdict_reasons"]]
        ci = metadata["test_confidence_intervals"]
        lines += ["", f"### Uncertainty (test, {ci['confidence']:.0%} {ci['method']}, blocks of {ci['block_rows']} rows, "
                      f"{ci['resamples']} resamples)",
                  "Rows overlap in time, so whole blocks are resampled; single-row resampling would understate the uncertainty.", "",
                  "| Metric | Estimate | Lower | Upper |", "|---|---|---|---|"]
        labels = {"accuracy": "Accuracy", "balanced_accuracy": "Balanced accuracy (chance 0.333)", "log_loss": "Log loss",
                  "log_loss_improvement": "Log-loss improvement over baseline (> 0 is better)"}
        lines += [f"| {labels[k]} | {_fmt(v['estimate'])} | {_fmt(v['lower'])} | {_fmt(v['upper'])} |" for k, v in ci["intervals"].items()]
        stability = metadata["walk_forward"]["stability"]
        lines += ["", "### Stability across walk-forward folds",
                  f"- Above chance in {stability['folds_above_chance']} of {stability['folds']} folds; lower log loss than the "
                  f"baseline in {stability['folds_with_lower_log_loss_than_baseline']} of {stability['folds']} (uncalibrated).",
                  f"- Worst fold balanced accuracy {_fmt(stability['worst_fold_balanced_accuracy'], 3)}; range across folds "
                  f"{_fmt(stability['balanced_accuracy_range'], 3)}."]
        importance = metadata["walk_forward"]["feature_importance_stability"]
        if importance:
            lines += [f"- Feature-importance ranking: mean rank correlation between folds "
                      f"{_fmt(importance['mean_rank_correlation'], 2)}; {importance['top_features_shared_by_all_folds']} of the top "
                      f"{importance['top_features_considered']} features are in every fold's top {importance['top_features_considered']}.", "",
                      "| Feature | Mean importance | Std across folds | Folds in top 10 |", "|---|---|---|---|"]
            lines += [f"| {f['feature']} | {_fmt(f['mean_importance'])} | {_fmt(f['std_importance'])} | {f['folds_in_top']} of {importance['folds']} |"
                      for f in importance["features"]]
        lines += ["", "### Per-class metrics (test)", _per_class_table(r["test"]),
                  "### Confusion matrix (test)", _confusion_table(r["test"]["confusion_matrix"]),
                  "### Calibration",
                  f"- Method selected on validation: **{calibration['method']}** (hold-out log loss: "
                  + ", ".join(f"{k} {_fmt(v)}" for k, v in calibration["selection"].get("holdout_log_loss", {}).items()) + ")",
                  f"- Test log loss: {_fmt(r['test_uncalibrated']['log_loss'])} uncalibrated → {_fmt(r['test']['log_loss'])} calibrated",
                  f"- Test Brier: {_fmt(r['test_uncalibrated']['brier_score'])} → {_fmt(r['test']['brier_score'])}",
                  f"- Test ECE: {_fmt(r['test_uncalibrated']['expected_calibration_error'])} → "
                  f"{_fmt(r['test']['expected_calibration_error'])} — quality **{calibration['quality']}** "
                  f"(acceptable ≤ {calibration['max_acceptable_ece']})",
                  "", "### Decision thresholds (validation hold-out, calibrated)",
                  "| Threshold | Directional calls | Coverage | Class precision |", "|---|---|---|---|"]
        lines += [f"| {t['threshold']:.2f} | {t['directional_calls']} | {t['coverage']:.1%} | {_fmt(t['precision'], 3)} |"
                  for t in r["threshold_table"]]
        lines += ["", f"### Feature importance — top 15 ({metadata['feature_importance_kind']})",
                  "Importance describes what the model relied on. It does not establish that a feature causes price moves.", "",
                  "| Feature | Importance |", "|---|---|"]
        lines += [f"| {item['feature']} | {_fmt(item['importance'])} |" for item in metadata["feature_importance"][:15]]

    lines += ["", "## Limitations"] + [f"- {item}" for item in report["limitations"]]
    lines += ["", "## Configuration", "```json", json.dumps(report["config"], indent=2), "```",
              "", "## Library versions", "```json", json.dumps(report["library_versions"], indent=2), "```", ""]
    return "\n".join(lines)


def _charts(report: dict, model_metadata: dict, directory: Path) -> list[str]:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    written = []

    def save(fig, name):
        fig.tight_layout()
        fig.savefig(directory / name, dpi=110)
        plt.close(fig)
        written.append(name)

    fig, ax = plt.subplots(figsize=(5, 3.2))
    distribution = report["class_distribution"]
    ax.bar(list(distribution), list(distribution.values()), color=["#EF4444", "#9CA3AF", "#22C55E"])
    ax.set_title("Target distribution")
    save(fig, "target_distribution.png")

    fig, ax = plt.subplots(figsize=(6.5, 3.4))
    folds = [f["fold"] for f in report["walk_forward"]["fold_results"]]
    for model_type in MODEL_TYPES:
        ax.plot(folds, [f["models"][model_type]["balanced_accuracy"] for f in report["walk_forward"]["fold_results"]],
                marker="o", label=MODEL_LABELS[model_type])
    ax.axhline(1 / len(CLASSES), color="grey", linestyle="--", linewidth=1)
    ax.set_xlabel("Fold")
    ax.set_ylabel("Balanced accuracy")
    ax.set_title("Walk-forward balanced accuracy")
    ax.legend(fontsize=8)
    save(fig, "walk_forward.png")

    for model_type, metadata in model_metadata.items():
        results = report["results"][model_type]
        matrix = np.array(results["test"]["confusion_matrix"])
        fig, ax = plt.subplots(figsize=(4.2, 3.8))
        ax.imshow(matrix, cmap="Blues")
        ax.set_xticks(range(len(CLASSES)), CLASSES)
        ax.set_yticks(range(len(CLASSES)), CLASSES)
        ax.set_xlabel("Predicted")
        ax.set_ylabel("Actual")
        for (i, j), value in np.ndenumerate(matrix):
            ax.text(j, i, str(value), ha="center", va="center", color="black")
        ax.set_title(f"Confusion matrix — {MODEL_LABELS[model_type]} (test)")
        save(fig, f"confusion_matrix_{model_type}.png")

        fig, ax = plt.subplots(figsize=(4.6, 4))
        ax.plot([0, 1], [0, 1], color="grey", linestyle="--", linewidth=1)
        for key, label in (("test_uncalibrated", "uncalibrated"), ("test", "calibrated")):
            bins = results[key]["reliability"]
            ax.plot([b["mean_confidence"] for b in bins], [b["observed_accuracy"] for b in bins], marker="o", label=label)
        ax.set_xlabel("Predicted probability of top class")
        ax.set_ylabel("Observed accuracy")
        ax.set_title(f"Reliability — {MODEL_LABELS[model_type]} (test)")
        ax.legend(fontsize=8)
        save(fig, f"calibration_{model_type}.png")

        top = metadata["feature_importance"][:15][::-1]
        fig, ax = plt.subplots(figsize=(6, 4.6))
        ax.barh([item["feature"] for item in top], [item["importance"] for item in top], color="#D6A85C")
        ax.set_title(f"Feature importance — {MODEL_LABELS[model_type]}")
        save(fig, f"feature_importance_{model_type}.png")
    return written


def write_report(report: dict, model_metadata: dict, directory: Path) -> Path:
    directory.mkdir(parents=True, exist_ok=False)
    (directory / "report.json").write_text(json.dumps(report, indent=2, default=str))
    markdown = render_markdown(report, model_metadata)
    try:
        charts = _charts(report, model_metadata, directory)
        markdown += "\n## Charts\n" + "".join(f"![{name}]({name})\n" for name in charts)
    except Exception as error:  # charts are a convenience; the report itself must still be written
        markdown += f"\n_Charts could not be generated: {error}_\n"
    (directory / "report.md").write_text(markdown)
    return directory
