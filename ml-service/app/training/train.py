"""Training entry point: ``python -m app.training.train [--source DEMO|TWELVE_DATA|auto]``."""
from __future__ import annotations

import sys

from app.cli import main

if __name__ == "__main__":
    sys.exit(main(["train", *sys.argv[1:]]))
