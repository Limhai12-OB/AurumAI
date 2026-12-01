"""Chronological splitting with purging. Rows are never shuffled.

A row's label looks ``horizon`` candles ahead, so the last ``horizon`` rows before any boundary
have targets that reach into the next segment. Those rows are purged (dropped from the earlier
segment) so no model is fitted on outcomes that overlap its evaluation period.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Split:
    train: slice
    validation: slice
    test: slice
    purge: int


@dataclass(frozen=True)
class Fold:
    number: int
    train: slice
    evaluate: slice


def chronological_split(n: int, train_fraction: float, validation_fraction: float, purge: int) -> Split:
    if train_fraction + validation_fraction >= 1:
        raise ValueError("train_fraction + validation_fraction must leave room for a test set")
    train_end = int(n * train_fraction)
    validation_end = int(n * (train_fraction + validation_fraction))
    split = Split(slice(0, train_end - purge), slice(train_end, validation_end - purge), slice(validation_end, n), purge)
    for name in ("train", "validation", "test"):
        part = getattr(split, name)
        if part.stop - part.start <= 0:
            raise ValueError(f"The {name} segment is empty after purging {purge} rows; more data is needed")
    return split


def walk_forward_folds(n: int, folds: int, min_train_fraction: float, purge: int) -> list[Fold]:
    """Expanding-window folds over rows [0, n): each fold trains on everything before its
    evaluation block (minus the purge gap) and evaluates on the next unseen block."""
    first_eval = int(n * min_train_fraction)
    block = (n - first_eval) // folds
    if block <= 0 or first_eval - purge <= 0:
        raise ValueError("Not enough rows for the requested walk-forward configuration")
    result = []
    for k in range(folds):
        start = first_eval + k * block
        stop = n if k == folds - 1 else start + block
        result.append(Fold(k + 1, slice(0, start - purge), slice(start, stop)))
    return result
