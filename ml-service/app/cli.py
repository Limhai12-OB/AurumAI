"""Administrative command line for the ML pipeline.

    python -m app.cli assess                      # what history is available, and its quality
    python -m app.cli train [--source DEMO]       # full training + evaluation run (candidates only)
    python -m app.cli models                      # list model versions and their verdicts
    python -m app.cli evaluate <model_version>    # re-score a saved model; verifies reproducibility
    python -m app.cli promote <model_version>     # make a version serve predictions (explicit)
    python -m app.cli deactivate                  # serve no model
    python -m app.cli predict                     # one prediction from the active model
    python -m app.cli sensitivity [--source DEMO] # walk-forward across horizons and thresholds
    python -m app.cli walkforward [--source DEMO] [--folds 8] [--model xgboost]
                                                  # retrain-and-trade backtest of the model, block by block
"""
from __future__ import annotations

import argparse
import json
import sys

from app.artifacts.store import IncompatibleArtifactError, ModelNotFoundError, ModelStore
from app.config import BASE_TIMEFRAME, HIGHER_TIMEFRAMES, PipelineConfig, Settings
from app.data.loader import PostgresCandleSource, resolve_data_source
from app.dataset.builder import InsufficientDataError, build_dataset, prepare_candles


def _assess(settings: Settings, config: PipelineConfig, source, requested: str | None) -> int:
    available = source.available_sources()
    print("Stored 15m candles per data source:", json.dumps(available) if available else "none")
    if not available:
        print("No candles are stored. Start the backend so it can collect data.")
        return 2
    data_source = resolve_data_source(source, requested or settings.data_source)
    raw = {tf: source.load(data_source, tf) for tf in (BASE_TIMEFRAME, *HIGHER_TIMEFRAMES)}
    _, quality = prepare_candles(raw)
    print(f"\nSource: {data_source}" + ("  (SIMULATED demo data — not real XAUUSD)" if data_source == "DEMO" else ""))
    for timeframe, q in quality.items():
        print(f"  {timeframe:>3}: {q['rows']:>6} clean candles  {q['start']} → {q['end']}  "
              f"excluded {sum(q['exclusions'].values())} {q['exclusions']}  gaps {q['gaps']}")
    try:
        dataset = build_dataset(raw, config, data_source)
    except InsufficientDataError as error:
        print(f"\nDataset cannot be built: {error}")
        return 2
    meta = dataset.metadata
    print(f"\nDataset {meta['dataset_version']}: {meta['rows']} labelled rows, {meta['start']} → {meta['end']}")
    print(f"  class distribution: {meta['class_distribution']}")
    print(f"  exclusions: {meta['exclusions']}")
    enough = meta["rows"] >= config.min_training_rows
    print(f"  minimum rows for training: {config.min_training_rows} → {'sufficient' if enough else 'INSUFFICIENT'}")
    return 0 if enough else 2


def _train(settings: Settings, config: PipelineConfig, source, requested: str | None) -> int:
    from app.training.pipeline import run_training

    try:
        report = run_training(settings, config, source, requested)
    except InsufficientDataError as error:
        print(f"Training refused: {error}", file=sys.stderr)
        return 2
    if report["is_demo_data"]:
        print("WARNING: trained on the SIMULATED demo dataset. Results validate the pipeline only.")
    print(f"Run {report['run_id']} — source {report['data_source']}, dataset {report['dataset_version']}, "
          f"{report['dataset_rows']} rows, {report['dataset_range']['start']} → {report['dataset_range']['end']}")
    print(f"{'model':<26}{'test bal.acc':>13}{'test logloss':>14}{'WF bal.acc':>12}  verdict")
    for row in report["comparison"]:
        print(f"{row['label']:<26}{row['test']['balanced_accuracy']:>13.3f}{row['test']['log_loss']:>14.4f}"
              f"{row['walk_forward_mean']['balanced_accuracy']:>12.3f}  {row['verdict']}")
    print("Candidate versions:", ", ".join(report["model_versions"].values()))
    print("Report:", report["report_dir"])
    print("No model was promoted. Review the report, then: python -m app.cli promote <model_version>")
    return 0


def _models(store: ModelStore) -> int:
    active = store.active_version()
    versions = store.versions()
    if not versions:
        print("No model versions. Run: python -m app.cli train")
        return 0
    for version in versions:
        m = store.metadata(version)
        marker = "ACTIVE   " if version == active else "candidate"
        print(f"{marker} {version:<24} {m['model_label']:<20} source={m['data_source']:<12} rows={m['dataset_rows']:<7} "
              f"test bal.acc={m['metrics']['test']['balanced_accuracy']:.3f} verdict={m['evaluation_verdict']}")
    return 0


def _evaluate(settings: Settings, store: ModelStore, source, version: str) -> int:
    import joblib

    from app.evaluation.metrics import evaluate
    from app.evaluation.splits import chronological_split
    from app.models.factory import predict_proba

    metadata = store.metadata(version)
    config = PipelineConfig(**metadata["config"])
    raw = {tf: source.load(metadata["data_source"], tf) for tf in (BASE_TIMEFRAME, *HIGHER_TIMEFRAMES)}
    dataset = build_dataset(raw, config, metadata["data_source"])
    same = dataset.metadata["dataset_version"] == metadata["dataset_version"]
    print(f"Dataset version now {dataset.metadata['dataset_version']}; model was trained on {metadata['dataset_version']} "
          f"→ {'identical (reproducible)' if same else 'DIFFERENT: the stored candles have changed since training'}")
    if not same:
        print("Metrics below are for the original test period only if it is still fully present.")
    frame = dataset.frame
    test_start = metadata["split"]["test"]["start"]
    test_end = metadata["split"]["test"]["end"]
    mask = (frame["time"] >= test_start) & (frame["time"] <= test_end)
    if not mask.any():
        print("The original test period is no longer in the stored data.")
        return 2
    bundle = joblib.load(store.models_dir / version / "model.joblib")
    X, y = dataset.X[mask.to_numpy()], dataset.y[mask.to_numpy()]
    metrics = evaluate(y, bundle["calibrator"].transform(predict_proba(bundle["model"], X)), include_reliability=False)
    stored = metadata["metrics"]["test"]
    for key in ("rows", "accuracy", "balanced_accuracy", "macro_f1", "log_loss", "brier_score", "expected_calibration_error"):
        print(f"  {key:<28} now {metrics[key]:<12.6g} stored {stored[key]:<12.6g}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("assess", "train", "sensitivity", "walkforward"):
        p = sub.add_parser(name)
        p.add_argument("--source", help="MASSIVE, TWELVE_DATA, DEMO or auto (default: ML_DATA_SOURCE)")
        if name == "walkforward":
            p.add_argument("--folds", type=int, default=8, choices=range(3, 25), metavar="3-24")
            p.add_argument("--model", default="xgboost", choices=("xgboost", "logreg"))
    sub.add_parser("models")
    sub.add_parser("deactivate")
    sub.add_parser("predict")
    for name in ("evaluate", "promote"):
        sub.add_parser(name).add_argument("model_version")
    args = parser.parse_args(argv)

    settings, config = Settings.from_env(), PipelineConfig.from_env()
    store = ModelStore(settings.artifact_dir)
    source = PostgresCandleSource(settings.database_url)
    try:
        if args.command == "assess":
            return _assess(settings, config, source, args.source)
        if args.command == "train":
            return _train(settings, config, source, args.source)
        if args.command == "walkforward":
            from datetime import datetime, timezone

            from app.backtest import walk_forward

            try:
                report = walk_forward.run_walk_forward_backtest(config, source, args.source or settings.data_source,
                                                                folds=args.folds, model_type=args.model)
            except InsufficientDataError as error:
                print(f"Walk-forward backtest refused: {error}", file=sys.stderr)
                return 2
            stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
            directory = walk_forward.write(report, settings.artifact_dir / "reports" / f"walkforward-{stamp}")
            print(walk_forward.render(report))
            print("Report:", directory)
            return 0
        if args.command == "sensitivity":
            from datetime import datetime, timezone

            from app.evaluation import sensitivity

            try:
                report = sensitivity.run_sensitivity(config, source, args.source or settings.data_source)
            except InsufficientDataError as error:
                print(f"Sensitivity analysis refused: {error}", file=sys.stderr)
                return 2
            stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
            directory = sensitivity.write(report, settings.artifact_dir / "reports" / f"sensitivity-{stamp}")
            print(sensitivity.render(report))
            print("Report:", directory)
            return 0
        if args.command == "models":
            return _models(store)
        if args.command == "evaluate":
            return _evaluate(settings, store, source, args.model_version)
        if args.command == "promote":
            record = store.promote(args.model_version)
            metadata = store.metadata(args.model_version)
            print(f"Promoted {record['model_version']} (previous: {record['previous_version']}).")
            if metadata["is_demo_data"]:
                print("NOTE: this model was trained on simulated demo data; its predictions are labelled DEMO.")
            if metadata["evaluation_verdict"] != "BEATS_BASELINE":
                print(f"NOTE: evaluation verdict is {metadata['evaluation_verdict']}; every decision will be WAIT.")
            return 0
        if args.command == "deactivate":
            store.deactivate()
            print("No model is active.")
            return 0
        if args.command == "predict":
            from app.inference.predictor import Predictor

            print(json.dumps(Predictor(settings, store, source).predict(), indent=2))
            return 0
    except (ModelNotFoundError, IncompatibleArtifactError) as error:
        print(error, file=sys.stderr)
        return 2
    return 1



if __name__ == "__main__":
    sys.exit(main())
