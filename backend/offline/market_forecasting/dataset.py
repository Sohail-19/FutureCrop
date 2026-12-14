"""Read trustworthy snapshot observations and assess a single exact forecasting series."""

import hashlib
import json
import re
from contextlib import closing
from dataclasses import asdict, dataclass
from decimal import Decimal, InvalidOperation
from pathlib import Path
from sqlite3 import Row

import numpy as np
import pandas as pd

from app.modules.market.normalization import identifier
from app.modules.market.observations import DataError
from app.modules.market.snapshot import open_snapshot, verify_snapshot_connection
from app.modules.market.sources import DAILY_SOURCE, DMI_PRICE, KHANDELWAL_PRICE, KHANDELWAL_TRAINING, snapshot_source
from offline.market_data.inputs import LEGACY_SHA256
from offline.market_data.research import REVIEWED_EXTRACTS, REVIEWED_FILES, VERSION

from .chronology import POLICY, FeatureConfig, build_features, chronological_splits, spaced_evaluation, targets_for

RECIPE_VERSION = 1
_HEX = re.compile(r"[0-9a-f]{64}")
_DIMS = """
    SELECT s.*, q.statistics, l.state, l.district, m.name AS market, c.name AS commodity,
           v.name AS variety, g.name AS grade
    FROM series AS s JOIN series_coverage AS q ON q.series_id = s.id
    JOIN markets AS m ON m.id = s.market_id JOIN locations AS l ON l.id = m.location_id
    JOIN commodities AS c ON c.id = s.commodity_id JOIN varieties AS v ON v.id = s.variety_id
    JOIN grades AS g ON g.id = s.grade_id WHERE s.id = ?
"""


@dataclass(frozen=True)
class HistoricalDataset:
    report: dict
    observations: pd.DataFrame
    calendar: pd.DataFrame
    features: pd.DataFrame
    splits: dict[int, dict[str, pd.DataFrame]]


def _fingerprint(path: Path) -> tuple:
    info = path.stat()
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns


def _source_summary(row) -> dict:
    policy = snapshot_source(row, production=False)
    if policy is None:
        raise DataError("Snapshot has unreviewed or synthetic source metadata.")
    try:
        manifest = json.loads(row["manifest"])
        checksums = sorted({entry["sha256"] for entry in manifest["files"]})
        if not checksums or not all(_HEX.fullmatch(sha) for sha in checksums):
            raise ValueError
    except (ValueError, KeyError, TypeError):
        raise DataError("Snapshot source lacks verified file checksums.") from None
    kind = row["kind"]
    if kind == "legacy_csv" and (manifest.get("verified_genuine_csv") is not True or checksums != [LEGACY_SHA256]):
        raise DataError("The legacy source is outside the verified original CSV boundary.")
    ogd_reviewed = (
        kind == DAILY_SOURCE.kind and row["price_definition"] == DMI_PRICE
        and row["model_training"] == DAILY_SOURCE.model_training
        and isinstance(bundle_id := manifest.get("bundle_id"), str) and bool(_HEX.fullmatch(bundle_id))
    )
    research_reviewed = (
        kind == "khandelwal_v134" and row["price_definition"] == KHANDELWAL_PRICE
        and row["model_training"] == KHANDELWAL_TRAINING and manifest.get("version") == VERSION
        and manifest.get("price_unit_basis") == "publisher_declared_inr_per_quintal"
        and all(entry.get("year") in REVIEWED_EXTRACTS and REVIEWED_FILES.get(entry.get("year")) == entry["sha256"]
                and REVIEWED_EXTRACTS.get(entry.get("year")) == entry.get("extract_sha256")
                for entry in manifest["files"])
    )
    return {
        "id": row["id"].hex(), "kind": kind, "source_url": policy.source_url, "license_url": policy.license_url,
        "file_checksums": checksums, "local_experimentation": policy.local_inspection,
        "forecast_use_after_measurement_check": ogd_reviewed or research_reviewed,
        "redistribution_policy": policy.redistribution,
    }


def _price(value) -> Decimal | None:
    if value is None:
        return None
    amount = Decimal(value)
    if not amount.is_finite() or amount <= 0 or not np.isfinite(float(amount)):
        raise ValueError
    return amount


def _read_observations(db, binary_id: bytes) -> pd.DataFrame:
    records = db.execute("""
        SELECT p.observed_on, p.min_price, p.modal_price, p.max_price, p.arrival_quantity, p.arrival_unit,
               (SELECT count(*) FROM source_records AS r
                JOIN observation_provenance AS o ON o.source_record_id = r.id
                WHERE r.series_id = p.series_id AND r.observed_on = p.observed_on
                  AND o.series_id = p.series_id AND o.observed_on = p.observed_on) AS provenance_count
        FROM market_prices AS p
        WHERE p.series_id = ? AND NOT EXISTS (
            SELECT 1 FROM source_records AS r JOIN quality_findings AS q ON q.source_record_id = r.id
            WHERE r.series_id = p.series_id AND r.observed_on = p.observed_on AND q.code = 'conflict'
        )
        ORDER BY p.observed_on
    """, (binary_id,)).fetchall()
    if not records or any(record["provenance_count"] == 0 for record in records):
        raise DataError("The series lacks attributable, conflict-free observations.")
    observations = pd.DataFrame.from_records(
        [tuple(row)[:-1] for row in records],
        columns=["observation_date", "min_price", "modal_price", "max_price", "arrival_quantity", "arrival_unit"],
    ).set_index("observation_date")
    try:
        dates = pd.DatetimeIndex(pd.to_datetime(observations.index, format="%Y-%m-%d", errors="raise"), name="observation_date")
        if dates.isna().any() or dates.has_duplicates or not dates.is_monotonic_increasing:
            raise ValueError
        for minimum, modal, maximum in observations[["min_price", "modal_price", "max_price"]].itertuples(index=False, name=None):
            low, target, high = map(_price, (minimum, modal, maximum))
            if target is None or (low is not None and low > target) or (high is not None and high < target):
                raise ValueError
    except (InvalidOperation, OverflowError, TypeError, ValueError):
        raise DataError("Snapshot series contains invalid dates or prices.") from None
    observations.index = dates
    return observations


def _compatible_arrivals(observations: pd.DataFrame, sources: list[dict]) -> str | None:
    recorded = observations.loc[observations["arrival_quantity"].notna()]
    if recorded.empty or not all(source["kind"] == DAILY_SOURCE.kind
                                 and source["forecast_use_after_measurement_check"] for source in sources):
        return None
    units = recorded["arrival_unit"].unique()
    amounts = pd.to_numeric(recorded["arrival_quantity"], errors="coerce")
    if len(units) == 1 and units[0] in {"kg", "quintal", "tonne"} and (np.isfinite(amounts) & (amounts >= 0)).all():
        return units[0]
    return None


def _coverage(observations: pd.DataFrame, calendar: pd.DataFrame, stored: dict) -> dict:
    dates = observations.index
    gaps = dates.to_series().diff().dt.days.sub(1).dropna()
    months = dates.to_series().groupby([dates.year, dates.month]).size()
    repeated_months = months[months >= 3].groupby(level=1).size()
    return {
        "observations": len(dates), "first_date": dates[0].date().isoformat(), "last_date": dates[-1].date().isoformat(),
        "calendar_days": len(calendar), "missing_calendar_days": len(calendar) - len(dates),
        "reporting_fraction": len(dates) / len(calendar), "longest_gap_days": int(gaps.max()) if not gaps.empty else 0,
        "duplicates_excluded_at_ingest": int(stored["duplicates"]), "quarantined_conflict_days": int(stored["conflict_dates"]),
        "months_observed_in_at_least_two_years": sorted(int(month) for month in repeated_months[repeated_months >= 2].index),
    }


def _assess_horizon(horizon: int, splits: dict, coverage: dict, common_blockers: list[str]) -> dict:
    rule = POLICY[horizon]
    val = spaced_evaluation(splits["validation"], horizon)
    test = spaced_evaluation(splits["test"], horizon)
    cutoff = len(val) // 2
    calibration_count = len(val) - cutoff
    blockers = list(common_blockers)
    checks = [
        (coverage["calendar_days"] >= rule.span_days, "short_calendar_span"),
        (coverage["reporting_fraction"] >= rule.reporting_fraction, "sparse_reporting"),
        (coverage["longest_gap_days"] <= rule.max_gap, "long_reporting_gap"),
        (len(splits["train"]) >= rule.train_pairs, "too_few_train_pairs"),
        (len(val) >= rule.validation_origins, "too_few_spaced_validation_origins"),
        (len(test) >= rule.test_origins, "too_few_spaced_test_origins"),
    ]
    blockers.extend(reason for passed, reason in checks if not passed)
    bounds = {
        split: {"first_origin": rows.index[0].date().isoformat(), "last_target": rows["target_date"].iloc[-1].date().isoformat()}
        if not rows.empty else None
        for split, rows in splits.items()
    }
    return {
        "calendar_days_ahead": horizon, "forecasting_evaluation_eligible": not blockers, "blockers": blockers,
        "all_aligned_pairs": {name: len(rows) for name, rows in splits.items()}, "split_bounds": bounds,
        "nonoverlapping_validation_origins": len(val), "nonoverlapping_test_origins": len(test),
        "interval_estimation_eligible": not blockers and cutoff >= 20 and calibration_count >= 30 and len(test) >= 30,
        "interval_tuning_origins": cutoff, "interval_calibration_origins": calibration_count,
    }


def load_dataset(path: Path, series_id: str, config: FeatureConfig = FeatureConfig()) -> HistoricalDataset:
    if not _HEX.fullmatch(series_id):
        raise DataError("Select one exact 64-character snapshot series identifier.")
    binary_id = bytes.fromhex(series_id)
    prior = _fingerprint(path)
    with path.open("rb") as file:
        snapshot_sha256 = hashlib.file_digest(file, "sha256").hexdigest()
    with closing(open_snapshot(path)) as db:
        snapshot_id = verify_snapshot_connection(db)
        if not _HEX.fullmatch(snapshot_id):
            raise DataError("Snapshot dataset identifier is invalid.")
        db.row_factory = Row
        series = db.execute(_DIMS, (binary_id,)).fetchone()
        if series is None:
            raise DataError("This series is absent from the selected snapshot.")
        stored = json.loads(series["statistics"])
        sources = [_source_summary(row) for row in db.execute("""
            SELECT DISTINCT d.* FROM data_sources AS d
            JOIN source_records AS r ON r.source_id = d.id
            JOIN observation_provenance AS o ON o.source_record_id = r.id
            WHERE o.series_id = ? ORDER BY d.id
        """, (binary_id,))]
        if not sources:
            raise DataError("No admissible sources are attached to the series.")
        observations = _read_observations(db, binary_id)
    if _fingerprint(path) != prior:
        raise DataError("The snapshot changed during preparation.")
    days = pd.date_range(observations.index[0], observations.index[-1], name="observation_date")
    calendar = observations.reindex(days)
    calendar["modal_price"] = pd.to_numeric(calendar["modal_price"], errors="raise")
    arrival_unit = _compatible_arrivals(observations, sources) if config.include_arrivals else None
    if arrival_unit:
        calendar["arrival_quantity"] = pd.to_numeric(calendar["arrival_quantity"], errors="raise")
    features = build_features(calendar, config, compatible_arrival_unit=arrival_unit)
    coverage = _coverage(observations, calendar, stored)
    measurement_ok = (series["verified_unit"] == 1 and series["currency"] == "INR"
                      and series["price_unit"] == "quintal" and series["price_definition"] in {DMI_PRICE, KHANDELWAL_PRICE})
    rights_ok = all(source["forecast_use_after_measurement_check"] for source in sources)
    blockers = []
    if not measurement_ok:
        blockers.append("unverified_or_incompatible_modal_price_definition")
    if not series["identified_variety_and_grade"]:
        blockers.append("unresolved_variety_or_grade")
    if not rights_ok:
        blockers.append("forecast_source_permission_or_provenance_unresolved")
    if coverage["quarantined_conflict_days"]:
        blockers.append("unresolved_source_conflicts")
    splits = {horizon: chronological_splits(targets_for(calendar, features, horizon), days) for horizon in POLICY}
    identity = {key: series[key] for key in (
        "state", "district", "market", "commodity", "variety", "grade", "currency", "price_unit", "price_definition",
    )}
    identity.update(series_id=series_id, market_id=series["market_id"].hex(), commodity_id=series["commodity_id"].hex())
    config_json = asdict(config)
    report = {
        "recipe_version": RECIPE_VERSION,
        "dataset_version": identifier(RECIPE_VERSION, snapshot_id, snapshot_sha256, series_id, config_json),
        "snapshot_version": snapshot_id, "snapshot_sha256": snapshot_sha256, "series": identity, "sources": sources,
        "coverage": coverage, "features": config_json, "compatible_arrival_unit": arrival_unit,
        "eligibility": {
            "local_experimentation": True,
            "historical_visualization": measurement_ok and coverage["observations"] >= 30,
            "seasonal_analysis": not blockers and coverage["calendar_days"] >= 730 and coverage["reporting_fraction"] >= .60
            and len(coverage["months_observed_in_at_least_two_years"]) == 12,
            "public_prediction": False,
            "artifact_redistribution": False,
        },
        "horizons": [_assess_horizon(horizon, splits[horizon], coverage, blockers) for horizon in POLICY],
    }
    return HistoricalDataset(report, observations, calendar, features, splits)
