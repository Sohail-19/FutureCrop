"""Synthetic fixtures for isolated training and input-policy checks."""

from hashlib import sha256
import json

import numpy as np
import pandas as pd
import pytest
from sklearn.base import clone
from sklearn.ensemble import RandomForestClassifier

from offline import crop_dataset, crop_train
from offline.crop_dataset import COLUMNS, FEATURES, SEED, TARGET
from offline.crop_predict import BenchmarkModel, Coverage, rescale_probabilities


@pytest.fixture(scope="module")
def synthetic_training():
    rows = []
    for index, label in enumerate(("apple", "maize", "rice")):
        for row in range(20):
            rows.append([
                20 + 24 * index + row * 0.1, 30 + 16 * index + row * 0.1,
                35 + 24 * index, 18 + 5 * index, 39 + 20 * index, 5 + index, 65 + 55 * index, label,
            ])
    return pd.DataFrame(rows, columns=list(COLUMNS)).assign(group_id=np.arange(len(rows)))


@pytest.fixture(scope="module")
def benchmark(synthetic_training):
    values = crop_train.features(synthetic_training)
    model = crop_train.pipeline(RandomForestClassifier(n_estimators=12, random_state=SEED))
    model.fit(values, synthetic_training[TARGET])
    return BenchmarkModel(model, Coverage.fit(values), 1.0)


def test_partition_uses_checksum_locked_groups_and_cv_is_group_disjoint(monkeypatch, synthetic_training):
    raw = synthetic_training.loc[:, list(COLUMNS)].to_csv(index=False).encode()
    with pytest.raises(ValueError, match="checksum"):
        crop_train.partition(raw)
    monkeypatch.setattr(crop_dataset, "BENCHMARK_SHA256", sha256(raw).hexdigest())
    train, validation, test = crop_train.partition(raw)
    assert [len(part) for part in (train, validation, test)] == [42, 9, 9]
    group_sets = [set(part["group_id"]) for part in (train, validation, test)]
    assert len(set.union(*group_sets)) == sum(map(len, group_sets))
    for fit, score in crop_train.folds_for(train):
        assert set(train.iloc[fit]["group_id"]).isdisjoint(train.iloc[score]["group_id"])
        assert set(train.iloc[fit][TARGET]) == set(train.iloc[score][TARGET]) == {"apple", "maize", "rice"}


def test_fit_and_ranking_are_deterministic_and_enforce_feature_order(synthetic_training, benchmark):
    inputs = crop_train.features(synthetic_training)
    model = clone(benchmark.model).fit(inputs, synthetic_training[TARGET])
    np.testing.assert_array_equal(model.predict_proba(inputs), benchmark.model.predict_proba(inputs))
    row = inputs.iloc[30].to_dict()
    first = benchmark.predict(row)
    assert first == benchmark.predict(dict(reversed(tuple(row.items()))))
    assert first.educational_benchmark and not first.production_eligible
    assert len({crop.label for crop in first.crops}) == 3
    assert first.crops[0].label == "maize"
    probabilities = [crop.benchmark_probability for crop in first.crops]
    assert probabilities == sorted(probabilities, reverse=True)
    assert not first.coverage_warnings and not hasattr(first, "suitability_score")


@pytest.mark.parametrize(("feature", "invalid"), [
    ("humidity", 101), ("temperature", float("inf")), ("ph", float("nan")),
    ("rainfall", -1), ("K", "15"), ("P", True), ("N", 10**400),
])
def test_invalid_measurements_are_rejected(benchmark, synthetic_training, feature, invalid):
    inputs = crop_train.features(synthetic_training).iloc[30].to_dict()
    with pytest.raises(ValueError, match=rf"^{feature}"):
        benchmark.predict({**inputs, feature: invalid})
    inputs.pop(feature)
    with pytest.raises(ValueError, match="exactly"):
        benchmark.predict(inputs)


def test_physically_valid_extrapolations_and_joint_novelty_withhold_predictions(benchmark, synthetic_training):
    inputs = crop_train.features(synthetic_training).iloc[30].to_dict()
    far = benchmark.predict({**inputs, "K": 999})
    assert far.crops == () and "K outside training range" in far.coverage_warnings
    unusual = benchmark.predict({**inputs, "K": 83, "humidity": 39})
    assert unusual.crops == () and unusual.coverage_warnings == ("Feature combination outside training coverage",)
    assert not unusual.production_eligible


def test_temperature_preserves_probability_mass_order_and_exact_zeros():
    unscaled = np.array([[0.0, 0.4, 0.6], [0.2, 0.5, 0.3]])
    calibrated = rescale_probabilities(unscaled, 0.3)
    np.testing.assert_allclose(calibrated.sum(axis=1), np.ones(2))
    np.testing.assert_array_equal(unscaled.argsort(axis=1), calibrated.argsort(axis=1))
    assert calibrated[0, 0] == 0 and calibrated[0, 2] > unscaled[0, 2]


def test_local_artifact_has_lineage_and_an_explicit_release_hold(tmp_path, benchmark):
    metadata = crop_train.model_metadata("Random Forest", benchmark)
    path = crop_train.write_run(benchmark, metadata, tmp_path)
    report = json.loads(path.read_text())
    bundle = (tmp_path / report["artifact"]["file"]).read_bytes()
    assert report["artifact"]["bytes"] == len(bundle)
    assert report["artifact"]["sha256"] == sha256(bundle).hexdigest()
    assert report["dataset_sha256_lf"] == crop_dataset.BENCHMARK_SHA256
    assert report["feature_order"] == list(FEATURES)
    assert report["class_order"] == ["apple", "maize", "rice"]
    assert report["educational_benchmark"] and not report["production_eligible"]
    assert report["dependencies"]["scikit-learn"]
    assert set(report["source_sha256"]) == {"crop_dataset.py", "crop_predict.py", "crop_train.py"}
