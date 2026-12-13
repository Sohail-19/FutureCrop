"""Synthetic model fixtures for testing output shape and local explanation contracts."""

import numpy as np
import pandas as pd
import pytest
from sklearn.ensemble import RandomForestClassifier

from offline import crop_shap
from offline.crop_dataset import FEATURES, SEED
from offline.crop_predict import BenchmarkModel, Coverage
from offline.crop_train import pipeline


@pytest.fixture(scope="module")
def sample():
    random = np.random.default_rng(SEED)
    center = [65, 60, 60, 24, 56, 6.5, 99]
    spread = [6, 4, 3, 2, 4, 0.25, 12]
    rows = pd.DataFrame(random.normal(center, spread, (90, 7)), columns=list(FEATURES))
    labels = np.array(["apple", "rice", "maize"])[np.digitize(rows["N"] + rows["rainfall"] / 2, [110, 120])]
    model = pipeline(RandomForestClassifier(n_estimators=24, max_depth=5, random_state=SEED))
    model.fit(rows, labels)
    return rows, BenchmarkModel(model, Coverage.fit(rows), 0.7)


def test_validates_shape_global_importance_and_raw_forest_reconstruction(sample):
    rows, model = sample
    explainer = crop_shap.CropExplainer(model)
    terms, baseline, raw, error = explainer.contributions(rows.iloc[:12])
    assert terms.shape == (12, 7, 3)
    assert baseline.shape == (3,)
    assert error <= crop_shap.ADDITIVITY_ATOL
    np.testing.assert_allclose(baseline + terms.sum(axis=1), model.model.predict_proba(rows.iloc[:12]),
                               rtol=0, atol=crop_shap.ADDITIVITY_ATOL)
    global_result = explainer.global_importance(rows.iloc[:12])
    assert global_result["shape"] == [12, 7, 3]
    assert {feature["feature"] for feature in global_result["features"]} == set(FEATURES)
    means = [feature["mean_abs_contribution"] for feature in global_result["features"]]
    assert means == sorted(means, reverse=True)


def test_explains_ranked_calibrated_predictions_in_raw_output_space(sample):
    rows, model = sample
    explainer = crop_shap.CropExplainer(model)
    row = next(row for row in rows.to_dict("records") if model.predict(row).crops)
    result = explainer.explain_prediction(row)
    assert result["explained_output"] == "uncalibrated_random_forest_probability"
    assert result["prediction"]["educational_benchmark"] and not result["prediction"]["production_eligible"]
    ranked = result["prediction"]["crops"]
    assert [item["crop"] for item in result["explanations"]] == [item["label"] for item in ranked]
    all_terms = []
    for detail, prediction in zip(result["explanations"], ranked):
        assert [feature["feature"] for feature in detail["features"]] == list(FEATURES)
        assert [feature["input_value"] for feature in detail["features"]] == [row[feature] for feature in FEATURES]
        terms = [feature["contribution"] for feature in detail["features"]]
        all_terms.extend(terms)
        assert detail["calibrated_benchmark_probability"] == prediction["benchmark_probability"]
        assert detail["base_probability"] + sum(terms) == pytest.approx(
            detail["uncalibrated_forest_probability"], abs=crop_shap.ADDITIVITY_ATOL,
        )
    assert any(term > 0 for term in all_terms) and any(term < 0 for term in all_terms)
    assert any(abs(detail["calibrated_benchmark_probability"] - detail["uncalibrated_forest_probability"]) > 1e-3
               for detail in result["explanations"])
    outside = explainer.explain_prediction({**row, "N": 999})
    assert outside["explanations"] == [] and outside["prediction"]["coverage_warnings"]


def test_rejects_non_additive_explanations(sample, monkeypatch):
    rows, model = sample
    explainer = crop_shap.CropExplainer(model)
    monkeypatch.setattr(explainer.tree, "shap_values", lambda *args, **kwargs: np.ones((1, 7, 3)))
    with pytest.raises(ValueError, match="did not reconstruct"):
        explainer.contributions(rows.iloc[:1])


def test_untrusted_artifact_is_rejected_before_deserialization(tmp_path, monkeypatch):
    (tmp_path / f"{crop_shap.MODEL_VERSION}.joblib").write_bytes(b"harmless non-model fixture")
    monkeypatch.setattr(crop_shap, "LOCAL_FILES", tmp_path)
    monkeypatch.setattr(crop_shap.joblib, "load", lambda *args: pytest.fail("Untrusted artifact was passed to the loader"))
    with pytest.raises(ValueError, match="trusted Phase 6.2 digest"):
        crop_shap.load_benchmark()
