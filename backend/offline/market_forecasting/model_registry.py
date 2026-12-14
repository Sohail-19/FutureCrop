"""Export evaluated market models and stage explicitly reviewed plain-JSON releases."""

import argparse
import hashlib
import json
import os
import sqlite3
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from pydantic import ValidationError

from app.core.config import Settings
from app.modules.market.forecast_schemas import (
    AvailableForecast, AvailableInterval, Calibration, Evaluation, ForecastModel, RegistryDocument, ReleaseReview,
    SafePointArtifact,
)
from app.modules.market.forecasts import ForecastRegistry, ForecastService, artifact_digest
from app.modules.market.normalization import identifier
from app.modules.market.observations import DataError, stable_json
from app.modules.market.repository import MarketRepository
from app.modules.market.schemas import SeriesQuery

def export_models(run: Path, snapshot: Path) -> RegistryDocument:
    from .train import digest, verify_run

    sealed = verify_run(run)
    selection = json.loads((run / "selection.json").read_bytes())
    held_out = json.loads((run / "report.json").read_bytes())
    if (selection["run_id"] != sealed["run_id"] or held_out["run_id"] != sealed["run_id"]
            or held_out["selection_sha256"] != digest(run / "selection.json")):
        raise DataError("The selection and evaluation do not match the sealed run.")
    results = {(item["series_id"], item["horizon_days"]): item for item in held_out["holdout"]}
    if len(results) != len(held_out["holdout"]) or len(results) != len(selection["selections"]):
        raise DataError("The run contains an incomplete or duplicate evaluation list.")
    snapshot_hash = digest(snapshot)
    repo = MarketRepository(Settings(environment="development", market_snapshot_path=snapshot.resolve(),
                                     market_snapshot_sha256=snapshot_hash, _env_file=None))
    if repo.metadata is None or repo.metadata.dataset_version != selection["snapshot_version"]:
        repo.close()
        raise DataError("The evaluation is bound to a different observation snapshot.")

    models = []
    try:
        for chosen in selection["selections"]:
            series_id, horizon = chosen["series"]["series_id"], chosen["horizon_days"]
            result = results.pop((series_id, horizon))
            if chosen["snapshot_sha256"] != snapshot_hash or chosen["dataset_version"] != result["dataset_version"]:
                raise DataError("The evaluated dataset does not match the supplied snapshot.")
            series, = repo.discover(SeriesQuery(series_id=series_id, limit=1)).records
            checks = chosen["artifact"]
            if sealed["files"].get(checks["file"]) != {"bytes": checks["bytes"], "sha256": checks["sha256"]}:
                raise DataError("The selected research artifact does not match its sealed checksum.")
            test = chosen["cohorts"]["test"]
            band = result["preliminary_interval"]
            independent = band.get("holdout", {})
            models.append(ForecastModel(
                model_id=identifier(sealed["run_id"], series_id, horizon), version=sealed["run_id"],
                model_type=chosen["selected_family"], model_name=chosen["selected"], series=series.series,
                horizon_days=horizon, training_first_date=chosen["training"]["first_observation"],
                training_last_date=chosen["training"]["last_target"],
                latest_evaluated_observation=chosen["coverage"]["last_date"], dataset_version=chosen["dataset_version"],
                dataset_sha256=snapshot_hash, research_artifact_sha256=checks["sha256"],
                source_eligibility="official_source_review_required" if chosen["sources"]
                and all(source["kind"] == "ogd_daily" for source in chosen["sources"]) else "local_research_only",
                evaluation=Evaluation(
                    test_count=result["metrics"]["count"], test_first_origin=test["first_origin"],
                    test_last_target=test["last_target"], mae=result["metrics"]["mae"], rmse=result["metrics"]["rmse"],
                    reference_baseline=chosen["reference_baseline"],
                    reference_mae=result["baselines"][chosen["reference_baseline"]]["mae"],
                    best_naive_mae=min(model["mae"] for model in result["baselines"].values()),
                    fit_median=result["diagnostics"]["fit_observed_median"],
                    material_shift=result["diagnostics"]["absolute_median_shift_over_20_percent"],
                ),
                calibration=Calibration(
                    count=band["calibration_count"], tuning_last_target=chosen["cohorts"]["tuning"]["last_target"],
                    first_origin=chosen["cohorts"]["calibration"]["first_origin"],
                    last_target=chosen["cohorts"]["calibration"]["last_target"],
                    nominal_coverage=band["nominal_level"], radius=band["radius"],
                    independent_coverage=independent.get("empirical_coverage"),
                    independent_count=independent.get("count", 0), mean_width=independent.get("mean_width"),
                ),
            ))
    finally:
        repo.close()
    return RegistryDocument(models=models)


def stage_review(registry_path: Path, registry_sha256: str, snapshot: Path, approval: dict) -> RegistryDocument:
    stored = ForecastRegistry.load(Settings(
        market_forecast_registry_path=registry_path.resolve(), market_forecast_registry_sha256=registry_sha256,
        _env_file=None,
    ))
    if stored.status != "loaded":
        raise DataError("The research registry failed verification.")
    fields = dict(approval)
    model_id = fields.pop("model_id")
    entry = next((model for model in stored.models.values() if model.model_id == model_id), None)
    if entry is None or entry.model_name not in {"last_observed", "trailing_mean_7"}:
        raise DataError("The requested model has no approved safe inference format.")
    artifact = SafePointArtifact(
        model_id=entry.model_id, series_id=entry.series.series_id, dataset_version=entry.dataset_version,
        horizon_days=entry.horizon_days, method=entry.model_name,
    )
    review = ReleaseReview(**fields, artifact=artifact, artifact_sha256=artifact_digest(artifact))
    revised = entry.model_copy(update={"release": review})
    stored.models[(entry.series.series_id, entry.horizon_days)] = revised
    repo = MarketRepository(Settings(
        environment="production", cors_origins=("https://review.example.test",), _env_file=None,
        market_snapshot_path=snapshot.resolve(), market_snapshot_sha256=review.snapshot_sha256,
    ))
    try:
        result = ForecastService(stored, repo).get(entry.series.series_id, entry.horizon_days)
        if not isinstance(result, AvailableForecast):
            keys = ", ".join(reason.key for reason in result.reasons)
            raise DataError(f"Release evidence did not pass review checks. {keys}")
        if review.interval_approved and not isinstance(result.interval, AvailableInterval):
            raise DataError("The requested interval approval did not pass review checks.")
    finally:
        repo.close()
    return RegistryDocument(models=list(stored.models.values()))


def write_document(document: RegistryDocument, path: Path, *, replace: bool = False) -> str:
    encoded = stable_json(document.model_dump(mode="json"))
    path.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".forecast-registry-", dir=path.parent) as temp:
        staged = Path(temp) / "registry.json"
        with staged.open("wb") as output:
            output.write(encoded)
            output.flush()
            os.fsync(output.fileno())
        if replace:
            staged.replace(path)
        else:
            try:
                os.link(staged, path)
            except FileExistsError:
                if path.is_symlink() or path.read_bytes() != encoded:
                    raise DataError("Use a new registry path or explicitly replace a reviewed file.") from None
    return hashlib.sha256(encoded).hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    extract = sub.add_parser("export")
    extract.add_argument("--run", type=Path, required=True)
    stage = sub.add_parser("stage-release")
    stage.add_argument("--registry", type=Path, required=True)
    stage.add_argument("--registry-sha256", required=True)
    stage.add_argument("--approval", type=Path, required=True)
    stage.add_argument("--replace", action="store_true")
    for command in extract, stage:
        command.add_argument("--snapshot", type=Path, required=True)
        command.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.command == "export":
            document = export_models(args.run, args.snapshot)
        else:
            document = stage_review(args.registry, args.registry_sha256, args.snapshot,
                                    json.loads(args.approval.read_bytes()))
        sha = write_document(document, args.output, replace=getattr(args, "replace", False))
        print(stable_json({"registry_sha256": sha, "models": len(document.models),
                           "reviewed": sum(model.release is not None for model in document.models)}).decode(), end="")
        return 0
    except DataError as error:
        print(error, file=sys.stderr)
    except (OSError, ValueError, KeyError, TypeError, ValidationError, sqlite3.Error):
        print("The local registry, evaluation, or review evidence could not be verified.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
