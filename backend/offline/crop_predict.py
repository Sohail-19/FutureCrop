"""Offline predictions for a self-trained crop benchmark model."""

from collections.abc import Mapping
from dataclasses import dataclass
from numbers import Real

import numpy as np
import pandas as pd
from sklearn.neighbors import NearestNeighbors
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from .crop_dataset import BOUNDS, DATASET_VERSION, FEATURES

MODEL_VERSION = "crop-benchmark-v1"
NEIGHBORS = 5
COVERAGE_QUANTILE = 0.99


def ordered_probabilities(probabilities: np.ndarray) -> np.ndarray:
    # Model class order resolves ties consistently, including the dummy baseline.
    return np.argsort(-probabilities, axis=1, kind="stable")


def rescale_probabilities(probabilities: np.ndarray, temperature: float) -> np.ndarray:
    if temperature == 1:
        return probabilities
    # Center log probabilities before scaling. Zero-probability classes keep zero mass.
    with np.errstate(divide="ignore"):
        logits = np.log(probabilities)
    weights = np.exp((logits - logits.max(axis=1, keepdims=True)) / temperature)
    return weights / weights.sum(axis=1, keepdims=True)


@dataclass(frozen=True)
class Coverage:
    lower: pd.Series
    upper: pd.Series
    scaler: StandardScaler
    neighbors: NearestNeighbors
    limit: float

    @classmethod
    def fit(cls, training: pd.DataFrame) -> "Coverage":
        ordered = training.loc[:, list(FEATURES)]
        scaler = StandardScaler().fit(ordered)
        neighbors = NearestNeighbors(n_neighbors=NEIGHBORS, algorithm="kd_tree").fit(scaler.transform(ordered))
        # With no query matrix, scikit-learn excludes the point itself.
        distances = neighbors.kneighbors(return_distance=True)[0][:, -1]
        return cls(ordered.min(), ordered.max(), scaler, neighbors, float(np.quantile(distances, COVERAGE_QUANTILE)))

    def warnings(self, rows: pd.DataFrame) -> list[tuple[str, ...]]:
        outside = ((rows < self.lower) | (rows > self.upper)).to_numpy()
        distances = self.neighbors.kneighbors(self.scaler.transform(rows), return_distance=True)[0][:, -1]
        return [
            tuple(f"{feature} outside training range" for feature, flagged in zip(FEATURES, flags) if flagged)
            + (("Feature combination outside training coverage",) if distance > self.limit else ())
            for flags, distance in zip(outside, distances)
        ]


@dataclass(frozen=True)
class RankedCrop:
    label: str
    benchmark_probability: float


@dataclass(frozen=True)
class BenchmarkPrediction:
    crops: tuple[RankedCrop, ...]
    coverage_warnings: tuple[str, ...]
    model_version: str = MODEL_VERSION
    dataset_version: str = DATASET_VERSION
    educational_benchmark: bool = True
    production_eligible: bool = False


@dataclass(frozen=True)
class BenchmarkModel:
    model: Pipeline
    coverage: Coverage
    temperature: float

    def predict(self, values: Mapping[str, Real]) -> BenchmarkPrediction:
        """Predict label confidence in benchmark units, withholding unsupported inputs."""
        if set(values) != set(FEATURES):
            raise ValueError("Supply exactly the seven benchmark features.")
        ordered = []
        for feature in FEATURES:
            raw = values[feature]
            if isinstance(raw, bool) or not isinstance(raw, Real):
                raise ValueError(f"{feature} must be a finite number within the benchmark input bounds.")
            try:
                value = float(raw)
            except OverflowError as exc:
                raise ValueError(f"{feature} is too large to represent as a finite number.") from exc
            low, high = BOUNDS[feature]
            if not low <= value <= high or not np.isfinite(value):
                raise ValueError(f"{feature} must be a finite number within the benchmark input bounds.")
            ordered.append(value)
        row = pd.DataFrame([ordered], columns=list(FEATURES))
        warnings = self.coverage.warnings(row)[0]
        if warnings:
            return BenchmarkPrediction((), warnings)
        probabilities = rescale_probabilities(self.model.predict_proba(row), self.temperature)
        return BenchmarkPrediction(
            tuple(RankedCrop(str(self.model.classes_[index]), float(probabilities[0, index]))
                  for index in ordered_probabilities(probabilities)[0, :3]),
            (),
        )
