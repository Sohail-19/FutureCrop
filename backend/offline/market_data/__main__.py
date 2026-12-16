"""Run with python -m offline.market_data from backend/."""

import argparse
import asyncio
import json
import sqlite3
import sys
from datetime import date, datetime
from pathlib import Path

from pydantic import SecretStr, ValidationError
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.modules.market.observations import FILTER_FIELDS, DataError

from .archive import DEFAULT_OUTPUT, REPORT_URLS, acquire_daily, import_export, verify_bundle
from .ceda import ceda_input
from .inputs import bundle_input, daily_archive_inputs, legacy_input
from .read_model import DEFAULT_STORE, build_snapshot, snapshot_summary
from .research import research_input


class Credentials(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="FUTURECROP_", env_file=".env", extra="ignore", hide_input_in_errors=True)

    ogd_api_key: SecretStr = SecretStr("")


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(description="Acquire attributable mandi prices in a local, checksum-verified bundle.")
    sub = root.add_subparsers(dest="command", required=True)
    daily = sub.add_parser("daily", help="Fetch the official OGD daily-price resource.")
    daily.add_argument("--page-size", type=int, default=250)
    daily.add_argument("--max-pages", type=int, default=20)
    daily.add_argument("--sample", action="store_true", help="Retain just the first page and mark the bundle incomplete.")
    export = sub.add_parser("import-export", help="Archive a manually obtained official AGMARKNET CSV.")
    export.add_argument("file", type=Path)
    export.add_argument("--report-url", choices=sorted(REPORT_URLS), required=True)
    export.add_argument("--from-date", type=date.fromisoformat, required=True)
    export.add_argument("--to-date", type=date.fromisoformat, required=True)
    export.add_argument("--retrieved-at", type=datetime.fromisoformat, required=True)
    check = sub.add_parser("verify", help="Verify a bundle and display its coverage summary.")
    check.add_argument("bundle", type=Path)
    build = sub.add_parser("build", help="Build a read-only market database from local source files.")
    build.add_argument("--bundle", type=Path, action="append", default=[])
    build.add_argument("--daily-archive", type=Path, help="Replay completed Data.gov.in bundles in this directory.")
    build.add_argument("--legacy-csv", type=Path)
    build.add_argument("--ceda-capture", type=Path, action="append", default=[])
    build.add_argument("--research-capture", type=Path, action="append", default=[])
    build.add_argument("--output", type=Path, default=DEFAULT_STORE)
    build.add_argument("--built-at", type=datetime.fromisoformat)
    for command in (daily, export):
        for field in FILTER_FIELDS:
            command.add_argument("--" + field)
        command.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    return root


def report(path: Path, reused: bool | None = None) -> None:
    manifest = verify_bundle(path)
    try:
        quality = json.loads((path / "quality.json").read_bytes())
        series_count = len(quality.pop("series"))
        candidates_count = len(quality.pop("candidate_series"))
    except (ValueError, OSError, KeyError, TypeError):
        raise DataError("Bundle lacks valid coverage statistics.") from None
    result = {"bundle": str(path), "source": manifest.source_id, "source_url": manifest.source_url,
              "complete": manifest.complete, "provider_total": manifest.provider_total,
              "retrieved_at": manifest.retrieved_at.isoformat(),
              "http_status": manifest.captures[0].http_status,
              "series_count": series_count, "candidate_count": candidates_count, **quality}
    if reused is not None:
        result["reused"] = reused
    print(json.dumps(result, ensure_ascii=False, indent=2))


def main() -> int:
    args = parser().parse_args()
    try:
        if args.command == "verify":
            report(args.bundle)
            return 0
        if args.command == "build":
            inputs = [bundle_input(path) for path in args.bundle]
            if args.daily_archive:
                inputs.extend(daily_archive_inputs(args.daily_archive))
            inputs.extend(ceda_input(path) for path in args.ceda_capture)
            inputs.extend(research_input(path) for path in args.research_capture)
            if args.legacy_csv:
                inputs.append(legacy_input(args.legacy_csv))
            path, reused = build_snapshot(inputs, args.output, built_at=args.built_at)
            print(json.dumps({**snapshot_summary(path), "reused": reused}, ensure_ascii=False, indent=2))
            return 0
        filters = {field: getattr(args, field) for field in FILTER_FIELDS if getattr(args, field) is not None}
        if args.command == "daily":
            path, reused = asyncio.run(acquire_daily(
                args.output, Credentials().ogd_api_key.get_secret_value(), filters,
                page_size=args.page_size, max_pages=args.max_pages, sample=args.sample,
            ))
        else:
            path, reused = import_export(args.output, args.file, report_url=args.report_url,
                                         first=args.from_date, last=args.to_date, retrieved_at=args.retrieved_at,
                                         filters=filters)
        report(path, reused)
        return 0
    except DataError as error:
        print(error, file=sys.stderr)
    except (OSError, ValidationError, ValueError, KeyError, TypeError, sqlite3.Error):
        print("Could not read or verify the local market data inputs or outputs.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
