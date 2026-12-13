"""Explain the digest-pinned, self-generated crop benchmark model locally."""

import argparse
from dataclasses import asdict
from hashlib import sha256
from importlib.metadata import version
from io import BytesIO
import json
from pathlib import Path
from time import perf_counter

import joblib
import numpy as np
import pandas as pd
import shap
from sklearn.ensemble import RandomForestClassifier

from .crop_dataset import CROPS, DATASET_VERSION, FEATURES, LOCAL_FILES, TARGET
from .crop_predict import MODEL_VERSION, BenchmarkModel
from .crop_train import partition

ARTIFACT_SHA256 = "5ef0de28e4eed8d5a3e4198f405277c911f99748fc0031dc2db4f1ec7b414625"
ADDITIVITY_ATOL = 1e-6
OUTPUT_SPACE = "uncalibrated_random_forest_probability"


def load_benchmark():
    """Only the exact locally generated Phase 6.2 artifact is trusted here."""
    raw = (LOCAL_FILES / f"{MODEL_VERSION}.joblib").read_bytes()
    if sha256(raw).hexdigest() != ARTIFACT_SHA256:
        raise ValueError("The crop benchmark artifact differs from the trusted Phase 6.2 digest.")
    # Verify the immutable bytes before deserialization, then use those same bytes.
    model = joblib.load(BytesIO(raw))
    if not isinstance(model, BenchmarkModel) or set(model.model.classes_) != CROPS:
        raise ValueError("The local artifact has an incompatible benchmark contract.")
    return model


class CropExplainer:
    def __init__(self, benchmark: BenchmarkModel):
        self.benchmark = benchmark
        self.forest = benchmark.model.named_steps["classifier"]
        if not isinstance(self.forest, RandomForestClassifier) or tuple(self.forest.feature_names_in_) != FEATURES:
            raise ValueError("SHAP expects the selected Random Forest with the original feature order.")
        self.tree = shap.TreeExplainer(self.forest, feature_perturbation="tree_path_dependent", model_output="raw")

    def contributions(self, frame: pd.DataFrame):
        rows = frame.loc[:, list(FEATURES)]
        terms = np.asarray(self.tree.shap_values(rows, check_additivity=False))
        baseline = np.asarray(self.tree.expected_value)
        raw = self.forest.predict_proba(rows)
        if terms.shape != (len(rows), len(FEATURES), len(self.forest.classes_)) or baseline.shape != (len(self.forest.classes_),):
            raise ValueError("Unexpected SHAP output axes for the benchmark classifier.")
        error = float(np.max(np.abs(terms.sum(axis=1) + baseline - raw)))
        if not np.isfinite(error) or error > ADDITIVITY_ATOL:
            raise ValueError("SHAP contributions did not reconstruct the Random Forest output.")
        return terms, baseline, raw, error

    def global_importance(self, frame: pd.DataFrame) -> dict:
        terms, _, _, error = self.contributions(frame)
        mean_abs = np.abs(terms).mean(axis=(0, 2))
        order = np.argsort(-mean_abs, kind="stable")
        return {
            "rows": len(frame), "shape": list(terms.shape), "max_reconstruction_error": error,
            "outputs": self.forest.classes_.tolist(),
            "features": [{"feature": FEATURES[i], "mean_abs_contribution": float(mean_abs[i])} for i in order],
        }

    def explain_prediction(self, values: dict[str, float]) -> dict:
        prediction = self.benchmark.predict(values)
        result = {"prediction": asdict(prediction), "explained_output": OUTPUT_SPACE, "explanations": []}
        if not prediction.crops:
            return result
        frame = pd.DataFrame([values], columns=list(FEATURES), dtype=float)
        terms, baseline, raw, error = self.contributions(frame)
        indices = {label: i for i, label in enumerate(self.forest.classes_)}
        for ranked in prediction.crops:
            index = indices[ranked.label]
            result["explanations"].append({
                "crop": ranked.label,
                "calibrated_benchmark_probability": ranked.benchmark_probability,
                "uncalibrated_forest_probability": float(raw[0, index]),
                "base_probability": float(baseline[index]),
                "features": [
                    {"feature": name, "input_value": float(frame.iloc[0][name]), "contribution": float(value)}
                    for name, value in zip(FEATURES, terms[0, :, index])
                ],
            })
        result["max_reconstruction_error"] = error
        return result


def evaluate(csv: bytes) -> dict:
    _, validation, _ = partition(csv)
    started = perf_counter()
    explainer = CropExplainer(load_benchmark())
    setup_seconds = perf_counter() - started
    started = perf_counter()
    importance = explainer.global_importance(validation)
    global_seconds = perf_counter() - started
    cases = []
    for crop in ("rice", "maize", "apple"):
        for _, row in validation.loc[validation[TARGET].eq(crop)].iterrows():
            started = perf_counter()
            result = explainer.explain_prediction({name: row[name] for name in FEATURES})
            if result["explanations"]:
                cases.append({"group_id": int(row["group_id"]), "reference_label": crop,
                              "seconds": perf_counter() - started, **result})
                break
    return {
        "model_version": MODEL_VERSION, "dataset_version": DATASET_VERSION, "shap_version": version("shap"),
        "artifact_sha256": ARTIFACT_SHA256, "educational_benchmark": True, "production_eligible": False,
        "explained_output": OUTPUT_SPACE, "additivity_absolute_tolerance": ADDITIVITY_ATOL,
        "setup_seconds": setup_seconds, "global_seconds": global_seconds, "global": importance, "examples": cases,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path, help="Path to the verified local crop benchmark CSV")
    args = parser.parse_args()
    try:
        report = evaluate(args.csv.read_bytes())
        path = LOCAL_FILES / f"{MODEL_VERSION}-shap.json"
        path.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    except (OSError, ValueError) as exc:
        parser.exit(1, f"{exc}\n")
    print(f"Wrote local SHAP report to {path}")


if __name__ == "__main__":
    main()
