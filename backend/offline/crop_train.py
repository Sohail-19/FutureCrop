"""Train and evaluate the approved local crop benchmark with no serving integration."""

import argparse
from dataclasses import asdict
from hashlib import sha256
from importlib.metadata import version
import json
from pathlib import Path
from platform import python_version
from tempfile import TemporaryDirectory
from time import perf_counter

import joblib
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import ExtraTreesClassifier, GradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, log_loss
from sklearn.model_selection import StratifiedGroupKFold, cross_val_predict, cross_val_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from .crop_dataset import (
    BENCHMARK_SHA256, DATASET_VERSION, FEATURES, LOCAL_FILES, SEED, SPLIT_VERSION, TARGET, audit, prepare,
)
from .crop_predict import (
    COVERAGE_QUANTILE, MODEL_VERSION, NEIGHBORS, BenchmarkModel, Coverage, ordered_probabilities, rescale_probabilities,
)

SCRIPT_VERSION = 1
FOLDS = 3


def candidates():
    return {
        "Dummy": [DummyClassifier(strategy="most_frequent")],
        "Logistic Regression": [LogisticRegression(C=c, max_iter=1000, random_state=SEED) for c in (1.0, 10.0)],
        "Random Forest": [RandomForestClassifier(n_estimators=120, max_depth=depth, random_state=SEED, n_jobs=1)
                          for depth in (8, None)],
        "Extra Trees": [ExtraTreesClassifier(n_estimators=120, min_samples_leaf=leaf, random_state=SEED, n_jobs=1)
                        for leaf in (1, 3)],
        "Gradient Boosting": [GradientBoostingClassifier(n_estimators=60, max_depth=depth, random_state=SEED)
                              for depth in (2, 3)],
    }


def pipeline(estimator):
    # Scaling is fitted inside each training fold for the linear model only.
    scaler = StandardScaler() if isinstance(estimator, LogisticRegression) else "passthrough"
    return Pipeline([("scale", scaler), ("classifier", estimator)])


def partition(raw: bytes):
    artifact = prepare(*audit(raw))
    table = pd.DataFrame.from_records(artifact["rows"])
    splits = tuple(table.loc[table["split"].eq(name)].reset_index(drop=True) for name in ("train", "validation", "test"))
    groups = [set(frame["group_id"]) for frame in splits]
    if sum(map(len, groups)) != len(set.union(*groups)):
        raise ValueError("Prepared benchmark groups overlap across splits.")
    return splits


def features(frame: pd.DataFrame) -> pd.DataFrame:
    return frame.loc[:, list(FEATURES)]


def folds_for(training: pd.DataFrame):
    return list(StratifiedGroupKFold(n_splits=FOLDS, shuffle=True, random_state=SEED).split(
        features(training), training[TARGET], training["group_id"],
    ))


def classification(y, probabilities, classes, *, details=False):
    ranks = ordered_probabilities(probabilities)
    prediction = classes[ranks[:, 0]]
    report = classification_report(y, prediction, labels=classes, output_dict=True, zero_division=0)
    results = {
        "accuracy": accuracy_score(y, prediction),
        "macro_precision": report["macro avg"]["precision"],
        "macro_recall": report["macro avg"]["recall"],
        "macro_f1": report["macro avg"]["f1-score"],
        "weighted_f1": report["weighted avg"]["f1-score"],
        "top3_accuracy": float(np.any(classes[ranks[:, :3]] == np.asarray(y)[:, None], axis=1).mean()),
    }
    if details:
        results["per_crop"] = {label: report[label] for label in classes}
        results["confusion"] = confusion_matrix(y, prediction, labels=classes).tolist()
    return results


def calibration_metrics(y, probabilities, classes):
    actual = np.asarray(y)[:, None] == classes
    best = probabilities.argmax(axis=1)
    confidence = probabilities.max(axis=1)
    correct = actual[np.arange(len(actual)), best]
    bins = np.minimum((10 * confidence).astype(int), 9)
    ece = 0.0
    for index in range(10):
        rows = bins == index
        if rows.any():
            ece += rows.mean() * abs(confidence[rows].mean() - correct[rows].mean())
    return {
        "log_loss": log_loss(y, probabilities, labels=classes),
        "brier": float(np.square(probabilities - actual).sum(axis=1).mean()),
        "top_label_ece": float(ece),
    }


def fit_temperature(y, probabilities, classes):
    grid = np.unique(np.r_[np.geomspace(0.3, 3.0, 21), 1.0])
    return float(min(grid, key=lambda t: log_loss(y, rescale_probabilities(probabilities, t), labels=classes)))


def select_model(training, validation, folds):
    trained = {}
    comparison = {}
    for family, options in candidates().items():
        configs = []
        for option in options:
            model = pipeline(option)
            cv_scores = cross_val_score(model, features(training), training[TARGET], cv=folds,
                                        scoring="f1_macro", error_score="raise", n_jobs=1)
            configs.append((float(cv_scores.mean()), model))
        cv_f1, winner = max(configs, key=lambda entry: entry[0])
        started = perf_counter()
        winner.fit(features(training), training[TARGET])
        fit_seconds = perf_counter() - started
        probs = winner.predict_proba(features(validation))
        trained[family] = winner
        comparison[family] = {
            "cv_macro_f1": cv_f1, "fit_seconds": fit_seconds,
            "config": winner.named_steps["classifier"].get_params(deep=False),
            "validation": classification(validation[TARGET], probs, winner.classes_),
        }
    # Validation ties use top-3 and then training CV macro F1.
    name = max(comparison, key=lambda key: (
        comparison[key]["validation"]["macro_f1"], comparison[key]["validation"]["top3_accuracy"],
        comparison[key]["cv_macro_f1"],
    ))
    return name, trained[name], comparison


def shortcut_checks(model, training, validation):
    result = {}
    for label, columns in {
        "without_k": [field for field in FEATURES if field != "K"],
        "without_npk": list(FEATURES[3:]),
        "k_only": ["K"],
    }.items():
        fitted = clone(model).fit(training[columns], training[TARGET])
        probabilities = fitted.predict_proba(validation[columns])
        result[label] = classification(validation[TARGET], probabilities, fitted.classes_)
    subset = validation.loc[validation[TARGET].isin(["apple", "grapes"])]
    observed = features(subset)
    shifted = observed.assign(K=float(training["K"].median()))
    original = model.classes_[ordered_probabilities(model.predict_proba(observed))[:, 0]]
    alternate = model.classes_[ordered_probabilities(model.predict_proba(shifted))[:, 0]]
    result["apple_grapes_k_counterfactual"] = {
        "rows": len(observed), "training_median_k": float(training["K"].median()), "top_label_changed": int((original != alternate).sum()),
        "accuracy_original": accuracy_score(subset[TARGET], original), "accuracy_shifted": accuracy_score(subset[TARGET], alternate),
    }
    return result


def prediction_checks(model, validation):
    warnings = model.coverage.warnings(features(validation))
    covered = validation.loc[[not reason for reason in warnings]].reset_index(drop=True)
    available_ranks = np.count_nonzero(model.model.predict_proba(features(covered)), axis=1)
    examples = []
    for crop in ("rice", "maize", "apple"):
        possible = np.flatnonzero(covered[TARGET].eq(crop))
        row = covered.iloc[possible[np.argmax(available_ranks[possible])]]
        example = model.predict({key: row[key] for key in FEATURES})
        examples.append({"reference_label": crop, "group_id": int(row["group_id"]), "prediction": asdict(example)})
    samples = []
    for row in covered.head(100).to_dict("records"):
        inputs = {key: row[key] for key in FEATURES}
        started = perf_counter()
        model.predict(inputs)
        samples.append((perf_counter() - started) * 1000)
    return {
        "validation_accepted": len(covered), "validation_withheld": len(validation) - len(covered),
        "outside_marginal_range": sum(any("outside training range" in reason for reason in row) for row in warnings),
        "outside_joint_coverage": sum("Feature combination outside training coverage" in row for row in warnings),
        "latency_samples": len(samples), "latency_median_ms": float(np.median(samples)), "latency_p95_ms": float(np.quantile(samples, 0.95)),
        "examples": examples,
    }


def model_metadata(name, model):
    return {
        "model": name, "model_version": MODEL_VERSION, "script_version": SCRIPT_VERSION,
        "source_sha256": {filename: sha256(Path(__file__).with_name(filename).read_bytes()).hexdigest()
                          for filename in ("crop_train.py", "crop_predict.py", "crop_dataset.py")},
        "dataset_version": DATASET_VERSION, "dataset_sha256_lf": BENCHMARK_SHA256, "feature_order": list(FEATURES),
        "class_order": model.model.classes_.tolist(), "split_version": SPLIT_VERSION, "seed": SEED, "cv_folds": FOLDS,
        "temperature": model.temperature, "config": model.model.named_steps["classifier"].get_params(deep=False),
        "dependencies": {"python": python_version(), **{name: version(name) for name in (
            "pandas", "numpy", "scikit-learn", "scipy", "joblib", "cloudpickle", "narwhals", "threadpoolctl",
        )}},
        "educational_benchmark": True, "production_eligible": False,
        "coverage": {"neighbors": NEIGHBORS, "training_quantile": COVERAGE_QUANTILE, "distance_limit": model.coverage.limit},
    }


def evaluate(raw: bytes):
    started = perf_counter()
    training, validation, test = partition(raw)
    folds = folds_for(training)
    name, model, comparison = select_model(training, validation, folds)
    classes = model.classes_
    validation_raw = model.predict_proba(features(validation))
    oof = cross_val_predict(clone(model), features(training), training[TARGET], cv=folds, method="predict_proba", n_jobs=1)
    proposed = fit_temperature(training[TARGET], oof, classes)
    base = calibration_metrics(validation[TARGET], validation_raw, classes)
    calibrated = calibration_metrics(validation[TARGET], rescale_probabilities(validation_raw, proposed), classes)
    temperature = proposed if calibrated["log_loss"] < base["log_loss"] else 1.0
    selected = BenchmarkModel(model, Coverage.fit(features(training)), temperature)
    report = model_metadata(name, selected)
    report.update({
        "comparison": comparison, "ablation": shortcut_checks(model, training, validation),
        "coverage_validation": prediction_checks(selected, validation),
        "validation_calibration": {"raw": base, "proposed": calibrated, "proposed_temperature": proposed},
        "split_counts": {"train": len(training), "validation": len(validation), "test": len(test)},
    })
    # Model, probability scaling and screen are frozen before evaluating the test labels.
    raw_test = model.predict_proba(features(test))
    chosen_test = rescale_probabilities(raw_test, temperature)
    report["test"] = classification(test[TARGET], chosen_test, classes, details=True)
    report["test_calibration"] = {
        "raw": calibration_metrics(test[TARGET], raw_test, classes),
        "selected": calibration_metrics(test[TARGET], chosen_test, classes),
    }
    report["total_seconds"] = perf_counter() - started
    return selected, report


def write_run(model, report, directory: Path):
    directory.mkdir(parents=True, exist_ok=True)
    artifact = directory / f"{MODEL_VERSION}.joblib"
    summary = directory / f"{MODEL_VERSION}-evaluation.json"
    with TemporaryDirectory(dir=directory) as temporary:
        saved_model = Path(temporary) / artifact.name
        saved_report = Path(temporary) / summary.name
        joblib.dump(model, saved_model, compress=3)
        content = saved_model.read_bytes()
        report["artifact"] = {"file": artifact.name, "bytes": len(content), "sha256": sha256(content).hexdigest()}
        saved_report.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        saved_model.replace(artifact)
        saved_report.replace(summary)
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path, help="Path to the verified local crop benchmark CSV")
    args = parser.parse_args()
    try:
        model, report = evaluate(args.csv.read_bytes())
        path = write_run(model, report, LOCAL_FILES)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"{exc}\n")
    print(f"Wrote local benchmark evaluation to {path}")


if __name__ == "__main__":
    main()
