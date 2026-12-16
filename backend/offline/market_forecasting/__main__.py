"""Assess, prepare or baseline a single versioned historical mandi series locally."""

import argparse
import errno
import hashlib
import json
import sqlite3
import sys
from dataclasses import asdict
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

import pandas as pd

from app.modules.market.observations import DataError, stable_json
from offline.market_data.read_model import DEFAULT_STORE

from .chronology import HORIZONS, FeatureConfig, spaced_evaluation
from .dataset import HistoricalDataset, load_dataset
from .evaluation import baseline_predictions, daily_naive_scale, point_metrics
from .readiness import assess_readiness


def _options() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(description=__doc__)
    sub = root.add_subparsers(dest="command", required=True)
    readiness = sub.add_parser("readiness", help="Audit recent data, reporting gaps and point-in-time eligibility.")
    readiness.add_argument("--snapshot", type=Path, required=True)
    readiness.add_argument("--series-id", action="append", required=True)
    readiness.add_argument("--as-of", type=date.fromisoformat, required=True, help="Forecast origin date in India.")
    for task in ("assess", "prepare", "baseline"):
        parser = sub.add_parser(task)
        parser.add_argument("--snapshot", type=Path, required=True)
        parser.add_argument("--series-id", required=True)
        parser.add_argument("--calendar-lags", type=int, nargs="+")
        parser.add_argument("--report-lags", type=int, nargs="+")
        parser.add_argument("--rolling-windows", type=int, nargs="+")
        parser.add_argument("--rolling-min-fraction", type=float)
        parser.add_argument("--no-arrivals", action="store_true")
        if task in {"prepare", "baseline"}:
            parser.add_argument("--horizon", type=int, choices=HORIZONS, required=True)
        if task == "prepare":
            parser.add_argument("--output", type=Path, default=DEFAULT_STORE / "forecast_datasets")
    return root


def _eligible(dataset: HistoricalDataset, horizon: int) -> None:
    decision = next(item for item in dataset.report["horizons"] if item["calendar_days_ahead"] == horizon)
    if not decision["forecasting_evaluation_eligible"]:
        raise DataError("Selected horizon is ineligible. Run assess for source, unit and chronology blockers.")


def _digest(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def prepare(dataset: HistoricalDataset, horizon: int, output: Path) -> tuple[Path, bool]:
    _eligible(dataset, horizon)
    names = ("observations.csv", "features.csv", "targets.csv")
    output.mkdir(parents=True, exist_ok=True)
    destination = output / f"{dataset.report['dataset_version']}-{horizon}d"
    if not destination.exists():
        with TemporaryDirectory(prefix=".preparing-", dir=output) as temp:
            staged = Path(temp)
            dataset.observations.to_csv(staged / names[0], date_format="%Y-%m-%d", lineterminator="\n")
            dataset.features.to_csv(staged / names[1], date_format="%Y-%m-%d", lineterminator="\n")
            splits = dataset.splits[horizon]
            targets = pd.concat([rows.assign(split=name, evaluation_origin=(
                rows.index.isin(spaced_evaluation(rows, horizon).index) if name != "train" else False
            )) for name, rows in splits.items()])
            targets.to_csv(staged / names[2], date_format="%Y-%m-%d", lineterminator="\n")
            manifest = {**dataset.report, "prepared_horizon": horizon,
                        "checksums": {name: _digest(staged / name) for name in names}}
            (staged / "manifest.json").write_bytes(stable_json(manifest))
            try:
                staged.rename(destination)
                return destination, False
            except OSError as error:
                if error.errno not in {errno.EEXIST, errno.ENOTEMPTY}:
                    raise
    manifest = json.loads((destination / "manifest.json").read_bytes())
    expected = json.loads(stable_json({**dataset.report, "prepared_horizon": horizon}))
    checksums = manifest.pop("checksums", None)
    if (manifest != expected or checksums != {name: _digest(destination / name) for name in names}):
        raise DataError("An existing forecasting dataset failed checksum or manifest verification.")
    return destination, True


def baseline(dataset: HistoricalDataset, horizon: int) -> dict:
    _eligible(dataset, horizon)
    train = dataset.splits[horizon]["train"]
    origins = spaced_evaluation(dataset.splits[horizon]["validation"], horizon)
    observed = dataset.calendar["modal_price"]
    scale = daily_naive_scale(observed.loc[:train["target_date"].iloc[-1]])
    actual = origins.set_index("target_date")["actual"]
    estimates = baseline_predictions(observed, origins, dataset.features, seasonal=dataset.report["eligibility"]["seasonal_analysis"])
    return {
        "dataset_version": dataset.report["dataset_version"], "calendar_days_ahead": horizon,
        "partition": "validation", "first_target": actual.index[0].date(), "last_target": actual.index[-1].date(),
        "metrics": {name: asdict(point_metrics(actual, predicted, train_scale=scale)) for name, predicted in estimates.items()},
        "unavailable_baselines": sorted({"last_observed", "rolling_mean_7d", "seasonal_naive"} - estimates.keys()),
    }


def main() -> int:
    args = _options().parse_args()
    try:
        if args.command == "readiness":
            print(stable_json(assess_readiness(args.snapshot, args.series_id, args.as_of)).decode(), end="")
            return 0
        return _historical_command(args)
    except DataError as error:
        print(error, file=sys.stderr)
    except (OSError, sqlite3.Error, ValueError, KeyError, TypeError):
        print("The local forecasting dataset could not be read or verified.", file=sys.stderr)
    return 1


def _historical_command(args: argparse.Namespace) -> int:
    overrides = {name: tuple(values) for name in ("calendar_lags", "report_lags", "rolling_windows")
                 if (values := getattr(args, name)) is not None}
    if args.rolling_min_fraction is not None:
        overrides["rolling_min_fraction"] = args.rolling_min_fraction
    config = FeatureConfig(include_arrivals=not args.no_arrivals, **overrides)
    dataset = load_dataset(args.snapshot, args.series_id, config)
    if args.command == "assess":
        result = dataset.report
    elif args.command == "prepare":
        directory, reused = prepare(dataset, args.horizon, args.output)
        result = {"dataset_version": dataset.report["dataset_version"], "output": str(directory), "reused": reused}
    else:
        result = baseline(dataset, args.horizon)
    print(stable_json(result).decode(), end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
