"""Causal features and calendar-aligned chronological evaluation."""

from dataclasses import dataclass
from math import ceil
from typing import Literal

import numpy as np
import pandas as pd

from app.modules.market.forecast_schemas import MAX_REPORT_AGE_DAYS, MIN_TEST_ORIGINS
from app.modules.market.observations import DataError

Split = Literal["train", "validation", "test"]
HORIZONS = tuple(MAX_REPORT_AGE_DAYS)


@dataclass(frozen=True)
class FeatureConfig:
    calendar_lags: tuple[int, ...] = (1, 3, 7, 14, 28)
    report_lags: tuple[int, ...] = (1, 2, 3)
    rolling_windows: tuple[int, ...] = (7, 14, 28)
    rolling_min_fraction: float = 0.5
    include_arrivals: bool = True

    def __post_init__(self):
        for options in (self.calendar_lags, self.report_lags, self.rolling_windows):
            if len(options) != len(set(options)) or any(type(n) is not int or not 1 <= n <= 366 for n in options):
                raise DataError("Feature windows must be distinct positive integers of at most 366 days or reports.")
        if not 0 < self.rolling_min_fraction <= 1:
            raise DataError("Rolling coverage must be between zero and one.")


@dataclass(frozen=True)
class HorizonPolicy:
    span_days: int
    reporting_fraction: float
    train_pairs: int
    validation_origins: int
    test_origins: int
    max_origin_price_age: int
    max_gap: int


POLICY = {
    1: HorizonPolicy(270, .55, 90, 20, MIN_TEST_ORIGINS[1], MAX_REPORT_AGE_DAYS[1], 30),
    3: HorizonPolicy(365, .60, 120, 15, MIN_TEST_ORIGINS[3], MAX_REPORT_AGE_DAYS[3], 30),
    7: HorizonPolicy(540, .65, 180, 12, MIN_TEST_ORIGINS[7], MAX_REPORT_AGE_DAYS[7], 45),
}


def build_features(
    calendar: pd.DataFrame, config: FeatureConfig, *, compatible_arrival_unit: str | None = None,
) -> pd.DataFrame:
    """At the start of local date t, use only reports dated strictly before t."""
    price = calendar["modal_price"]
    reported = price.dropna()
    days = calendar.index
    if (not isinstance(days, pd.DatetimeIndex) or days.empty or days.tz is not None
            or not days.equals(pd.date_range(days[0], periods=len(days)))):
        raise DataError("Features require one row per calendar date in chronological order.")
    # Search for the last report strictly before the origin, including on non-reporting days.
    report_positions = reported.index.searchsorted(days, side="left")
    previous = report_positions - 1
    age = np.full(len(days), np.nan)
    available = previous >= 0
    age[available] = (days[available] - reported.index[previous[available]]).days
    features = {
        "weekday": days.dayofweek,
        "month": days.month,
        "calendar_quarter": days.quarter,
        "days_since_report": age,
    }

    def previous_price(lag: int) -> np.ndarray:
        indices = report_positions - lag
        result = np.full(len(days), np.nan)
        known = indices >= 0
        result[known] = reported.to_numpy()[indices[known]]
        return result

    features["last_observed_price"] = previous_price(1)
    features["previous_report_change"] = features["last_observed_price"] - previous_price(2)
    for lag in config.report_lags:
        features[f"report_lag_{lag}"] = previous_price(lag)
    for lag in config.calendar_lags:
        features[f"calendar_lag_{lag}d"] = price.shift(lag)
    past = price.shift(1)
    for window in config.rolling_windows:
        minimum = ceil(window * config.rolling_min_fraction)
        rolling = past.rolling(window, min_periods=minimum)
        features[f"reported_count_{window}d"] = past.rolling(window, min_periods=0).count()
        features[f"rolling_mean_{window}d"] = rolling.mean()
        features[f"rolling_median_{window}d"] = rolling.median()
        features[f"rolling_std_{window}d"] = past.rolling(window, min_periods=max(2, minimum)).std(ddof=0) if window > 1 else np.nan
    if config.include_arrivals and compatible_arrival_unit is not None:
        arrivals = calendar["arrival_quantity"]
        features["arrival_lag_1d"] = arrivals.shift(1)
        features["arrival_lag_7d"] = arrivals.shift(7)
    return pd.DataFrame(features, index=days.rename("origin_date"))


def targets_for(calendar: pd.DataFrame, features: pd.DataFrame, horizon: int) -> pd.DataFrame:
    """Label only origins with a known past price and a report on the exact target date."""
    if horizon not in POLICY:
        raise DataError("Select a one-, three- or seven-calendar-day horizon.")
    if not calendar.index.equals(features.index):
        raise DataError("Target and feature calendars must agree.")
    days = features.index
    targets = pd.DataFrame({
        "target_date": days + pd.Timedelta(days=horizon),
        "actual": calendar["modal_price"].shift(-horizon).to_numpy(),
    }, index=days)
    eligible = features["days_since_report"].between(1, POLICY[horizon].max_origin_price_age)
    return targets.loc[eligible & targets["actual"].notna()].rename_axis("origin_date")


def chronological_splits(targets: pd.DataFrame, days: pd.DatetimeIndex) -> dict[Split, pd.DataFrame]:
    """Reserve 60% / 20% / 20% of calendar time and discard boundary-crossing pairs."""
    train_end = days[min(len(days) - 1, int(len(days) * .6))]
    validation_end = days[min(len(days) - 1, int(len(days) * .8))]
    return {
        "train": targets.loc[(targets.index < train_end) & (targets["target_date"] < train_end)],
        "validation": targets.loc[(targets.index >= train_end) & (targets.index < validation_end)
                                  & (targets["target_date"] < validation_end)],
        "test": targets.loc[targets.index >= validation_end],
    }


def spaced_evaluation(frame: pd.DataFrame, horizon: int) -> pd.DataFrame:
    """Use the same deterministic origins for all models, with disjoint horizon windows."""
    selected = []
    next_origin = None
    for origin in frame.index:
        if next_origin is None or origin >= next_origin:
            selected.append(origin)
            next_origin = origin + pd.Timedelta(days=horizon)
    return frame.loc[selected]


@dataclass(frozen=True)
class WalkForwardFold:
    origin: pd.Timestamp
    target_date: pd.Timestamp
    training_origins: pd.DatetimeIndex


def walk_forward(
    splits: dict[Split, pd.DataFrame], horizon: int, stage: Literal["validation", "test"], *,
    min_training_pairs: int | None = None,
):
    """Expand through matured validation targets. Keep test labels out of fitted steps."""
    if stage not in ("validation", "test") or horizon not in POLICY:
        raise DataError("Select a supported horizon and evaluation stage.")
    minimum = POLICY[horizon].train_pairs if min_training_pairs is None else min_training_pairs
    if minimum < 1:
        raise DataError("Walk-forward evaluation needs at least one training pair.")
    candidate_train = pd.concat((splits["train"], splits["validation"])).sort_index()
    for origin, item in spaced_evaluation(splits[stage], horizon).iterrows():
        training = candidate_train.loc[candidate_train["target_date"] < origin]
        if len(training) >= minimum:
            yield WalkForwardFold(origin, item["target_date"], training.index)
