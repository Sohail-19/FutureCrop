"""Synthetic, offline fixtures for forecasting infrastructure. No market performance evidence."""

import hashlib
import json
import sqlite3
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone

import numpy as np
import pandas as pd
import pytest

from app.modules.market.observations import DataError, RowLocation, normalize_record
from app.modules.market.sources import DAILY_SOURCE
from offline.market_data.inputs import LEGACY_SHA256
from offline.market_data.read_model import build_snapshot
from offline.market_forecasting.__main__ import baseline, main, prepare
from offline.market_forecasting.chronology import (
    FeatureConfig, build_features, chronological_splits, spaced_evaluation, targets_for, walk_forward,
)
from offline.market_forecasting.dataset import load_dataset
from offline.market_forecasting.evaluation import baseline_predictions, daily_naive_scale, interval_metrics, point_metrics
from offline.market_forecasting.readiness import assess_readiness

STAMP = datetime(2026, 1, 10, tzinfo=timezone.utc)
FIRST = date(2022, 1, 1)
FIXTURE = replace(DAILY_SOURCE, manifest={
    "retrieved_at": STAMP.isoformat(), "bundle_id": "d" * 64, "files": [{"sha256": "e" * 64}],
})


def row(day, number=1, *, price=100, market="Fixture Mandi", variety="Named", grade="FAQ",
        commodity="Paddy", unit="quintal", arrival=""):
    return normalize_record({
        "State": "Fixture State", "District": "Fixture District", "Market": market, "Commodity": commodity,
        "Variety": variety, "Grade": grade, "Arrival_Date": day.isoformat(), "Min Price": str(price - 1),
        "Max Price": str(price + 1), "Modal Price": str(price), "Price Unit": unit,
        "Arrivals": arrival, "Arrival Unit": "tonne" if arrival != "" else "",
    }, RowLocation("ogd_daily", STAMP, "fixture.csv", number), currency="INR")


def _snapshot(tmp_path, source, records):
    path, _ = build_snapshot([(source, records)], tmp_path, built_at=STAMP)
    with sqlite3.connect(path) as db:
        ids = db.execute("""SELECT lower(hex(s.id)), c.name, v.name, g.name, m.name
            FROM series s JOIN commodities c ON c.id=s.commodity_id JOIN varieties v ON v.id=s.variety_id
            JOIN grades g ON g.id=s.grade_id JOIN markets m ON m.id=s.market_id
            ORDER BY c.name,v.name,g.name,m.name""").fetchall()
    return path, ids


@pytest.fixture(scope="module")
def dense(tmp_path_factory):
    dates = [FIRST + timedelta(days=offset) for offset in range(1200)]
    records = [row(day, index + 1, price=100 + index % 13, arrival=str(index % 8)) for index, day in enumerate(dates)
               if index % 10 != 4]
    return _snapshot(tmp_path_factory.mktemp("synthetic-dense"), FIXTURE, records)


def test_exact_series_selection_keeps_price_definition_variety_grade_and_paddy_identity(tmp_path):
    records = [
        row(FIRST, 1), row(FIRST + timedelta(days=2), 2, price=102), row(FIRST, 3),
        row(FIRST, 4, grade="Medium"), row(FIRST, 5, variety="Second"), row(FIRST, 6, commodity="Rice"),
        row(FIRST, 7, market="Fixture Mandi 2"), row(FIRST, 8, unit="number"),
        row(FIRST + timedelta(days=1), 9), row(FIRST + timedelta(days=1), 10, price=103),
    ]
    path, ids = _snapshot(tmp_path, FIXTURE, records)
    assert len(ids) == 6
    datasets = [load_dataset(path, series_id) for series_id, *_ in ids]
    found = next(d for d in datasets if d.report["coverage"]["observations"] == 2)
    assert found.report["series"]["commodity"] == "paddy"
    assert list(found.observations["modal_price"]) == ["100", "102"]
    assert found.observations.index.is_monotonic_increasing
    assert found.report["coverage"]["duplicates_excluded_at_ingest"] == 1
    assert found.report["coverage"]["quarantined_conflict_days"] == 1
    assert found.report["coverage"]["missing_calendar_days"] == 1
    assert np.isnan(found.calendar["modal_price"].iloc[1])
    incompatible = next(d for d in datasets if d.report["series"]["price_unit"] == "number")
    assert "unverified_or_incompatible_modal_price_definition" in incompatible.report["horizons"][0]["blockers"]


def test_source_eligibility_keeps_legacy_for_local_inspection_only(tmp_path):
    legacy = replace(FIXTURE, kind="legacy_csv", price_definition="legacy_reported_min_modal_max_definition_unverified",
                     url=None, terms=None, local_processing="owner_authorized", model_training="hold",
                     manifest={"retrieved_at": None, "verified_genuine_csv": True, "files": [{"sha256": LEGACY_SHA256}]})
    path, ids = _snapshot(tmp_path / "legacy", legacy, [row(FIRST)])
    dataset = load_dataset(path, ids[0][0])
    assert dataset.report["eligibility"]["local_experimentation"]
    assert not dataset.report["eligibility"]["public_prediction"] and not dataset.report["eligibility"]["artifact_redistribution"]
    assert "forecast_source_permission_or_provenance_unresolved" in dataset.report["horizons"][0]["blockers"]
    assert not dataset.report["horizons"][0]["forecasting_evaluation_eligible"]
    with pytest.raises(DataError, match="Selected horizon is ineligible"):
        prepare(dataset, 1, tmp_path / "blocked")
    assert not (tmp_path / "blocked").exists()


def test_unreviewed_or_synthetic_source_is_rejected(tmp_path):
    source = replace(FIXTURE, kind="synthetic", local_processing="allowed")
    path, ids = _snapshot(tmp_path, source, [row(FIRST)])
    with pytest.raises(DataError, match="unreviewed or synthetic"):
        load_dataset(path, ids[0][0])


def test_readiness_separates_retrospective_eligibility_from_current_evidence(dense):
    path, ids = dense
    report = assess_readiness(path, [ids[0][0]], date(2026, 12, 17))
    series, = report["readiness"]
    assert all(item["retrospective_evaluation_eligible"] for item in series["horizons"])
    assert not any(item["point_in_time_evaluation_eligible"] for item in series["horizons"])
    assert all("stale_or_not_before_forecast_origin" in item["blockers"] for item in series["horizons"])


def test_readiness_uses_only_exact_versions_captured_before_midnight_ist(tmp_path):
    def source(byte, stamp):
        return replace(FIXTURE, manifest={**FIXTURE.manifest, "bundle_id": byte * 64, "retrieved_at": stamp,
                       "files": [{"sha256": byte * 64, "name": "fixture.csv", "retrieved_at": stamp, "http_status": 200}]})

    past = source("a", "2026-01-08T18:29:59+00:00")
    at_origin = source("b", "2026-01-08T18:30:00+00:00")
    late = source("c", "2026-01-09T00:00:00+00:00")
    day = date(2026, 1, 8)
    earlier_report = row(day - timedelta(days=1))
    current_report = row(day)
    revised_report = row(day - timedelta(days=1), price=103)
    path, _ = build_snapshot([(past, [earlier_report]), (at_origin, [current_report]), (late, [earlier_report])],
                             tmp_path / "initial", built_at=STAMP)
    revised, _ = build_snapshot([(past, [earlier_report]), (at_origin, [current_report]), (late, [revised_report])],
                                tmp_path / "conflict", built_at=STAMP)
    with sqlite3.connect(path) as db:
        series_id = db.execute("SELECT lower(hex(id)) FROM series").fetchone()[0]
    origin = date(2026, 1, 9)
    initial, = assess_readiness(path, [series_id], origin)["readiness"]
    assert initial["availability"]["report_versions_seen_locally_before_origin"] == 1
    assert initial["availability"]["latest_locally_seen_observation_date"] == "2026-01-07"
    assert initial["availability"]["verified_first_publication"] is None
    assert initial["horizons"][0]["fresh_by_reporting_date"] is True
    assert initial["horizons"][0]["point_in_time_evaluation_eligible"] is False
    conflict, = assess_readiness(revised, [series_id], origin)["readiness"]
    assert conflict["availability"]["report_versions_seen_locally_before_origin"] == 0
    assert "unresolved_source_conflicts" in conflict["horizons"][0]["blockers"]


def test_lags_rolls_changes_and_arrivals_use_strictly_previous_days():
    days = pd.date_range("2026-01-01", periods=8)
    prices = [10., np.nan, 30., 40., np.nan, 60., 70., 80.]
    arrivals = [0., np.nan, 15., 20., np.nan, 30., 40., 50.]
    calendar = pd.DataFrame({"modal_price": prices, "arrival_quantity": arrivals}, index=days)
    options = FeatureConfig(calendar_lags=(1, 2), report_lags=(1, 2), rolling_windows=(3,), rolling_min_fraction=.5)
    features = build_features(calendar, options, compatible_arrival_unit="tonne")
    assert np.isnan(features.loc[days[0], "last_observed_price"])
    assert features.loc[days[1], "arrival_lag_1d"] == 0
    origin = features.loc[days[4]]
    assert origin["calendar_lag_1d"] == 40 and origin["calendar_lag_2d"] == 30
    assert origin["report_lag_1"] == 40 and origin["report_lag_2"] == 30
    assert origin["reported_count_3d"] == 2 and origin["rolling_mean_3d"] == 35
    assert origin["rolling_median_3d"] == 35 and origin["rolling_std_3d"] == 5
    assert origin["previous_report_change"] == 10 and origin["days_since_report"] == 1
    origin = features.loc[days[5]]
    assert np.isnan(origin["calendar_lag_1d"]) and origin["report_lag_1"] == 40
    assert origin["days_since_report"] == 2 and np.isnan(origin["arrival_lag_1d"])
    assert "arrival_lag_1d" not in build_features(calendar, options).columns
    with pytest.raises(DataError, match="one row per calendar"):
        build_features(calendar.drop(days[1]), options)


def test_mutating_origin_and_future_values_cannot_change_features_at_origin():
    days = pd.date_range("2026-01-01", periods=15)
    frame = pd.DataFrame({"modal_price": np.arange(15, dtype=float) + 10}, index=days)
    before = build_features(frame, FeatureConfig())
    frame.loc[days[7]:, "modal_price"] *= 10
    after = build_features(frame, FeatureConfig())
    pd.testing.assert_frame_equal(before.loc[:days[7]], after.loc[:days[7]])
    assert not before.loc[days[8]:].equals(after.loc[days[8]:])
    assert targets_for(frame, after, 3).loc[days[7], "target_date"] == days[10]
    assert targets_for(frame, after, 3).loc[days[7], "actual"] == frame.loc[days[10], "modal_price"]


def test_missing_date_drops_target_without_moving_the_horizon():
    days = pd.date_range("2026-01-01", periods=12)
    frame = pd.DataFrame({"modal_price": np.arange(12, dtype=float) + 10}, index=days)
    frame.loc[days[5], "modal_price"] = np.nan
    features = build_features(frame, FeatureConfig())
    targets = targets_for(frame, features, 3)
    assert days[2] not in targets.index
    assert targets.loc[days[3], "target_date"] == days[6]
    assert targets.loc[days[3], "actual"] == 16
    assert all(targets["target_date"] - targets.index == pd.Timedelta(days=3))


@pytest.mark.parametrize("horizon", [1, 3, 7])
def test_chronological_splits_nonoverlap_and_walk_forward_fitting_boundaries(dense, horizon):
    path, ids = dense
    data = load_dataset(path, ids[0][0])
    splits = data.splits[horizon]
    train, validation, test = (splits[name] for name in ("train", "validation", "test"))
    boundary = chronological_splits(targets_for(data.calendar, data.features, horizon), data.calendar.index)
    for name in splits:
        pd.testing.assert_frame_equal(splits[name], boundary[name])
    assert train["target_date"].max() < validation.index.min()
    assert validation["target_date"].max() < test.index.min()
    val_folds = list(walk_forward(splits, horizon, "validation"))
    test_folds = list(walk_forward(splits, horizon, "test"))
    assert val_folds and test_folds
    assert len(val_folds[-1].training_origins) > len(val_folds[0].training_origins)
    assert val_folds[0].training_origins.intersection(test.index).empty
    lookup = pd.concat((train, validation))
    for fold in (*val_folds, *test_folds):
        assert all(lookup.loc[fold.training_origins, "target_date"] < fold.origin)
        assert fold.target_date - fold.origin == pd.Timedelta(days=horizon)
    assert test_folds[0].training_origins.equals(test_folds[-1].training_origins)
    assert spaced_evaluation(test, horizon).index.to_series().diff().dropna().min() >= pd.Timedelta(days=horizon)


def test_baseline_metrics_and_interval_contracts():
    days = pd.date_range("2026-01-01", periods=3)
    actual = pd.Series([10., 20., 30.], index=days)
    estimate = pd.Series([8., 22., 35.], index=days)
    point = point_metrics(actual, estimate, train_scale=2)
    assert point.count == 3 and point.mae == 3 and point.mase == 1.5
    assert point.rmse == pytest.approx(np.sqrt(11))
    assert point.mape_percent == pytest.approx((.2 + .1 + 1 / 6) / 3 * 100)
    assert point_metrics(actual * 0, estimate, train_scale=0).mape_percent is None
    assert daily_naive_scale(pd.Series([1., 8., 10.], index=days[[0, 2, 2]]).iloc[:2]) is None
    assert daily_naive_scale(pd.Series([1., 3., 100.], index=days)) == 49.5
    interval = interval_metrics(actual, actual - 2, actual + 1)
    assert interval.empirical_coverage == 1 and interval.mean_width == 3
    with pytest.raises(DataError, match="identical ordered"):
        point_metrics(actual, estimate.iloc[1:])
    with pytest.raises(DataError, match="finite"):
        point_metrics(actual, estimate * np.nan)
    with pytest.raises(DataError, match="lower bounds"):
        interval_metrics(actual, actual + 1, actual - 1)


def test_seasonal_baseline_is_skipped_when_exact_prior_target_day_missing():
    days = pd.date_range("2023-01-01", "2024-03-01")
    calendar = pd.DataFrame({"modal_price": np.full(len(days), 100.)}, index=days)
    features = build_features(calendar, FeatureConfig())
    rows = pd.DataFrame({"target_date": [pd.Timestamp("2024-02-29")]}, index=pd.DatetimeIndex(["2024-02-28"]))
    expected = baseline_predictions(calendar["modal_price"], rows, features, seasonal=True)
    assert set(expected) == {"last_observed", "rolling_mean_7d"}


def test_snapshot_prep_reproducibility_and_separate_output_tables(dense, tmp_path):
    path, ids = dense
    before = hashlib.sha256(path.read_bytes()).hexdigest()
    first = load_dataset(path, ids[0][0])
    assert first.report["snapshot_sha256"] == before
    assert first.report["compatible_arrival_unit"] == "tonne"
    assert first.report["eligibility"]["seasonal_analysis"]
    assert all(h["forecasting_evaluation_eligible"] for h in first.report["horizons"])
    assert any(h["interval_estimation_eligible"] for h in first.report["horizons"])
    different = load_dataset(path, ids[0][0], FeatureConfig(include_arrivals=False))
    assert different.report["dataset_version"] != first.report["dataset_version"]
    assert different.report["compatible_arrival_unit"] is None
    out, reused = prepare(first, 1, tmp_path / "prepared")
    assert not reused
    second, reused = prepare(load_dataset(path, ids[0][0]), 1, tmp_path / "prepared")
    assert reused and second == out
    assert sorted(p.name for p in out.iterdir()) == ["features.csv", "manifest.json", "observations.csv", "targets.csv"]
    assert "modal_price" in pd.read_csv(out / "observations.csv").columns
    assert "target_date" not in pd.read_csv(out / "features.csv").columns
    assert set(pd.read_csv(out / "targets.csv")["split"]) == {"train", "validation", "test"}
    assert before == hashlib.sha256(path.read_bytes()).hexdigest()
    results = baseline(first, 1)
    assert results["partition"] == "validation"
    assert results["metrics"]["last_observed"]["count"] == first.report["horizons"][0]["nonoverlapping_validation_origins"]
    (out / "features.csv").write_text("tampered")
    with pytest.raises(DataError, match="checksum"):
        prepare(first, 1, tmp_path / "prepared")


def test_cli_assesses_an_ineligible_series_without_emitting_model_metrics(tmp_path, capsys, monkeypatch):
    path, ids = _snapshot(tmp_path, FIXTURE, [row(FIRST)])
    args = ["market_forecasting", "assess", "--snapshot", str(path), "--series-id", ids[0][0]]
    monkeypatch.setattr("sys.argv", args)
    assert main() == 0
    report = json.loads(capsys.readouterr().out)
    assert report["coverage"]["observations"] == 1
    assert all(not entry["forecasting_evaluation_eligible"] for entry in report["horizons"])
    assert "metrics" not in report


def test_short_daily_series_can_qualify_without_long_horizon_or_seasonal_claims(tmp_path):
    records = [row(FIRST + timedelta(days=i), i + 1, price=100 + i % 5) for i in range(300)]
    path, ids = _snapshot(tmp_path, FIXTURE, records)
    dataset = load_dataset(path, ids[0][0])
    assert [item["forecasting_evaluation_eligible"] for item in dataset.report["horizons"]] == [True, False, False]
    assert not dataset.report["eligibility"]["seasonal_analysis"]
    assert not dataset.report["eligibility"]["public_prediction"]
