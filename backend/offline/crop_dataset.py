"""Audit and prepare the local crop benchmark without importing the serving app."""

import argparse
import csv
import hashlib
import io
import json
from pathlib import Path
from tempfile import NamedTemporaryFile

import numpy as np
import pandas as pd


FEATURES = ("N", "P", "K", "temperature", "humidity", "ph", "rainfall")
TARGET = "label"
COLUMNS = (*FEATURES, TARGET)
BOUNDS = {
    "N": (0, np.inf),
    "P": (0, np.inf),
    "K": (0, np.inf),
    "temperature": (-273.15, np.inf),
    "humidity": (0, 100),
    "ph": (0, 14),
    "rainfall": (0, np.inf),
}
CROPS = frozenset("""
    apple banana blackgram chickpea coconut coffee cotton grapes jute kidneybeans lentil
    maize mango mothbeans mungbean muskmelon orange papaya pigeonpeas pomegranate rice watermelon
""".split())
MISSING = frozenset(("", "na", "n/a", "nan", "null", "none", "?"))
DATASET_VERSION = "ingle-crop-recommendation-v1"
BENCHMARK_SHA256 = "808e1d84a544647f1ab2fdae04f434b1842692d6be09eee18a5c2d43eb78d77c"
SEED = 42
SPLIT_VERSION = 1
CHEMISTRY = FEATURES[:3]
ENVIRONMENT = FEATURES[3:]
# Numerical similarity for leakage screening only. These are not agronomic thresholds.
SIMILARITY = np.array([0.1, 0.1, 0.02, 0.5])
LOCAL_FILES = Path(__file__).resolve().parent / "crop_data"


def read_csv(raw: bytes) -> pd.DataFrame:
    try:
        reader = csv.reader(io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True)
        header = next(reader, [])
        if len(header) != len(COLUMNS) or set(header) != set(COLUMNS):
            raise ValueError("CSV must have exactly the seven benchmark features and label.")
        rows = []
        for row in reader:
            if len(row) != len(header):
                raise ValueError(f"Wrong number of fields at CSV line {reader.line_num}.")
            rows.append(row)
    except (UnicodeDecodeError, csv.Error) as exc:
        raise ValueError("Input must be a well-formed UTF-8 CSV.") from exc
    if not rows:
        raise ValueError("CSV has no data rows.")
    return pd.DataFrame(rows, columns=header).loc[:, list(COLUMNS)]


def validate(frame: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    cleaned = frame.apply(lambda column: column.str.strip())
    missing = cleaned.apply(lambda column: column.str.casefold().isin(MISSING))
    features = cleaned[list(FEATURES)].apply(pd.to_numeric, errors="coerce").astype("float64")
    invalid = {}
    for name, (low, high) in BOUNDS.items():
        column = features[name]
        invalid[name] = int((~missing[name] & ~(np.isfinite(column) & column.between(low, high))).sum())
    labels = cleaned[TARGET].str.casefold().str.replace(r"[\s-]+", "", regex=True)
    invalid[TARGET] = int((~missing[TARGET] & ~labels.isin(CROPS)).sum())
    features[TARGET] = labels
    return features, {
        "rows": len(frame),
        "missing": missing.sum().to_dict(),
        "invalid": invalid,
    }


def near_duplicate_groups(frame: pd.DataFrame) -> np.ndarray:
    roots = np.arange(len(frame))

    def root(index: int) -> int:
        while roots[index] != index:
            roots[index] = roots[roots[index]]
            index = roots[index]
        return index

    for _, block in frame.groupby(list(CHEMISTRY), sort=False):
        if len(block) < 2:
            continue
        indices = block.index.to_numpy()
        values = block.loc[:, list(ENVIRONMENT)].to_numpy()
        for i, value in enumerate(values[:-1]):
            matches = np.all(np.abs(values[i + 1:] - value) <= SIMILARITY + 1e-12, axis=1)
            for j in indices[i + 1:][matches]:
                first, second = sorted((root(indices[i]), root(j)))
                roots[second] = first
    return np.array([root(i) for i in range(len(frame))])


def audit(raw: bytes) -> tuple[pd.DataFrame, dict]:
    frame, report = validate(read_csv(raw))
    canonical = raw.replace(b"\r\n", b"\n")
    report["sha256_bytes"] = hashlib.sha256(raw).hexdigest()
    report["sha256_lf"] = hashlib.sha256(canonical).hexdigest()
    report["dataset_version"] = DATASET_VERSION if report["sha256_lf"] == BENCHMARK_SHA256 else None
    if any(report["missing"].values()) or any(report["invalid"].values()):
        return frame, report

    unique = frame.drop_duplicates().sort_values(list(COLUMNS), ignore_index=True)
    unique["group_id"] = near_duplicate_groups(unique)
    groups = unique.groupby("group_id", sort=False)
    group_sizes = groups.size()
    report.update({
        "class_counts": frame[TARGET].value_counts(sort=False).sort_index().to_dict(),
        "exact_duplicate_rows": len(frame) - len(unique),
        "conflicting_feature_rows": int(unique.duplicated(list(FEATURES), keep=False).sum()),
        "near_duplicate_groups": int(group_sizes.gt(1).sum()),
        "near_duplicate_rows": int(group_sizes[group_sizes.gt(1)].sum()),
        "mixed_label_groups": int(groups[TARGET].nunique().gt(1).sum()),
        "ranges": {name: [float(frame[name].min()), float(frame[name].max())] for name in FEATURES},
        "pearson": frame.loc[:, list(FEATURES)].corr().round(4).replace({np.nan: None}).to_dict(),
    })
    return unique, report


def split_rows(frame: pd.DataFrame) -> pd.DataFrame:
    if frame.groupby("group_id")[TARGET].nunique().gt(1).any():
        raise ValueError("Identical or near-identical feature groups with conflicting crop labels require review.")
    random = np.random.default_rng(SEED)
    assignments = {}
    for _, rows in frame.groupby(TARGET, sort=True):
        groups = random.permutation(rows["group_id"].unique())
        if len(groups) < 3:
            raise ValueError("Every crop needs at least three independent groups for a three-way split.")
        held_out = max(1, (15 * len(groups) + 50) // 100)
        for name, subset in (
            ("test", groups[:held_out]),
            ("validation", groups[held_out:2 * held_out]),
            ("train", groups[2 * held_out:]),
        ):
            assignments.update(dict.fromkeys(subset, name))
    return frame.assign(split=frame["group_id"].map(assignments))


def prepare(frame: pd.DataFrame, report: dict) -> dict:
    if any(report["missing"].values()) or any(report["invalid"].values()):
        raise ValueError("Resolve the reported missing or invalid fields before preparing data.")
    if report["dataset_version"] != DATASET_VERSION:
        raise ValueError("Dataset checksum does not match the selected benchmark version.")
    prepared = split_rows(frame)
    return {
        "dataset_version": DATASET_VERSION,
        "sha256_lf": BENCHMARK_SHA256,
        "classification": "local educational benchmark only",
        "release_approved": False,
        "feature_order": list(FEATURES),
        "target": TARGET,
        "split_version": SPLIT_VERSION,
        "split_seed": SEED,
        "split_counts": prepared["split"].value_counts().sort_index().to_dict(),
        "rows": prepared.to_dict(orient="records"),
    }


def write_prepared(artifact: dict) -> Path:
    LOCAL_FILES.mkdir(exist_ok=True)
    path = LOCAL_FILES / f"{DATASET_VERSION}-split{SPLIT_VERSION}.json"
    destination = NamedTemporaryFile(mode="w", encoding="utf-8", dir=LOCAL_FILES, delete=False)
    temporary = Path(destination.name)
    try:
        with destination:
            json.dump(artifact, destination, allow_nan=False)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
    return path


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path, help="Path to a locally obtained benchmark CSV")
    parser.add_argument("--prepare", action="store_true", help="Write the benchmark-only artifact to the ignored data directory")
    argument = parser.parse_args()
    try:
        frame, report = audit(argument.csv.read_bytes())
        print(json.dumps(report, indent=2, allow_nan=False))
        if argument.prepare:
            artifact = prepare(frame, report)
            path = write_prepared(artifact)
            print(f"Prepared local benchmark at {path} with {artifact['split_counts']}.")
    except (OSError, ValueError) as exc:
        parser.exit(1, f"{exc}\n")
    return int(any(report["missing"].values()) or any(report["invalid"].values()))


if __name__ == "__main__":
    raise SystemExit(main())
