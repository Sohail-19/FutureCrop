"""Offline point forecasters for one series and one calendar-day horizon."""

from dataclasses import dataclass
from time import perf_counter

import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor, HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.pipeline import make_pipeline

from app.modules.market.observations import DataError

from .chronology import HORIZONS
from .dataset import HistoricalDataset

SEED = 917
BASELINES = ("last_observed", "moving_average", "seasonal_naive")
COMPLEXITY = (*BASELINES, "exponential_smoothing", "arima", "random_forest", "gradient_boosting", "hist_gradient_boosting")


@dataclass(frozen=True)
class Candidate:
    name: str
    family: str
    parameters: dict

    @property
    def baseline(self) -> bool:
        return self.family in BASELINES


@dataclass(frozen=True)
class FittedForecaster:
    candidate: Candidate
    horizon: int
    feature_order: tuple[str, ...]
    estimator: object | None = None
    parameters: tuple[float, ...] = ()


def _seasonal_prior(target: pd.Timestamp) -> pd.Timestamp | None:
    prior = target - pd.DateOffset(years=1)
    return prior if (prior.month, prior.day) == (target.month, target.day) else None


def _has_prior(hist: pd.Series, origin: pd.Timestamp, target: pd.Timestamp) -> bool:
    prior = _seasonal_prior(target)
    return prior is not None and prior < origin and np.isfinite(hist.get(prior, np.nan))


def _arima_training(history: pd.Series) -> pd.DataFrame:
    change = history.diff()
    return pd.DataFrame({"lag": change.shift(1), "change": change}).dropna()


def available_candidates(data: HistoricalDataset, tune: pd.DataFrame, train_end: pd.Timestamp) -> list[Candidate]:
    """Apply availability screens using training and tuning dates only."""
    history = data.calendar["modal_price"]
    training = history.loc[history.index < train_end]
    choices = [
        Candidate("last_observed", "last_observed", {}),
        Candidate("trailing_mean_7", "moving_average", {"window_days": 7, "min_reports": 4}),
    ]
    seasonal_reports = sum(_has_prior(history, origin, target) for origin, target in tune["target_date"].items())
    if data.report["eligibility"]["seasonal_analysis"] and seasonal_reports * 2 >= len(tune):
        choices.append(Candidate("same_date_previous_year", "seasonal_naive", {"years": 1}))
    choices.extend(Candidate(f"ses_{alpha}", "exponential_smoothing", {"alpha": alpha}) for alpha in (.25, .65))
    if training.count() >= 260 and training.notna().mean() >= .85 and len(_arima_training(training)) >= 60:
        choices.append(Candidate("arima_110", "arima", {"order": [1, 1, 0], "max_abs_phi": .98}))
    choices.extend(
        Candidate(f"rf_depth_{depth}", "random_forest", {
            "n_estimators": 36, "max_depth": depth, "min_samples_leaf": 5, "random_state": SEED, "n_jobs": 1,
        })
        for depth in (4, 8)
    )
    choices.extend(
        Candidate(f"gb_depth_{depth}", "gradient_boosting", {
            "n_estimators": 45, "max_depth": depth, "min_samples_leaf": 6, "learning_rate": .07, "random_state": SEED,
        })
        for depth in (2, 3)
    )
    choices.append(Candidate("hist_gb_leaf_15", "hist_gradient_boosting", {
        "max_iter": 60, "max_leaf_nodes": 15, "min_samples_leaf": 12, "learning_rate": .07,
        "early_stopping": False, "random_state": SEED,
    }))
    return choices


def fit_forecaster(
    candidate: Candidate, data: HistoricalDataset, pool: pd.DataFrame, cutoff: pd.Timestamp, horizon: int,
) -> FittedForecaster:
    """Fit horizon-specific parameters only from labels dated before the cutoff."""
    if horizon not in HORIZONS or candidate.family not in COMPLEXITY:
        raise DataError("Select a supported model family and calendar horizon.")
    order = tuple(name for name in data.features.columns if name != "report_lag_1")
    family = candidate.family
    if candidate.baseline or family == "exponential_smoothing":
        return FittedForecaster(candidate, horizon, order)
    if family == "arima":
        training = _arima_training(data.calendar.loc[data.calendar.index < cutoff, "modal_price"])
        if len(training) < 60:
            raise DataError("ARIMA needs enough consecutive training changes.")
        lag = training["lag"].to_numpy(dtype=float)
        target = training["change"].to_numpy(dtype=float)
        centered = lag - lag.mean()
        denominator = np.dot(centered, centered)
        phi = np.dot(centered, target - target.mean()) / denominator if denominator > 0 else 0.0
        bound = candidate.parameters["max_abs_phi"]
        phi = float(np.clip(phi, -bound, bound))
        return FittedForecaster(candidate, horizon, order, parameters=(float(target.mean() - phi * lag.mean()), phi))

    observed = pool.loc[pool["target_date"] < cutoff]
    if observed.empty or not ((observed["target_date"] - observed.index) == pd.Timedelta(days=horizon)).all():
        raise DataError("Training labels must precede the cutoff and match the selected horizon.")
    features = data.features.loc[observed.index, list(order)].to_numpy(dtype=float)
    target = observed["actual"].to_numpy(dtype=float)
    if family == "hist_gradient_boosting":
        estimator = HistGradientBoostingRegressor(**candidate.parameters)
    else:
        factory = RandomForestRegressor if family == "random_forest" else GradientBoostingRegressor
        estimator = make_pipeline(SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True),
                                  factory(**candidate.parameters))
    estimator.fit(features, target)
    return FittedForecaster(candidate, horizon, order, estimator=estimator)


def _level(history: pd.Series, alpha: float) -> float:
    dates = history.index.to_numpy(dtype="datetime64[D]").astype("int64")
    amounts = history.to_numpy(dtype=float)
    level = amounts[0]
    for gap, value in zip(np.diff(dates), amounts[1:], strict=True):
        weight = 1 - (1 - alpha) ** int(gap)
        level += weight * (value - level)
    return float(level)


def _predict_one(
    trained: FittedForecaster, history: pd.Series, origin: pd.Timestamp, target: pd.Timestamp,
) -> tuple[float, bool]:
    past = history.iloc[:history.index.searchsorted(origin)].dropna()
    if past.empty:
        raise DataError("Forecast origin has no prior observed price.")
    latest = float(past.iloc[-1])
    family = trained.candidate.family
    if family == "last_observed":
        return latest, False
    if family == "moving_average":
        recent = past.loc[past.index >= origin - pd.Timedelta(days=trained.candidate.parameters["window_days"])]
        enough = len(recent) >= trained.candidate.parameters["min_reports"]
        return (float(recent.mean()), False) if enough else (latest, True)
    if family == "seasonal_naive":
        return (float(past.loc[_seasonal_prior(target)]), False) if _has_prior(past, origin, target) else (latest, True)
    if family == "exponential_smoothing":
        return _level(past, trained.candidate.parameters["alpha"]), False
    if family != "arima":
        raise DataError("Forecaster is missing its fitted model.")
    intercept, phi = trained.parameters
    last_date = past.index[-1]
    previous = past.get(last_date - pd.Timedelta(days=1))
    change = latest - float(previous) if previous is not None else intercept / (1 - phi)
    steps = (target - last_date).days
    for _ in range(steps):
        change = intercept + phi * change
        latest += change
    return max(0.0, latest), False


@dataclass(frozen=True)
class Predictions:
    prices: pd.Series
    fallback_count: int
    median_inference_ms: float


def predict(trained: FittedForecaster, data: HistoricalDataset, origins: pd.DataFrame) -> Predictions:
    if (origins.empty or not origins.index.is_monotonic_increasing or origins.index.has_duplicates
            or not (origins["target_date"] - origins.index == pd.Timedelta(days=trained.horizon)).all()):
        raise DataError("Prediction requires chronological origins and exact calendar horizons.")
    output, timings = [], []
    fallbacks = 0
    if trained.estimator is not None:
        values = data.features.loc[origins.index, list(trained.feature_order)].to_numpy(dtype=float)
        for row in values:
            start = perf_counter()
            result = float(trained.estimator.predict(row.reshape(1, -1))[0])
            timings.append((perf_counter() - start) * 1_000)
            output.append(max(0.0, result))
    else:
        history = data.calendar["modal_price"]
        for origin, target in origins["target_date"].items():
            start = perf_counter()
            value, fallback = _predict_one(trained, history, origin, target)
            timings.append((perf_counter() - start) * 1_000)
            fallbacks += int(fallback)
            output.append(value)
    return Predictions(pd.Series(output, index=pd.DatetimeIndex(origins["target_date"], name="target_date")),
                       fallbacks, float(np.median(timings)))
