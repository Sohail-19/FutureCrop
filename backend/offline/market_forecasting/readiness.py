"""Assess current readiness independently of retrospective, report-date-only tests."""

import json
from contextlib import closing
from datetime import date, datetime, time
from pathlib import Path

from app.modules.market.observations import INDIA, DataError
from app.modules.market.snapshot import open_snapshot
from app.modules.market.sources import DAILY_SOURCE

from .chronology import POLICY
from .dataset import _fingerprint, load_dataset


def _first_local_captures(path: Path, series_id: str, origin: datetime) -> dict[str, datetime]:
    """Find the earliest successful local capture of each surviving canonical OGD observation."""
    captures: dict[str, datetime] = {}
    series = bytes.fromhex(series_id)
    with closing(open_snapshot(path)) as db:
        rows = db.execute("""
            SELECT p.observed_on, f.value
            FROM observation_provenance AS p
            JOIN source_records AS r ON r.id = p.source_record_id
            JOIN data_sources AS s ON s.id = r.source_id
            JOIN json_each(s.manifest, '$.files') AS f ON json_extract(f.value, '$.name') = r.raw_file
            WHERE p.series_id = ? AND s.kind = ? AND r.series_id = p.series_id AND r.observed_on = p.observed_on
        """, (series, DAILY_SOURCE.kind))
        for observed_on, raw in rows:
            capture = json.loads(raw)
            if capture.get("http_status") != 200 or not isinstance(capture.get("retrieved_at"), str):
                continue
            stamp = datetime.fromisoformat(capture["retrieved_at"])
            if (stamp.utcoffset() is None or stamp.astimezone(INDIA).date() < date.fromisoformat(observed_on)
                    or stamp >= origin):
                continue
            if observed_on not in captures or stamp < captures[observed_on]:
                captures[observed_on] = stamp.astimezone(INDIA)
    return captures


def assess_readiness(path: Path, series_ids: list[str], as_of: date) -> dict:
    if not series_ids or len(series_ids) > 20 or len(set(series_ids)) != len(series_ids):
        raise DataError("Select between one and twenty distinct snapshot series IDs.")
    fingerprint = _fingerprint(path)
    origin = datetime.combine(as_of, time.min, tzinfo=INDIA)
    series_reports = []
    for series_id in series_ids:
        report = load_dataset(path, series_id).report
        coverage = report["coverage"]
        age = (as_of - date.fromisoformat(coverage["last_date"])).days
        local = _first_local_captures(path, series_id, origin)
        latest_local_day = max(local) if local else None
        horizons = []
        for result in report["horizons"]:
            horizon = result["calendar_days_ahead"]
            fresh = 1 <= age <= POLICY[horizon].max_origin_price_age
            blockers = [*result["blockers"], "source_publication_and_revision_timing_unverified"]
            if not fresh:
                blockers.append("stale_or_not_before_forecast_origin")
            horizons.append({
                "days_ahead": horizon, "retrospective_evaluation_eligible": result["forecasting_evaluation_eligible"],
                "historical_split_bounds": result["split_bounds"], "historical_pairs": result["all_aligned_pairs"],
                "historical_validation_origins": result["nonoverlapping_validation_origins"],
                "historical_test_origins": result["nonoverlapping_test_origins"],
                "fresh_by_reporting_date": fresh, "point_in_time_evaluation_eligible": False, "blockers": blockers,
            })
        series_reports.append({
            "series": report["series"], "sources": report["sources"], "coverage": coverage,
            "latest_report_age_days": age, "historical_analysis": report["eligibility"]["historical_visualization"],
            "seasonal_analysis": report["eligibility"]["seasonal_analysis"],
            "availability": {"basis": "first_successful_ogd_capture_in_this_snapshot",
                             "report_versions_seen_locally_before_origin": len(local),
                             "latest_locally_seen_observation_date": latest_local_day,
                             "first_local_capture_of_latest_seen_version": local.get(latest_local_day),
                             "verified_first_publication": None, "verified_revision_publication": None},
            "horizons": horizons,
        })
    if _fingerprint(path) != fingerprint:
        raise DataError("The snapshot changed during readiness assessment.")
    return {"schema_version": 1, "forecast_origin_ist": origin, "snapshot_version": report["snapshot_version"],
            "snapshot_sha256": report["snapshot_sha256"], "readiness": series_reports}
