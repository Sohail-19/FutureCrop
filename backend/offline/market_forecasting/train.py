"""Select and evaluate offline mandi forecasters from an assessed snapshot."""

import argparse
import errno
import hashlib
import json
import sqlite3
import sys
from dataclasses import asdict
from datetime import date, datetime
from importlib.metadata import version
from pathlib import Path
from platform import python_version
from tempfile import TemporaryDirectory

import joblib
import pandas as pd
from threadpoolctl import threadpool_limits

from app.modules.market.normalization import identifier
from app.modules.market.observations import INDIA, DataError, stable_json
from offline.market_data.read_model import DEFAULT_STORE

from .dataset import HistoricalDataset, load_dataset
from .study import INTERVAL_LEVEL, REFIT_EVERY, SIMPLICITY_MARGIN, describe_seasonality, freeze_horizon, score_holdout

STUDY_VERSION = 2
DEFAULT_OUTPUT = DEFAULT_STORE / "model_evaluation"


def digest(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def _write(path: Path, obj) -> None:
    path.write_bytes(stable_json(obj))


def verify_run(path: Path, run_id: str | None = None) -> dict:
    """Verify bytes and reject paths outside the local run. Never load serialized models."""
    try:
        manifest = json.loads((path / "manifest.json").read_text())
        if run_id is not None and manifest["run_id"] != run_id:
            raise ValueError
        files = manifest["files"]
        if not {"selection.json", "report.json", "holdout_predictions.csv", "seasonality.json"} <= files.keys():
            raise ValueError
        for name, expected in files.items():
            file = Path(name)
            resolved = path / file
            if (file.is_absolute() or ".." in file.parts or not resolved.is_file() or resolved.is_symlink()
                    or not resolved.resolve().is_relative_to(path.resolve())
                    or expected != {"bytes": resolved.stat().st_size, "sha256": digest(resolved)}):
                raise ValueError
        return manifest
    except (OSError, TypeError, KeyError, ValueError):
        raise DataError("Local model run failed manifest or artifact integrity verification.") from None


def _assessed_datasets(snapshot: Path, assessment: dict, requested: set[str]) -> list[HistoricalDataset]:
    expected = assessment["snapshot"]["dataset_id"]
    found = set()
    datasets = []
    for declared in assessment["series"]:
        series_id = declared["series"]["series_id"]
        if requested and series_id not in requested:
            continue
        # Keep assessment inventory exclusions out of model fitting.
        if not any(row["forecasting_evaluation_eligible"] for row in declared["horizons"]):
            if series_id in requested:
                raise DataError("Selected series has no eligible forecasting horizon.")
            continue
        if series_id in found:
            raise DataError("The assessment repeats a series identifier.")
        data = load_dataset(snapshot, series_id)
        if (data.report["snapshot_version"] != expected or data.report["dataset_version"] != declared["dataset_version"]
                or data.report["horizons"] != declared["horizons"]):
            raise DataError("The prepared dataset no longer matches its Phase 9.1 assessment.")
        datasets.append(data)
        found.add(series_id)
    if not datasets or requested - found:
        raise DataError("The assessment does not contain the requested eligible series.")
    return sorted(datasets, key=lambda data: data.report["series"]["series_id"])


def run_study(
    snapshot: Path, assessment_path: Path, output: Path, as_of: date, requested: set[str] | None = None,
) -> tuple[Path, bool]:
    assessment = json.loads(assessment_path.read_text())
    datasets = _assessed_datasets(snapshot, assessment, requested or set())
    versions = {"python": python_version(), **{name: version(name) for name in
                 ("pandas", "numpy", "scikit-learn", "scipy", "joblib", "threadpoolctl")}}
    config = {"validation_refit_every_origins": REFIT_EVERY, "simplicity_margin": SIMPLICITY_MARGIN,
              "nominal_interval_level": INTERVAL_LEVEL, "threads": 1}
    run_id = identifier(STUDY_VERSION, [data.report["dataset_version"] for data in datasets], versions, config)
    output.mkdir(parents=True, exist_ok=True)
    destination = output / run_id
    if destination.exists():
        verify_run(destination, run_id)
        return destination, True

    # A completed run is published atomically. Persist all fitted artifacts and the selection
    # checkpoint before reading any test outcomes for scoring.
    with TemporaryDirectory(prefix=".evaluating-", dir=output) as temp, threadpool_limits(limits=1):
        work = Path(temp)
        models = work / "models"
        models.mkdir()
        frozen = []
        selections = []
        for data in datasets:
            identity = data.report["series"]
            for horizon in (item["calendar_days_ahead"] for item in data.report["horizons"]
                            if item["forecasting_evaluation_eligible"]):
                result = freeze_horizon(data, horizon)
                candidate = result.model.candidate
                stem = f"{identity['series_id']}-{horizon}d"
                model_path = models / (stem + (".joblib" if result.model.estimator is not None else ".json"))
                if result.model.estimator is not None:
                    joblib.dump(result.model.estimator, model_path, compress=3)
                else:
                    _write(model_path, {
                        **asdict(candidate), "horizon_days": horizon, "statistical_coefficients": result.model.parameters,
                        "feature_order": result.model.feature_order, "prediction_mode": "resolution_from_prior_observations",
                    })
                selections.append({
                    **result.selection, "series": identity, "dataset_version": data.report["dataset_version"],
                    "snapshot_sha256": data.report["snapshot_sha256"], "sources": data.report["sources"],
                    "coverage": data.report["coverage"],
                    "artifact": {"file": str(model_path.relative_to(work)), "bytes": model_path.stat().st_size,
                                 "sha256": digest(model_path), "publication": "local_research_only"},
                })
                frozen.append((data, result, model_path))
                print(f"Frozen {identity['market']} {identity['commodity']} {horizon}d {candidate.name}.", file=sys.stderr)
        _write(work / "selection.json", {
            "run_id": run_id, "study_version": STUDY_VERSION, "versions": versions,
            "snapshot_version": assessment["snapshot"]["dataset_id"], "protocol": config, "selections": selections,
        })
        selection_sha = digest(work / "selection.json")

        holdouts, prediction_rows = [], []
        for (data, result, model_path), item in zip(frozen, selections, strict=True):
            if digest(model_path) != item["artifact"]["sha256"]:
                raise DataError("The model artifact changed between selection and holdout scoring.")
            metrics, points = score_holdout(data, result, as_of)
            holdouts.append({"series_id": item["series"]["series_id"], "dataset_version": item["dataset_version"],
                             "horizon_days": result.horizon, "selected": item["selected"], **metrics})
            points = points.assign(series_id=item["series"]["series_id"], horizon_days=result.horizon)
            prediction_rows.append(points)
        _write(work / "report.json", {
            "run_id": run_id, "selection_sha256": selection_sha, "currency": "INR", "price_unit": "quintal",
            "as_of": as_of, "holdout": holdouts,
        })
        if digest(work / "selection.json") != selection_sha:
            raise DataError("Frozen selection changed during test scoring.")
        pd.concat(prediction_rows).to_csv(work / "holdout_predictions.csv", date_format="%Y-%m-%d", lineterminator="\n")
        _write(work / "seasonality.json", {
            "series": [{"series": data.report["series"], **describe_seasonality(data)} for data in datasets],
        })
        files = {str(file.relative_to(work)): {"bytes": file.stat().st_size, "sha256": digest(file)}
                 for file in work.rglob("*") if file.is_file()}
        _write(work / "manifest.json", {"run_id": run_id, "publication": "local_research_only", "files": files})
        verify_run(work, run_id)
        try:
            work.rename(destination)
        except OSError as error:
            if error.errno not in {errno.EEXIST, errno.ENOTEMPTY}:
                raise
            verify_run(destination, run_id)
            return destination, True
    return destination, False


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", type=Path, required=True)
    parser.add_argument("--assessment", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--series-id", action="append")
    parser.add_argument("--as-of", type=date.fromisoformat, default=datetime.now(INDIA).date())
    args = parser.parse_args()
    try:
        path, reused = run_study(args.snapshot, args.assessment, args.output, args.as_of, set(args.series_id or ()))
        print(stable_json({"run": str(path), "run_id": path.name, "reused": reused}).decode(), end="")
        return 0
    except DataError as error:
        print(error, file=sys.stderr)
    except (OSError, ValueError, KeyError, TypeError, sqlite3.Error):
        print("The local model evaluation inputs or outputs could not be verified.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
