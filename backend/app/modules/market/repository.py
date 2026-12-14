"""Indexed, immutable access to one explicitly configured and reviewed SQLite snapshot."""

import hashlib
import re
import sqlite3
from contextlib import contextmanager
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from pathlib import Path
from threading import Lock
from time import monotonic

from fastapi import HTTPException
from pydantic import TypeAdapter, ValidationError

from ...core.config import BACKEND_ENV_FILE, Settings
from .normalization import COMMODITY_ALIASES, STATE_ALIASES, label
from .observations import DataError
from .schemas import (
    HistoricalPrice, HistoricalSeries, HistoryQuery, HistoryWindow, Identity, Pagination, PriceHistory, SeriesIdentity,
    SeriesQuality, SeriesQuery, SeriesSummary, SnapshotCoverage,
)
from .snapshot import open_snapshot, verify_snapshot_connection
from .sources import DMI_PRICE, snapshot_source

_FIELDS = {
    "state": "l.state", "district": "l.district", "market": "m.name",
    "commodity": "c.name", "variety": "v.name", "grade": "g.name",
}
_IDS = {"series_id": "s.id", "market_id": "s.market_id", "commodity_id": "s.commodity_id"}
_DIMENSIONS = """
    FROM series_coverage AS q JOIN series AS s ON s.id = q.series_id
    JOIN markets AS m ON m.id = s.market_id JOIN locations AS l ON l.id = m.location_id
    JOIN commodities AS c ON c.id = s.commodity_id JOIN varieties AS v ON v.id = s.variety_id
    JOIN grades AS g ON g.id = s.grade_id
"""
_SERIES_COLUMNS = """
    SELECT lower(hex(s.id)) AS series_id, lower(hex(m.id)) AS market_id,
           lower(hex(c.id)) AS commodity_id, l.state, l.district, m.name AS market, c.name AS commodity,
           v.name AS variety, g.name AS grade, m.provider_market_id, c.provider_commodity_id,
           s.price_definition, s.currency, s.price_unit, s.verified_unit AS price_unit_verified, q.statistics
"""
_MAX_SOURCES = 256
_SOURCE_IDS = TypeAdapter(list[Identity])


def pagination(offset: int, limit: int, returned: int, total: int, *, consumed: int | None = None) -> Pagination:
    following = offset + (returned if consumed is None else consumed)
    truncated = following < total and following > 10_000
    return Pagination(offset=offset, limit=limit, returned=returned, total=total,
                      next_offset=following if following < total and not truncated else None, truncated=truncated)


def _where(query: SeriesQuery) -> tuple[str, list]:
    aliases = {"state": STATE_ALIASES, "commodity": COMMODITY_ALIASES}
    sql, values = ["q.observations > 0"], []
    for field, value in query.filters().items():
        sql.append(f"{_FIELDS[field]} = ?")
        values.append(label(value, aliases.get(field)))
    for field, column in _IDS.items():
        if value := getattr(query, field):
            sql.append(f"{column} = ?")
            values.append(bytes.fromhex(value))
    return " WHERE " + " AND ".join(sql), values


def _summary(row: sqlite3.Row) -> SeriesSummary:
    return SeriesSummary(series=SeriesIdentity.model_validate(dict(row)),
                         quality=SeriesQuality.model_validate_json(row["statistics"]))


def _coverage(db: sqlite3.Connection, sources) -> SnapshotCoverage:
    metadata = db.execute("SELECT id AS dataset_version, schema_version, built_at, as_of_date FROM dataset_versions").fetchone()
    stats = db.execute("""
        SELECT min(q.first_date) AS first_observation_date, max(q.last_date) AS last_observation_date,
               count(DISTINCT s.market_id) AS market_count, count(DISTINCT s.commodity_id) AS commodity_count,
               count(*) AS series_count, coalesce(sum(q.observations), 0) AS observation_count,
               coalesce(sum(CASE WHEN s.verified_unit THEN q.observations ELSE 0 END), 0) AS verified_unit_observations,
               count(*) FILTER (WHERE json_extract(q.statistics, '$.missing_calendar_days') > 0) AS series_with_gaps,
               count(*) FILTER (WHERE json_extract(q.statistics, '$.conflict_dates') > 0) AS series_with_conflicts,
               coalesce(sum(q.seasonal_analysis), 0) AS seasonal_series_count,
               coalesce(sum(q.forecast_evaluation), 0) AS forecasting_candidate_count
        FROM series_coverage AS q JOIN series AS s ON s.id = q.series_id WHERE q.observations > 0
    """).fetchone()
    result = SnapshotCoverage(**dict(metadata), **dict(stats), sources=sources)
    if result.built_at.utcoffset() is None or (result.last_observation_date and result.last_observation_date > result.as_of_date):
        raise DataError("Invalid market dataset coverage metadata.")
    return result


def _check_release(db: sqlite3.Connection) -> None:
    # Fail closed even when a digest is supplied for the wrong snapshot.
    bad_prices = db.execute("""
        SELECT 1 FROM market_prices AS p JOIN series AS s ON s.id = p.series_id
        WHERE s.price_definition != ? OR s.currency IS NOT 'INR' OR s.price_unit IS NOT 'quintal'
          OR s.verified_unit != 1 OR NOT EXISTS (
                SELECT 1 FROM source_records AS r JOIN observation_provenance AS o ON o.source_record_id = r.id
                WHERE r.series_id = p.series_id AND r.observed_on = p.observed_on
                  AND o.series_id = p.series_id AND o.observed_on = p.observed_on
          ) LIMIT 1
    """, (DMI_PRICE,)).fetchone()
    if bad_prices:
        raise DataError("Unapproved prices in market dataset.")


def _file_state(path: Path) -> tuple:
    stat = path.stat()
    return stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns


class MarketRepository:
    def __init__(self, settings: Settings):
        self.state = "unconfigured"
        self.metadata: SnapshotCoverage | None = None
        self.verified_sha256: str | None = None
        self._db: sqlite3.Connection | None = None
        self._lock = Lock()
        path = settings.market_snapshot_path
        if path is None:
            return
        production = settings.environment == "production"
        expected = settings.market_snapshot_sha256
        self.state = "production_blocked" if production else "unavailable"
        if production and (not expected or not re.fullmatch(r"[0-9a-fA-F]{64}", expected)):
            return
        db = None
        try:
            path = (BACKEND_ENV_FILE.parent / path).resolve(strict=True)
            if not path.is_file():
                return
            before = _file_state(path)
            if expected:
                with path.open("rb") as file:
                    if hashlib.file_digest(file, "sha256").hexdigest() != expected.lower():
                        return
            db = open_snapshot(path, check_same_thread=False)
            db.execute("PRAGMA query_only = ON")
            db.execute("PRAGMA trusted_schema = OFF")
            deadline = monotonic() + 10
            db.set_progress_handler(lambda: monotonic() >= deadline, 1000)
            verify_snapshot_connection(db)
            db.row_factory = sqlite3.Row
            rows = db.execute("SELECT * FROM data_sources ORDER BY kind, id LIMIT ?", (_MAX_SOURCES + 1,)).fetchall()
            sources = [snapshot_source(row, production=production) for row in rows]
            if not rows or len(rows) > _MAX_SOURCES or any(source is None for source in sources):
                return
            if production:
                _check_release(db)
            metadata = _coverage(db, sources)
            if _file_state(path) != before:
                return
            db.set_progress_handler(None, 0)
            self._db, db = db, None
            self.metadata = metadata
            self.verified_sha256 = expected.lower() if expected else None
            self.state = "public" if production else "local_only"
        except (OSError, sqlite3.Error, DataError, ValidationError, ValueError, TypeError):
            pass
        finally:
            if db is not None:
                db.close()

    @contextmanager
    def _connection(self):
        with self._lock:
            db = self._db
            if db is None:
                raise HTTPException(503)
            deadline = monotonic() + 2
            db.set_progress_handler(lambda: monotonic() >= deadline, 1000)
            try:
                yield db
            except (sqlite3.Error, ValidationError, ValueError, TypeError, InvalidOperation):
                raise HTTPException(503) from None
            finally:
                db.set_progress_handler(None, 0)

    def close(self) -> None:
        with self._lock:
            if self._db is not None:
                self._db.close()
                self._db = None

    def discover(self, query: SeriesQuery) -> HistoricalSeries:
        where, parameters = _where(query)
        with self._connection() as db:
            count = db.execute("SELECT count(*)" + _DIMENSIONS + where, parameters).fetchone()[0]
            rows = db.execute(_SERIES_COLUMNS + _DIMENSIONS + where + """
                ORDER BY l.state, l.district, m.name, c.name, v.name, g.name, s.id LIMIT ? OFFSET ?
            """, (*parameters, query.limit, query.offset)).fetchall()
            return HistoricalSeries(dataset_version=self.metadata.dataset_version, records=[_summary(row) for row in rows],
                                    pagination=pagination(query.offset, query.limit, len(rows), count))

    def _window_sources(self, db: sqlite3.Connection, parameters: tuple):
        ids = {row[0] for row in db.execute("""
            SELECT DISTINCT lower(hex(r.source_id))
            FROM source_records AS r JOIN observation_provenance AS p ON p.source_record_id = r.id
            WHERE r.series_id = ? AND r.observed_on BETWEEN ? AND ?
        """, parameters)}
        return [source for source in self.metadata.sources if source.identifier in ids]

    def observed_modal_prices(self, series_id: Identity, first: date | None, last: date | None):
        """Read up to ten years of actual daily observations for one exact series."""
        series_key = bytes.fromhex(series_id)
        with self._connection() as db:
            row = db.execute(_SERIES_COLUMNS + _DIMENSIONS + " WHERE s.id = ? AND q.observations > 0",
                             (series_key,)).fetchone()
            if row is None:
                raise HTTPException(404)
            series = _summary(row)
            last = last or series.quality.last_date
            first = first or max(series.quality.first_date, last - timedelta(days=3659))
            if not 0 <= (last - first).days < 3660:
                raise HTTPException(422)
            parameters = (series_key, first.isoformat(), last.isoformat())
            prices = [(date.fromisoformat(item[0]), Decimal(item[1])) for item in db.execute("""
                SELECT observed_on, modal_price FROM market_prices
                WHERE series_id = ? AND observed_on BETWEEN ? AND ? ORDER BY observed_on LIMIT 3660
            """, parameters)]
            if any(not price.is_finite() or price <= 0 for _, price in prices):
                raise HTTPException(503)
            return series, prices, self._window_sources(db, parameters), first, last

    def history(self, query: HistoryQuery) -> PriceHistory:
        where, parameters = _where(query)
        with self._connection() as db:
            candidates = db.execute(_SERIES_COLUMNS + _DIMENSIONS + where + " LIMIT 2", parameters).fetchall()
            if not candidates:
                raise HTTPException(404)
            if len(candidates) > 1:
                raise HTTPException(409)
            series = _summary(candidates[0])
            parameters = (bytes.fromhex(series.series.series_id), query.start_date.isoformat(), query.end_date.isoformat())
            stats = db.execute("""
                SELECT count(*), min(observed_on), max(observed_on),
                       max(julianday(observed_on) - julianday(previous) - 1)
                FROM (
                    SELECT observed_on, lag(observed_on) OVER (ORDER BY observed_on) AS previous
                    FROM market_prices WHERE series_id = ? AND observed_on BETWEEN ? AND ?
                )
            """, parameters).fetchone()
            rows = db.execute("""
                SELECT p.observed_on AS observation_date, p.min_price, p.modal_price, p.max_price,
                       (SELECT json_group_array(source) FROM (
                           SELECT DISTINCT lower(hex(r.source_id)) AS source
                           FROM source_records AS r JOIN observation_provenance AS o ON o.source_record_id = r.id
                           WHERE r.series_id = p.series_id AND r.observed_on = p.observed_on
                           ORDER BY source
                       )) AS source_ids
                FROM market_prices AS p WHERE p.series_id = ? AND p.observed_on BETWEEN ? AND ?
                ORDER BY p.observed_on LIMIT ? OFFSET ?
            """, (*parameters, query.limit, query.offset)).fetchall()
            records = [HistoricalPrice(**{key: row[key] for key in ("observation_date", "min_price", "modal_price", "max_price")},
                                       source_ids=_SOURCE_IDS.validate_json(row["source_ids"])) for row in rows]
            # Report only attributable sources present in the requested window.
            sources = self._window_sources(db, parameters)
            return PriceHistory(dataset_version=self.metadata.dataset_version, series=series, records=records,
                                sources=sources, window=_window(query, stats),
                                pagination=pagination(query.offset, query.limit, len(rows), stats[0]))


def _window(query: HistoryQuery, stats: sqlite3.Row) -> HistoryWindow:
    count, first, last, internal_gap = stats
    duration = (query.end_date - query.start_date).days + 1
    gap = duration
    if count:
        gap = max((date.fromisoformat(first) - query.start_date).days,
                  (query.end_date - date.fromisoformat(last)).days, int(internal_gap or 0))
    return HistoryWindow(start_date=query.start_date, end_date=query.end_date, observed_days=count,
                         calendar_days=duration, missing_calendar_days=duration - count, longest_gap_days=gap,
                         reporting_fraction=round(count / duration, 6))
