"""Versioned model artifacts on disk.

    <artifact_dir>/models/<model_version>/model.joblib   estimator + calibrator
    <artifact_dir>/models/<model_version>/metadata.json  everything needed to audit the model
    <artifact_dir>/active.json                           which version serves predictions

Versions are never overwritten, and nothing becomes active without an explicit ``promote``.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import joblib


class ModelNotFoundError(LookupError):
    pass


class IncompatibleArtifactError(RuntimeError):
    """A stored model cannot be used safely (damaged files or missing required parts)."""


#: Metadata every servable model must carry; without these a prediction cannot be audited.
REQUIRED_METADATA = (
    "model_version", "model_type", "data_source", "is_demo_data", "dataset_version", "feature_schema_version",
    "feature_names", "config", "calibration", "evaluation_verdict", "metrics", "split", "target",
)


def validate_artifact(bundle, metadata: dict) -> None:
    """Raises IncompatibleArtifactError unless the bundle and metadata are complete and consistent."""
    if not isinstance(bundle, dict) or "model" not in bundle or "calibrator" not in bundle:
        raise IncompatibleArtifactError("The model file does not contain a model and a calibrator.")
    for attribute in ("predict_proba",):
        if not hasattr(bundle["model"], attribute):
            raise IncompatibleArtifactError("The stored model cannot produce probabilities.")
    if not hasattr(bundle["calibrator"], "transform"):
        raise IncompatibleArtifactError("The stored calibrator is not usable.")
    missing = [key for key in REQUIRED_METADATA if key not in metadata]
    if missing:
        raise IncompatibleArtifactError(f"Model metadata is missing: {', '.join(missing)}.")
    if not isinstance(metadata["feature_names"], list) or not metadata["feature_names"]:
        raise IncompatibleArtifactError("Model metadata has no feature schema.")
    if "quality" not in metadata["calibration"] or "method" not in metadata["calibration"]:
        raise IncompatibleArtifactError("Model metadata has no calibration record.")


class ModelStore:
    def __init__(self, artifact_dir: Path):
        self.root = Path(artifact_dir)
        self.models_dir = self.root / "models"
        self.active_file = self.root / "active.json"
        self._cache: tuple[str, float, dict, dict] | None = None

    def save(self, version: str, bundle: dict, metadata: dict) -> Path:
        target = self.models_dir / version
        if target.exists():
            raise FileExistsError(f"Model version {version} already exists; artifacts are never overwritten")
        target.mkdir(parents=True)
        joblib.dump(bundle, target / "model.joblib")
        (target / "metadata.json").write_text(json.dumps(metadata, indent=2))
        return target

    def versions(self) -> list[str]:
        if not self.models_dir.exists():
            return []
        return sorted(p.name for p in self.models_dir.iterdir() if (p / "metadata.json").exists())

    def metadata(self, version: str) -> dict:
        path = self.models_dir / version / "metadata.json"
        if not path.exists():
            raise ModelNotFoundError(f"No model version {version}")
        return json.loads(path.read_text())

    def active_version(self) -> str | None:
        if not self.active_file.exists():
            return None
        version = json.loads(self.active_file.read_text()).get("model_version")
        return version if version and (self.models_dir / version / "model.joblib").exists() else None

    def promote(self, version: str) -> dict:
        """Marks a version as the one that serves predictions. Always an explicit, manual step.
        A version whose files are damaged or incomplete is refused."""
        metadata = self.metadata(version)  # raises if unknown
        try:
            bundle = joblib.load(self.models_dir / version / "model.joblib")
        except Exception as error:
            raise IncompatibleArtifactError(f"Model {version} could not be loaded: {type(error).__name__}.") from error
        validate_artifact(bundle, metadata)
        record = {"model_version": version, "promoted_at": datetime.now(timezone.utc).isoformat(),
                  "previous_version": self.active_version()}
        self.root.mkdir(parents=True, exist_ok=True)
        self.active_file.write_text(json.dumps(record, indent=2))
        self._cache = None
        return record

    def deactivate(self) -> None:
        if self.active_file.exists():
            self.active_file.unlink()
        self._cache = None

    def load_active(self) -> tuple[dict, dict] | None:
        """(bundle, metadata) of the active model, reloaded automatically when the selection changes."""
        version = self.active_version()
        if version is None:
            self._cache = None
            return None
        stamp = self.active_file.stat().st_mtime
        if self._cache and self._cache[0] == version and self._cache[1] == stamp:
            return self._cache[2], self._cache[3]
        try:
            bundle = joblib.load(self.models_dir / version / "model.joblib")
            metadata = self.metadata(version)
        except ModelNotFoundError:
            raise
        except Exception as error:  # unreadable pickle, truncated file, invalid JSON, missing library…
            raise IncompatibleArtifactError(f"Model {version} could not be loaded: {type(error).__name__}.") from error
        validate_artifact(bundle, metadata)
        self._cache = (version, stamp, bundle, metadata)
        return bundle, metadata
