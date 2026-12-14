"""Build immutable, offline SQLite snapshots from validated local acquisitions."""

import os
import sqlite3
from collections import Counter, defaultdict
from collections.abc import Iterable
from contextlib import closing
from datetime import date, datetime, timezone
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory

from .archive import INDIA, _json
from .inputs import Record, Source
from .records import DataError
from .series import canonical, coverage, identifier

DEFAULT_STORE = Path(__file__).resolve().parents[1] / "market_store"
SCHEMA_VERSION = 1
RECIPE_VERSION = 1
DIMENSIONS = ("locations", "markets", "commodities", "varieties", "grades", "series")


def _write_records(db: sqlite3.Connection, inputs):
    groups = defaultdict(lambda: defaultdict(list))
    for source, records in inputs:
        source_key = bytes.fromhex(source.id)
        db.execute("INSERT INTO data_sources VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", (
            source_key, source.kind, source.price_definition, source.url, source.terms, source.attribution,
            source.local_processing, source.public_display, source.redistribution, source.model_training,
            source.model_publication, _json(source.manifest).decode().strip(),
        ))
        for record in records:
            series_id, observed_on = None, None
            row = record.observation
            if row:
                *dimensions, values = canonical(source, record)
                for table, dimension in zip(DIMENSIONS, dimensions, strict=True):
                    placeholders = ", ".join("?" for _ in dimension)
                    db.execute(f"INSERT OR IGNORE INTO {table} VALUES ({placeholders})", dimension)
                series_id = dimensions[-1][0]
                observed_on = row.observation_date.isoformat()
            result = db.execute(
                "INSERT INTO source_records (source_id, raw_file, raw_row, original_fields, series_id, observed_on)"
                " VALUES (?, ?, ?, ?, ?, ?)",
                (source_key, record.file, record.number, _json(record.labels).decode().strip(), series_id, observed_on),
            )
            row_id = result.lastrowid
            if record.issue:
                db.execute("INSERT INTO quality_findings VALUES (?, ?, ?)", (row_id, "invalid", record.issue))
            elif row:
                groups[(series_id, observed_on)][values].append(row_id)
                if row.price_unit and not dimensions[-1][-2]:
                    db.execute("INSERT INTO quality_findings VALUES (?, ?, ?)", (
                        row_id, "unsupported_conversion", "Original values retained with a separate price unit or currency.",
                    ))
    return groups


def _deduplicate(db: sqlite3.Connection, groups):
    duplicates, conflicts = Counter(), Counter()
    for (series_id, day), distinct in sorted(groups.items()):
        for row_ids in distinct.values():
            duplicates[series_id] += len(row_ids) - 1
            db.executemany("INSERT INTO quality_findings VALUES (?, ?, ?)", (
                (row, "duplicate", "Equivalent observation; original source retained.") for row in row_ids[1:]
            ))
        if len(distinct) > 1:
            conflicts[series_id] += 1
            db.executemany("INSERT INTO quality_findings VALUES (?, ?, ?)", (
                (row, "conflict", "Different values for the same series and day; all variants quarantined.")
                for row_ids in distinct.values() for row in row_ids
            ))
            continue
        values, row_ids = next(iter(distinct.items()))
        db.execute("INSERT INTO market_prices VALUES (?, ?, ?, ?, ?, ?, ?)", (series_id, day, *values))
        db.executemany("INSERT INTO observation_provenance VALUES (?, ?, ?)", (
            (row_id, series_id, day) for row_id in row_ids
        ))
    return duplicates, conflicts


def _write_coverage(db: sqlite3.Connection, duplicates: Counter, conflicts: Counter, as_of: date) -> None:
    for series_id, verified, identified in db.execute(
        "SELECT id, verified_unit, identified_variety_and_grade FROM series ORDER BY id"
    ):
        prices, dates = [], []
        for day, price in db.execute("SELECT observed_on, modal_price FROM market_prices "
                                     "WHERE series_id = ? ORDER BY observed_on", (series_id,)):
            dates.append(date.fromisoformat(day))
            prices.append(Decimal(price))
        result = coverage(dates, prices, duplicates=duplicates[series_id], conflicts=conflicts[series_id],
                          verified_unit=bool(verified), identified=bool(identified), as_of=as_of)
        db.execute("INSERT INTO series_coverage VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", (
            series_id, result["observations"], dates[0].isoformat() if dates else None,
            dates[-1].isoformat() if dates else None, result["latest_display"], result["historical_visualization"],
            result["seasonal_analysis"], result["forecast_evaluation"], _json(result).decode().strip(),
        ))


def open_snapshot(path: Path) -> sqlite3.Connection:
    # Do not create journals or require persistence on the host.
    return sqlite3.connect(path.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)


def verify_snapshot(path: Path, expected_id: str | None = None) -> str:
    with closing(open_snapshot(path)) as db:
        version = db.execute("PRAGMA user_version").fetchone()[0]
        rows = db.execute("SELECT id, schema_version FROM dataset_versions").fetchall()
        if (version != SCHEMA_VERSION or len(rows) != 1 or rows[0][1] != version
                or (expected_id and rows[0][0] != expected_id)
                or db.execute("PRAGMA quick_check").fetchall() != [("ok",)]
                or db.execute("PRAGMA foreign_key_check").fetchone()):
            raise DataError("Existing SQLite snapshot did not pass integrity verification.")
        return rows[0][0]


def build_snapshot(inputs: Iterable[tuple[Source, Iterable[Record]]], output: Path = DEFAULT_STORE, *,
                   built_at: datetime | None = None) -> tuple[Path, bool]:
    # Order by immutable acquisition IDs so reversed or repeated input lists produce the same table ordering.
    ordered = {}
    for source, records in inputs:
        ordered[source.id] = (source, records)
    if not ordered:
        raise DataError("At least one attributable source is required.")
    stamp = built_at if built_at is not None else datetime.now(timezone.utc)
    if stamp.utcoffset() is None:
        raise DataError("The build timestamp must include a timezone.")
    retrieved = [datetime.fromisoformat(source.manifest["retrieved_at"]).astimezone(INDIA).date()
                 for source, _ in ordered.values() if source.manifest["retrieved_at"]]
    as_of = max(retrieved, default=date(2023, 8, 2))  # The retained CSV has a known last date and unknown retrieval date.
    dataset_id = identifier(SCHEMA_VERSION, RECIPE_VERSION, sorted(ordered))
    output.mkdir(parents=True, exist_ok=True)
    destination = output / f"{dataset_id}.sqlite3"
    if destination.exists():
        verify_snapshot(destination, dataset_id)
        return destination, True
    with TemporaryDirectory(prefix=".building-", dir=output) as directory:
        staged = Path(directory) / "snapshot.sqlite3"
        with closing(sqlite3.connect(staged)) as db, db:
            db.executescript(Path(__file__).with_name("schema.sql").read_text(encoding="utf-8"))
            db.execute("INSERT INTO dataset_versions VALUES (?, ?, ?, ?)", (
                dataset_id, SCHEMA_VERSION, stamp.astimezone(timezone.utc).isoformat(), as_of.isoformat(),
            ))
            groups = _write_records(db, (ordered[key] for key in sorted(ordered)))
            duplicates, conflicts = _deduplicate(db, groups)
            _write_coverage(db, duplicates, conflicts, as_of)
        verify_snapshot(staged, dataset_id)
        with staged.open("rb") as handle:
            os.fsync(handle.fileno())
        try:
            # A concurrent build cannot replace an existing completed snapshot.
            os.link(staged, destination)
        except FileExistsError:
            verify_snapshot(destination, dataset_id)
            return destination, True
    return destination, False


def snapshot_summary(path: Path) -> dict:
    dataset_id = verify_snapshot(path)
    with closing(open_snapshot(path)) as db:
        counts = {table: db.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
                  for table in (*DIMENSIONS, "data_sources", "source_records", "market_prices", "observation_provenance")}
        findings = dict(db.execute("SELECT code, count(*) FROM quality_findings GROUP BY code"))
        supported = dict(zip(("latest_display", "historical_visualization", "seasonal_analysis", "forecast_evaluation"),
                             db.execute("SELECT sum(latest_display), sum(historical_visualization), "
                                        "sum(seasonal_analysis), sum(forecast_evaluation) FROM series_coverage").fetchone(),
                             strict=True))
    return {"database": str(path), "dataset_id": dataset_id, "bytes": path.stat().st_size, **counts,
            "findings": findings, "series_eligibility": {key: count or 0 for key, count in supported.items()}}
