"""Chronological selection, frozen holdout scoring and descriptive diagnostics."""

from dataclasses import asdict, dataclass
from datetime import date
from math import ceil
from time import perf_counter

import numpy as np
import pandas as pd

from app.modules.market.observations import DataError

from .chronology import POLICY, spaced_evaluation
from .dataset import HistoricalDataset
from .evaluation import daily_naive_scale, interval_metrics, point_metrics
from .models import COMPLEXITY, Candidate, FittedForecaster, Predictions, available_candidates, fit_forecaster, predict

REFIT_EVERY = 5
SIMPLICITY_MARGIN = .02
INTERVAL_LEVEL = .80


@dataclass(frozen=True)
class FrozenHorizon:
    horizon: int
    cohort: dict
    selection: dict
    model: FittedForecaster
    baselines: tuple[FittedForecaster, ...]


def evaluation_cohorts(dataset: HistoricalDataset, horizon: int) -> tuple[dict[str, pd.DataFrame], pd.Timestamp]:
    if horizon not in POLICY:
        raise DataError("Unsupported forecasting horizon.")
    eligibility = next(item for item in dataset.report["horizons"] if item["calendar_days_ahead"] == horizon)
    if not eligibility["forecasting_evaluation_eligible"]:
        raise DataError("Series and horizon lack approved retrospective training coverage.")
    splits = dataset.splits[horizon]
    validation = spaced_evaluation(splits["validation"], horizon)
    half = len(validation) // 2
    if not half:
        raise DataError("Forecasting needs separate tuning and calibration origins.")
    tuning = validation.iloc[:half]
    reserved = validation.iloc[half:]
    fit_cutoff = reserved.index[0]
    # A tuning label dated on a calibration origin is unavailable at that day's start.
    calibration = reserved.loc[reserved.index > tuning["target_date"].iloc[-1]]
    cohorts = {
        "train": splits["train"], "tuning": tuning, "calibration": calibration,
        "test": spaced_evaluation(splits["test"], horizon),
    }
    previous_target = None
    for rows in cohorts.values():
        if (rows.empty or not rows.index.is_monotonic_increasing or rows.index.has_duplicates
                or not (rows["target_date"] - rows.index == pd.Timedelta(days=horizon)).all()
                or (previous_target is not None and previous_target >= rows.index[0])):
            raise DataError("Forecasting split boundaries overlap or targets do not match the horizon.")
        previous_target = rows["target_date"].iloc[-1]
    return cohorts, fit_cutoff


def _observed(origins: pd.DataFrame) -> pd.Series:
    return origins.set_index("target_date")["actual"]


def evaluation_metrics(
    data: HistoricalDataset, origins: pd.DataFrame, estimates: Predictions, train_scale: float | None,
) -> dict:
    actual = _observed(origins)
    metrics = asdict(point_metrics(actual, estimates.prices, train_scale=train_scale))
    reference = data.features.loc[origins.index, "last_observed_price"].to_numpy(dtype=float)
    actual_change = np.sign(actual.to_numpy() - reference)
    forecast_change = np.sign(estimates.prices.to_numpy() - reference)
    moving = actual_change != 0
    metrics.update(
        bias=float((estimates.prices - actual).mean()),
        directional_count=int(moving.sum()),
        directional_accuracy=float((actual_change[moving] == forecast_change[moving]).mean()) if moving.any() else None,
        fallback_count=estimates.fallback_count,
        median_inference_ms=estimates.median_inference_ms,
    )
    return metrics


def _tune_model(
    candidate: Candidate, data: HistoricalDataset, tuning: pd.DataFrame, pool: pd.DataFrame, horizon: int,
) -> tuple[Predictions, float]:
    parts, training_seconds = [], 0.0
    for begin in range(0, len(tuning), REFIT_EVERY):
        block = tuning.iloc[begin:begin + REFIT_EVERY]
        start = perf_counter()
        trained = fit_forecaster(candidate, data, pool, block.index[0], horizon)
        training_seconds += perf_counter() - start
        parts.append(predict(trained, data, block))
    return Predictions(
        pd.concat([part.prices for part in parts]), sum(part.fallback_count for part in parts),
        float(np.median([part.median_inference_ms for part in parts])),
    ), training_seconds


def select_candidate(candidates: list[dict]) -> dict:
    lowest = min(item["metrics"]["mae"] for item in candidates)
    competitive = (item for item in candidates if item["metrics"]["mae"] <= lowest * (1 + SIMPLICITY_MARGIN))
    return min(competitive, key=lambda item: (COMPLEXITY.index(item["family"]), item["metrics"]["mae"], item["name"]))


def residual_radius(actual: pd.Series, forecast: pd.Series, *, level: float = INTERVAL_LEVEL) -> float:
    # Reuse the alignment and finiteness checks from the point scoring contract.
    point_metrics(actual, forecast)
    if not 0 < level < 1 or len(actual) < 30:
        raise DataError("Interval calibration requires at least 30 aligned residuals and a valid level.")
    rank = ceil((len(actual) + 1) * level)
    if rank > len(actual):
        raise DataError("Requested interval level exceeds the available calibration ranks.")
    return float(np.partition(np.abs(actual.to_numpy() - forecast.to_numpy()), rank - 1)[rank - 1])


def freeze_horizon(data: HistoricalDataset, horizon: int) -> FrozenHorizon:
    cohort, cutoff = evaluation_cohorts(data, horizon)
    tuning, calibration, test = (cohort[name] for name in ("tuning", "calibration", "test"))
    training_rows = pd.concat((cohort["train"], data.splits[horizon]["validation"])).sort_index()
    pool = training_rows.loc[training_rows["target_date"] < cutoff]
    history = data.calendar["modal_price"]
    train_scale = daily_naive_scale(history.loc[:cohort["train"]["target_date"].iloc[-1]])
    candidates = available_candidates(data, tuning, tuning.index[0])
    if not candidates[0].baseline:
        raise DataError("Evaluation requires a frozen reference baseline.")
    results = []
    lookup = {candidate.name: candidate for candidate in candidates}
    for candidate in candidates:
        estimates, training_seconds = _tune_model(candidate, data, tuning, pool, horizon)
        results.append({**asdict(candidate), "baseline": candidate.baseline, "tuning_fit_seconds": training_seconds,
                        "metrics": evaluation_metrics(data, tuning, estimates, train_scale)})
    selected = select_candidate(results)
    reference = min((item for item in results if item["baseline"]), key=lambda item: (item["metrics"]["mae"],
                    COMPLEXITY.index(item["family"])))
    start = perf_counter()
    model = fit_forecaster(lookup[selected["name"]], data, pool, cutoff, horizon)
    elapsed = perf_counter() - start
    baselines = tuple(model if candidate.name == selected["name"] else fit_forecaster(candidate, data, pool, cutoff, horizon)
                      for candidate in candidates if candidate.baseline)

    interval = {"status": "insufficient_calibration_or_test_origins", "nominal_level": INTERVAL_LEVEL,
                "calibration_count": len(calibration), "radius": None}
    if len(tuning) >= 20 and len(calibration) >= 30 and len(test) >= 30:
        estimates = predict(model, data, calibration)
        radius = residual_radius(_observed(calibration), estimates.prices)
        interval.update(status="calibrated_on_validation", radius=radius)
    fit_dates = history.loc[history.index < cutoff].dropna().index
    selection = {
        "horizon_days": horizon, "selected": selected["name"], "selected_family": selected["family"],
        "selected_parameters": selected["parameters"], "fitted_statistical_parameters": model.parameters,
        "reference_baseline": reference["name"], "feature_order": model.feature_order,
        "candidate_results": results,
        "unavailable_families": [family for family in ("seasonal_naive", "arima")
                                 if all(item.family != family for item in candidates)],
        "frozen_fit_seconds": elapsed,
        "training": {"first_origin": pool.index[0].date(), "last_target": pool["target_date"].iloc[-1].date(),
                     "calendar_cutoff_exclusive": cutoff.date(), "supervised_pairs": len(pool),
                     "first_observation": fit_dates[0].date(), "last_observation": fit_dates[-1].date(),
                     "mase_scale_train_only": train_scale},
        "cohorts": {name: {"count": len(rows), "first_origin": rows.index[0].date(),
                           "first_target": rows["target_date"].iloc[0].date(),
                           "last_target": rows["target_date"].iloc[-1].date()} for name, rows in cohort.items()},
        "preliminary_interval": interval,
    }
    return FrozenHorizon(horizon, cohort, selection, model, baselines)


def release_eligibility(data: HistoricalDataset, horizon: int, as_of: date) -> dict:
    last = date.fromisoformat(data.report["coverage"]["last_date"])
    age = (as_of - last).days
    blockers = ["retrospective_reporting_dates_without_publication_or_revision_timestamps",
                "public_source_and_artifact_release_pending", "production_validation_pending"]
    if age > POLICY[horizon].max_origin_price_age or age < 0:
        blockers.insert(0, "stale_or_invalid_observation_date")
    return {"offline_research": True, "retrospective_only": True, "public_forecast": False,
            "as_of": as_of, "last_observation": last, "age_days": age, "blockers": blockers}


def score_holdout(data: HistoricalDataset, frozen: FrozenHorizon, as_of: date) -> tuple[dict, pd.DataFrame]:
    """Use the already frozen model and calibration. Test labels are never passed to a fitter."""
    plan = frozen.selection
    test = frozen.cohort["test"]
    actual = _observed(test)
    scale = plan["training"]["mase_scale_train_only"]
    estimate = predict(frozen.model, data, test)
    selected = evaluation_metrics(data, test, estimate, scale)
    baseline_metrics, baseline_prices = {}, {}
    for baseline in frozen.baselines:
        name = baseline.candidate.name
        predicted = estimate if name == plan["selected"] else predict(baseline, data, test)
        baseline_metrics[name] = evaluation_metrics(data, test, predicted, scale)
        baseline_prices[name] = predicted.prices
    reference_name = plan["reference_baseline"]
    reference_mae = baseline_metrics[reference_name]["mae"]
    strongest_actual_baseline = min(baseline_metrics, key=lambda name: baseline_metrics[name]["mae"])
    improvement = 100 * (reference_mae - selected["mae"]) / reference_mae if reference_mae > 0 else None

    point_rows = pd.DataFrame({
        "origin_date": test.index, "actual": actual.to_numpy(), "selected": estimate.prices.to_numpy(),
        "reference_baseline": baseline_prices[reference_name].to_numpy(),
    }, index=actual.index)
    interval = dict(plan["preliminary_interval"])
    if (radius := interval["radius"]) is not None:
        lower, upper = (estimate.prices - radius).clip(lower=0), estimate.prices + radius
        interval["holdout"] = asdict(interval_metrics(actual, lower, upper))
        point_rows["lower"], point_rows["upper"] = lower, upper

    history = data.calendar["modal_price"]
    cutoff = pd.Timestamp(plan["training"]["calendar_cutoff_exclusive"])
    fit_median = float(history.loc[history.index < cutoff].median())
    test_median = float(actual.median())
    shift = (test_median / fit_median - 1) * 100
    return {
        "metrics": selected, "baselines": baseline_metrics, "reference_baseline": reference_name,
        "best_realized_baseline": strongest_actual_baseline, "mae_gain_percent_vs_reference": improvement,
        "beats_best_realized_baseline": selected["mae"] < baseline_metrics[strongest_actual_baseline]["mae"],
        "preliminary_interval": interval,
        "diagnostics": {
            "fit_observed_median": fit_median, "holdout_observed_median": test_median, "median_shift_percent": shift,
            "absolute_median_shift_over_20_percent": abs(shift) > 20,
            "absolute_bias_over_5_percent_of_fit_median": abs(selected["bias"]) > .05 * fit_median,
        },
        "release": release_eligibility(data, frozen.horizon, as_of),
    }, point_rows


def _seasonal_table(history: pd.Series, frequency: str) -> list[dict]:
    # Expand the reporting calendar to the first and last period boundaries for honest denominators.
    periods = pd.period_range(history.index[0], history.index[-1], freq=frequency)
    table = []
    for period in periods:
        observations = history.loc[period.start_time:period.end_time].dropna()
        calendar_days = (period.end_time.date() - period.start_time.date()).days + 1
        if observations.empty:
            continue
        table.append({
            "period": str(period), "year": period.year, "month": period.month,
            "count": len(observations), "calendar_days": calendar_days, "reporting_fraction": len(observations) / calendar_days,
            "median": float(observations.median()), "q25": float(observations.quantile(.25)),
            "q75": float(observations.quantile(.75)), "minimum": float(observations.min()), "maximum": float(observations.max()),
        })
    return table


def describe_seasonality(data: HistoricalDataset) -> dict:
    if not data.report["eligibility"]["seasonal_analysis"]:
        return {"descriptive_eligibility": False}
    history = data.calendar["modal_price"]
    monthly = _seasonal_table(history, "M")
    by_year = {}
    for month in monthly:
        if month["count"] >= 3 and month["reporting_fraction"] >= .50:
            by_year.setdefault(month["year"], {})[month["month"]] = month["median"]
    comparable = {year: rows for year, rows in by_year.items() if len(rows) == 12}
    references = {year: float(np.median(list(rows.values()))) for year, rows in comparable.items()}
    monthly_differences = {
        month: {year: float(rows[month] - references[year]) for year, rows in comparable.items()} for month in range(1, 13)
    }
    return {
        "descriptive_eligibility": True, "complete_comparable_years": sorted(comparable),
        "meanings": "Calendar months and quarters. Matched monthly deviations use each year's median of monthly medians.",
        "monthly": monthly, "calendar_quarter": _seasonal_table(history, "Q-DEC"), "yearly": _seasonal_table(history, "Y-DEC"),
        "recurring_above_year_reference": [month for month, values in monthly_differences.items()
                                           if len(values) >= 2 and all(value > 0 for value in values.values())],
        "recurring_below_year_reference": [month for month, values in monthly_differences.items()
                                           if len(values) >= 2 and all(value < 0 for value in values.values())],
        "matched_monthly_deviations": monthly_differences,
        "statistically_established": False,
    }
