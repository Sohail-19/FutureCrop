"""Synthetic infrastructure fixtures only. No fixture scores represent real markets."""

from dataclasses import replace
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from threadpoolctl import threadpool_limits

from app.modules.market.observations import DataError, stable_json
from offline.market_forecasting import study
from offline.market_forecasting.chronology import (
    FeatureConfig, build_features, chronological_splits, spaced_evaluation, targets_for,
)
from offline.market_forecasting.dataset import HistoricalDataset
from offline.market_forecasting.models import Candidate, FittedForecaster, fit_forecaster, predict
from offline.market_forecasting.study import (
    describe_seasonality, evaluation_cohorts, freeze_horizon, release_eligibility, residual_radius, score_holdout,
    select_candidate,
)
from offline.market_forecasting.train import digest, verify_run


@pytest.fixture(scope="module")
def dataset():
    calendar_days = pd.date_range("2022-01-01", periods=1100)
    x = np.arange(len(calendar_days), dtype=float)
    levels = 1000 + np.sin(x / 7) * 130 + np.sin(x / 58) * 240 + x * .15
    levels[::13] = np.nan
    calendar = pd.DataFrame({"modal_price": levels}, index=calendar_days)
    features = build_features(calendar, FeatureConfig())
    splits = {h: chronological_splits(targets_for(calendar, features, h), calendar_days) for h in (1, 3, 7)}
    return HistoricalDataset({
        "horizons": [{"calendar_days_ahead": h, "forecasting_evaluation_eligible": True} for h in (1, 3, 7)],
        "eligibility": {"seasonal_analysis": True}, "coverage": {"last_date": calendar_days[-1].date().isoformat()},
    }, calendar.dropna(), calendar, features, splits)


def test_seeded_training_and_preprocessing_ignore_labels_unavailable_at_origin(dataset):
    horizon = 3
    split, _ = evaluation_cohorts(dataset, horizon)
    candidate = Candidate("test_random_forest", "random_forest", {
        "n_estimators": 6, "max_depth": 3, "min_samples_leaf": 3, "random_state": 9, "n_jobs": 1,
    })
    cutoff = split["tuning"].index[0]
    pool = pd.concat([split["train"], split["tuning"].iloc[:4]])
    contaminated = pool.copy()
    contaminated.loc[contaminated["target_date"] >= cutoff, "actual"] = -999999
    with threadpool_limits(1):
        clean = fit_forecaster(candidate, dataset, pool, cutoff, horizon)
        altered = fit_forecaster(candidate, dataset, contaminated, cutoff, horizon)
        target = split["tuning"].iloc[:4]
        assert "report_lag_1" not in clean.feature_order
        pd.testing.assert_series_equal(predict(clean, dataset, target).prices, predict(altered, dataset, target).prices)


def test_calendar_horizon_and_recursion_do_not_read_future_intermediate_prices(dataset):
    horizon = 3
    origin = pd.Timestamp("2022-01-10")
    target = origin + pd.Timedelta(days=horizon)
    history = pd.DataFrame({"modal_price": [10., 12., 100., 200., 300., 400.]},
                           index=pd.date_range(origin - pd.Timedelta(days=2), periods=6))
    local = replace(dataset, calendar=history, features=build_features(history, FeatureConfig()))
    dates = pd.DataFrame({"target_date": [target]}, index=pd.DatetimeIndex([origin]))
    model = FittedForecaster(Candidate("arima", "arima", {}), horizon, (), parameters=(1., .5))
    # Four recursive days begin at the last report on origin - 1. Each predicted difference is two.
    assert predict(model, local, dates).prices.iloc[0] == 20
    future = history.copy()
    future.loc[origin:] *= -999
    altered = replace(local, calendar=future, features=build_features(future, FeatureConfig()))
    assert predict(model, altered, dates).prices.iloc[0] == 20
    with pytest.raises(DataError, match="exact calendar horizons"):
        predict(model, local, dates.assign(target_date=target + pd.Timedelta(days=1)))


def test_baseline_fallback_keeps_the_full_pinned_cohort(dataset):
    origin = pd.Timestamp("2022-01-06")
    dates = pd.DataFrame({"target_date": [origin + pd.Timedelta(days=1)]}, index=pd.DatetimeIndex([origin]))
    calendar = dataset.calendar.copy()
    calendar.loc[:origin, "modal_price"] = np.nan
    calendar.loc[origin - pd.Timedelta(days=1), "modal_price"] = 800
    local = replace(dataset, calendar=calendar, features=build_features(calendar, FeatureConfig()))
    model = FittedForecaster(Candidate("test_average", "moving_average", {"window_days": 7, "min_reports": 4}), 1, ())
    estimates = predict(model, local, dates)
    assert list(estimates.prices) == [800] and estimates.fallback_count == 1


def test_selection_uses_a_predeclared_simplicity_margin():
    def item(family, mae):
        return {"name": family, "family": family, "metrics": {"mae": mae}}
    assert select_candidate([item("random_forest", 100), item("last_observed", 101)])["name"] == "last_observed"
    assert select_candidate([item("last_observed", 110), item("random_forest", 100)])["name"] == "random_forest"


def test_holdout_outcomes_cannot_affect_selection_or_calibration(dataset, monkeypatch):
    candidates = [Candidate("last", "last_observed", {}), Candidate("smooth", "exponential_smoothing", {"alpha": .35})]
    monkeypatch.setattr(study, "available_candidates", lambda *_: candidates)
    before = freeze_horizon(dataset, 3)
    cut = before.cohort["test"].index[0]
    changed_calendar = dataset.calendar.copy()
    changed_calendar.loc[cut:, "modal_price"] += 30_000
    split = dataset.splits[3].copy()
    split["test"] = split["test"].assign(actual=split["test"]["actual"] + 30_000)
    changed = replace(dataset, calendar=changed_calendar, features=build_features(changed_calendar, FeatureConfig()),
                      splits={**dataset.splits, 3: split})
    after = freeze_horizon(changed, 3)
    assert before.selection["selected"] == after.selection["selected"]
    assert before.selection["reference_baseline"] == after.selection["reference_baseline"]
    assert before.selection["preliminary_interval"] == after.selection["preliminary_interval"]
    assert [c["metrics"]["mae"] for c in before.selection["candidate_results"]] == [
        c["metrics"]["mae"] for c in after.selection["candidate_results"]
    ]
    holdout, points = score_holdout(dataset, before, date(2026, 12, 14))
    assert holdout["metrics"]["count"] == len(points) == len(before.cohort["test"])
    assert np.isclose(holdout["metrics"]["bias"], (points["selected"] - points["actual"]).mean())
    assert holdout["release"]["public_forecast"] is False
    assert all(before.cohort["tuning"]["target_date"] < before.cohort["calibration"].index[0])
    assert before.selection["training"]["last_target"] < before.selection["training"]["calendar_cutoff_exclusive"]


def test_calibration_never_uses_the_origin_touched_by_the_last_tuning_target(dataset):
    for horizon in (1, 3, 7):
        cohort, cutoff = evaluation_cohorts(dataset, horizon)
        validation = spaced_evaluation(dataset.splits[horizon]["validation"], horizon)
        reserved = validation.iloc[len(validation) // 2:]
        last_tuning_target = cohort["tuning"]["target_date"].iloc[-1]
        assert cutoff == reserved.index[0]
        pd.testing.assert_frame_equal(cohort["calibration"], reserved.loc[reserved.index > last_tuning_target])
        assert cohort["calibration"].index[0] > last_tuning_target


def test_interval_radius_correct_finite_rank_and_small_sample_withholding():
    dates = pd.date_range("2024-01-01", periods=30)
    observed = pd.Series(np.arange(1, 31, dtype=float), index=dates)
    point = pd.Series(np.zeros(30), index=dates)
    assert residual_radius(observed, point) == 25
    with pytest.raises(DataError, match="at least 30"):
        residual_radius(observed.iloc[:-1], point.iloc[:-1])
    with pytest.raises(DataError, match="calibration ranks"):
        residual_radius(observed, point, level=.99)


def test_insufficient_history_and_stale_release_are_separate_checks(dataset):
    report = {**dataset.report, "horizons": [{"calendar_days_ahead": 1, "forecasting_evaluation_eligible": False}]}
    with pytest.raises(DataError, match="lack approved retrospective"):
        evaluation_cohorts(replace(dataset, report=report), 1)
    stale = release_eligibility(dataset, 7, date(2026, 12, 14))
    assert "stale_or_invalid_observation_date" in stale["blockers"] and stale["retrospective_only"]
    fresh = release_eligibility(dataset, 1, date.fromisoformat(dataset.report["coverage"]["last_date"]))
    assert "stale_or_invalid_observation_date" not in fresh["blockers"]
    assert not fresh["public_forecast"]


def test_seasonality_uses_observed_months_and_complete_comparable_years(dataset):
    history = dataset.calendar.copy()
    history.loc["2023-04", "modal_price"] = np.nan
    result = describe_seasonality(replace(dataset, calendar=history))
    assert "2023-04" not in {row["period"] for row in result["monthly"]}
    assert 2023 not in result["complete_comparable_years"]
    assert not result["statistically_established"]
    assert sum(row["count"] for row in result["yearly"]) == history["modal_price"].count()


def test_run_integrity_verification_rejects_changed_artifacts_and_path_traversal(tmp_path: Path):
    names = ("selection.json", "report.json", "holdout_predictions.csv", "seasonality.json", "models/self-generated.json")
    (tmp_path / "models").mkdir()
    for name in names:
        (tmp_path / name).write_text('{"fixture": true}\n')
    files = {name: {"sha256": digest(tmp_path / name), "bytes": (tmp_path / name).stat().st_size} for name in names}
    manifest = tmp_path / "manifest.json"
    manifest.write_bytes(stable_json({"run_id": "fixture", "files": files}))
    assert verify_run(tmp_path, "fixture")["files"] == files
    (tmp_path / names[-1]).write_text("changed")
    with pytest.raises(DataError, match="integrity"):
        verify_run(tmp_path)
    manifest.write_bytes(stable_json({"run_id": "fixture", "files": {**files, "../elsewhere": files[names[-1]]}}))
    with pytest.raises(DataError, match="integrity"):
        verify_run(tmp_path)
