"""Read-only access to the candles collected by the AurumAI backend (table ``market_candle``).

The ML service never writes market data and never talks to the data provider.
"""
from __future__ import annotations

from datetime import datetime
from typing import Protocol

import pandas as pd

from app.config import SYMBOL

CANDLE_COLUMNS = ["time", "open", "high", "low", "close", "volume", "complete", "validation_status"]


class CandleSource(Protocol):
    def available_sources(self) -> dict[str, int]: ...

    def load(self, data_source: str, timeframe: str, *, latest: int | None = None,
             start: datetime | None = None, end: datetime | None = None) -> pd.DataFrame: ...


class PostgresCandleSource:
    def __init__(self, database_url: str):
        self._database_url = database_url

    def _connect(self):
        import psycopg  # imported lazily so unit tests do not need a database driver

        return psycopg.connect(self._database_url, connect_timeout=5)

    def available_sources(self) -> dict[str, int]:
        """Number of stored 15m candles per data source."""
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                "select data_source, count(*) from market_candle where symbol = %s and timeframe = '15m' group by 1",
                (SYMBOL,),
            )
            return {row[0]: int(row[1]) for row in cur.fetchall()}

    def load(self, data_source: str, timeframe: str, *, latest: int | None = None,
             start: datetime | None = None, end: datetime | None = None) -> pd.DataFrame:
        """Candles for one source and timeframe, oldest first. ``latest`` keeps only the newest N."""
        conditions = ["symbol = %s", "timeframe = %s", "data_source = %s"]
        params: list = [SYMBOL, timeframe, data_source]
        if start is not None:
            conditions.append("candle_timestamp >= %s")
            params.append(start)
        if end is not None:
            conditions.append("candle_timestamp <= %s")
            params.append(end)
        query = (
            "select candle_timestamp, open::float8, high::float8, low::float8, close::float8, volume::float8, "
            "complete, validation_status from market_candle where " + " and ".join(conditions)
            + " order by candle_timestamp desc"
        )
        if latest is not None:
            query += " limit %s"
            params.append(int(latest))
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(query, params)
            rows = cur.fetchall()
        frame = pd.DataFrame(rows, columns=CANDLE_COLUMNS)
        frame["time"] = pd.to_datetime(frame["time"], utc=True)
        return frame.iloc[::-1].reset_index(drop=True)


def resolve_data_source(source: CandleSource, requested: str) -> str:
    """Resolves ``auto`` to a concrete source. Real provider data always wins over demo data."""
    if requested.lower() != "auto":
        return requested.upper()
    available = source.available_sources()
    real = {name: count for name, count in available.items() if name != "DEMO" and count > 0}
    if real:
        return max(real, key=real.get)
    return "DEMO"
