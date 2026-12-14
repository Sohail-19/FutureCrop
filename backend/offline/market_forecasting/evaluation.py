"""Baseline and metric contracts for a fixed set of dated evaluation targets."""

from dataclasses import dataclass

import numpy as np
import pandas as pd

from app.modules.market.observations import DataError


@dataclass(frozen=True)
class PointMetrics:
    count: int
    mae: float
    rmse: float
    mase: float | None
    mape_percent: float | None


@dataclass(frozen=True)
class IntervalMetrics:
    count: int
    empirical_coverage: float
    mean_width: float


def daily_naive_scale(training_prices: pd.Series) -> float | None:
    """Scale only by adjacent observed days in the training partition."""
    series = training_prices.dropna()
    if not series.index.is_monotonic_increasing or series.index.has_duplicates:
        raise DataError("Training observations must be chronological and unique.")
    adjacent = series.index.to_series().diff().eq(pd.Timedelta(days=1))
    changes = series.diff().loc[adjacent].abs()
    scale = changes.mean()
    return float(scale) if np.isfinite(scale) and scale > 0 else None


def _aligned(actual: pd.Series, *estimates: pd.Series) -> tuple[np.ndarray, ...]:
    if (actual.empty or actual.index.has_duplicates or not actual.index.is_monotonic_increasing
            or any(not actual.index.equals(series.index) for series in estimates)):
        raise DataError("Evaluation requires identical ordered, unique target dates.")
    values = tuple(series.to_numpy(dtype=float) for series in (actual, *estimates))
    if not all(np.isfinite(array).all() for array in values):
        raise DataError("Evaluation values must be finite for every target date.")
    return values


def point_metrics(actual: pd.Series, estimate: pd.Series, *, train_scale: float | None = None) -> PointMetrics:
    observed, predicted = _aligned(actual, estimate)
    absolute = np.abs(observed - predicted)
    mae = float(absolute.mean())
    rmse = float(np.sqrt(np.square(absolute).mean()))
    mase = mae / train_scale if train_scale is not None and np.isfinite(train_scale) and train_scale > 0 else None
    mape = float(100 * (absolute / observed).mean()) if (observed > 0).all() else None
    return PointMetrics(len(observed), mae, rmse, mase, mape)


def interval_metrics(actual: pd.Series, lower: pd.Series, upper: pd.Series) -> IntervalMetrics:
    observed, left, right = _aligned(actual, lower, upper)
    if (left > right).any():
        raise DataError("Forecast interval lower bounds must not exceed upper bounds.")
    return IntervalMetrics(len(observed), float(((observed >= left) & (observed <= right)).mean()),
                           float((right - left).mean()))


def baseline_predictions(
    observed_calendar: pd.Series, origins: pd.DataFrame, features: pd.DataFrame, *, seasonal: bool = False,
) -> dict[str, pd.Series]:
    """Return fixed-cohort baselines when every requested target can be predicted."""
    target_dates = pd.DatetimeIndex(origins["target_date"], name="target_date")
    history = observed_calendar.shift(1)
    rolling = history.rolling(7, min_periods=4).mean()
    candidates = {
        "last_observed": features["last_observed_price"].reindex(origins.index).to_numpy(),
        "rolling_mean_7d": rolling.reindex(origins.index).to_numpy(),
    }
    if seasonal:
        prior_year = target_dates - pd.DateOffset(years=1)
        comparable = (prior_year.month == target_dates.month) & (prior_year.day == target_dates.day)
        observable = comparable & (prior_year < origins.index)
        candidates["seasonal_naive"] = np.where(observable, observed_calendar.reindex(prior_year).to_numpy(), np.nan)
    return {name: pd.Series(values, index=target_dates) for name, values in candidates.items()
            if len(values) and np.isfinite(values).all()}
