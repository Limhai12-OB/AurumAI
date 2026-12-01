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
        """Marks a version as the one that serves predictions. Always an explicit, manual step."""
        self.metadata(version)  # raises if unknown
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
        bundle = joblib.load(self.models_dir / version / "model.joblib")
        metadata = self.metadata(version)
        self._cache = (version, stamp, bundle, metadata)
        return bundle, metadata
