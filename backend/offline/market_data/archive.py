"""Content-addressed local bundles, integrity checks, and supported CSV export imports."""

import csv
import errno
import hashlib
import io
import re
from contextlib import aclosing
from datetime import date, datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Annotated, Literal

from pydantic import BaseModel, Field, ValidationError


from app.modules.market.observations import (
    INDIA, REQUIRED_COLUMNS, DataError, RowLocation, SourceId, export_price_unit, headings, name_key, observe,
)
from app.modules.market.observations import stable_json as _json
from app.modules.market.provider import GODL, OGD_CONTRACT, OGD_ENDPOINT, OGD_RESOURCE, OGD_SOURCE, api_filters
from app.modules.market.sources import AGMARKNET_POLICY, REPORT_URLS

from .provider import MAX_PAGES, daily_pages
from .records import Coverage


DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / "market_data_raw"
MAX_EXPORT_BYTES = 32 * 1024 * 1024
MAX_EXPORT_ROWS = 100_000
MAX_MANIFEST_BYTES = 256 * 1024
EXPORT_PRICE_HEADER_POLICY = "shared_explicit_price_headers_v2"
ARTIFACT_NAMES = re.compile(r"(?:raw-[0-9]{4}\.(?:json|csv)|observations\.jsonl|quality\.json)")
PUBLISHER = "Directorate of Marketing and Inspection (DMI), Department of Agriculture and Farmers Welfare, Government of India"


class FileDigest(BaseModel):
    name: str
    bytes: Annotated[int, Field(strict=True, ge=0)]
    sha256: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]


class Capture(FileDigest):
    retrieved_at: datetime
    rows: Annotated[int, Field(strict=True, ge=0)]
    http_status: Literal[200] | None


class Manifest(BaseModel):
    version: Literal[1]
    batch_id: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
    source_id: SourceId
    publisher: str
    source_url: str
    endpoint: str | None
    contract_url: str | None
    resource_id: str | None
    license_name: str | None
    license_url: str | None
    license_status: Literal["declared_by_resource", "export_terms_need_review"]
    parameters: dict
    complete: bool
    provider_total: int | None
    retrieved_at: datetime
    captures: Annotated[list[Capture], Field(min_length=1, max_length=MAX_PAGES)]
    artifacts: Annotated[list[FileDigest], Field(min_length=2, max_length=2)]


def _digest(path: Path) -> FileDigest:
    with path.open("rb") as handle:
        return FileDigest(name=path.name, bytes=path.stat().st_size, sha256=hashlib.file_digest(handle, "sha256").hexdigest())


def _batch_id(source: SourceId, source_url: str, parameters: dict, captures: list[Capture]) -> str:
    identity = {"version": 1, "source": source, "url": source_url, "parameters": parameters,
                "captures": [capture.sha256 for capture in captures]}
    return hashlib.sha256(_json(identity)).hexdigest()


def verify_bundle(path: Path) -> Manifest:
    try:
        manifest_path = path / "manifest.json"
        if manifest_path.is_symlink() or not manifest_path.is_file() or manifest_path.stat().st_size > MAX_MANIFEST_BYTES:
            raise DataError("Bundle manifest is missing or invalid.")
        manifest = Manifest.model_validate_json(manifest_path.read_bytes())
        if (manifest.batch_id != _batch_id(manifest.source_id, manifest.source_url, manifest.parameters, manifest.captures)
                or [entry.name for entry in manifest.artifacts] != ["observations.jsonl", "quality.json"]):
            raise DataError("Bundle identity or artifact list is invalid.")
        expected_suffix = "json" if manifest.source_id == "ogd_daily" else "csv"
        if [capture.name for capture in manifest.captures] != [
            f"raw-{index:04}.{expected_suffix}" for index in range(1, len(manifest.captures) + 1)
        ]:
            raise DataError("Bundle capture list is invalid.")
        stamps = [capture.retrieved_at for capture in manifest.captures]
        if (any(stamp.utcoffset() is None for stamp in stamps) or stamps != sorted(stamps)
                or manifest.retrieved_at.utcoffset() is None or manifest.retrieved_at != stamps[0]
                or any(capture.http_status != (200 if manifest.source_id == "ogd_daily" else None)
                       for capture in manifest.captures)):
            raise DataError("Bundle acquisition timestamps or HTTP status are invalid.")
        for entry in (*manifest.captures, *manifest.artifacts):
            if not ARTIFACT_NAMES.fullmatch(entry.name):
                raise DataError("Bundle artifact path is invalid.")
            artifact = path / entry.name
            if (artifact.is_symlink() or not artifact.is_file() or artifact.stat().st_size != entry.bytes
                    or _digest(artifact).sha256 != entry.sha256):
                raise DataError("Bundle checksum or file length does not match.")
        return manifest
    except (OSError, ValidationError, ValueError):
        raise DataError("Could not read a valid acquisition bundle.") from None


def _capture(staging: Path, suffix: str, body: bytes, rows: int, stamp: datetime, index: int,
             http_status: Literal[200] | None = None) -> Capture:
    path = staging / f"raw-{index:04}.{suffix}"
    path.write_bytes(body)
    return Capture(**_digest(path).model_dump(), retrieved_at=stamp, rows=rows, http_status=http_status)


def _observations(handle, data, capture: Capture, source: SourceId, coverage: Coverage, *, filters: dict[str, str],
                  price_unit: str | None = None, date_range: tuple[date, date] | None = None) -> None:
    for index, row in enumerate(data, start=1):
        try:
            item = observe(row, RowLocation(source, capture.retrieved_at, capture.name, index), export_price_unit=price_unit)
            if date_range and not date_range[0] <= item.observation_date <= date_range[1]:
                raise DataError("Observation date outside the requested export range.")
            if source == "ogd_daily" and item.observation_date > capture.retrieved_at.astimezone(INDIA).date():
                raise DataError("Observation date later than retrieval in India.")
            if any(not getattr(item, field) or name_key(getattr(item, field)) != name_key(value) for field, value in filters.items()):
                raise DataError("Observation outside the requested filters.")
        except DataError as error:
            coverage.rejected[str(error)] += 1
            continue
        coverage.add(item)
        handle.write(item.model_dump_json() + "\n")


def _finish(output: Path, staging: Path, source: SourceId, source_url: str, parameters: dict, captures: list[Capture],
            coverage: Coverage, *, complete: bool, provider_total: int | None = None) -> tuple[Path, bool]:
    raw_bytes = sum(capture.bytes for capture in captures)
    (staging / "quality.json").write_bytes(_json({"raw_bytes": raw_bytes, **coverage.summary()}))
    batch_id = _batch_id(source, source_url, parameters, captures)
    ogd = source == "ogd_daily"
    manifest = Manifest(
        version=1, batch_id=batch_id, source_id=source, publisher=PUBLISHER, source_url=source_url,
        endpoint=OGD_ENDPOINT if ogd else None, resource_id=OGD_RESOURCE if ogd else None,
        contract_url=OGD_CONTRACT if ogd else None, license_name="Government Open Data License - India" if ogd else "AGMARKNET website copyright policy",
        license_url=GODL if ogd else AGMARKNET_POLICY, license_status="declared_by_resource" if ogd else "export_terms_need_review",
        parameters=parameters, complete=complete, provider_total=provider_total,
        retrieved_at=captures[0].retrieved_at, captures=captures,
        artifacts=[_digest(staging / name) for name in ("observations.jsonl", "quality.json")],
    )
    (staging / "manifest.json").write_bytes(_json(manifest.model_dump(mode="json")))
    destination = output / batch_id
    if not destination.exists():
        try:
            staging.rename(destination)
            return destination, False
        except OSError as error:
            if error.errno not in {errno.EEXIST, errno.ENOTEMPTY}:
                raise
    if verify_bundle(destination).batch_id != batch_id:
        raise DataError("Existing bundle does not match this acquisition.")
    return destination, True


async def acquire_daily(output: Path, key: str, filters: dict[str, str], *, page_size: int, max_pages: int, sample: bool,
                        **transport_options) -> tuple[Path, bool]:
    params = {"format": "json", "first_offset": 0, "page_size": page_size, "max_pages": max_pages,
              "sample": sample, "filters": api_filters(filters)}
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".receiving-", dir=output) as temp:
        staging = Path(temp)
        captures = []
        coverage = Coverage()
        async with aclosing(daily_pages(key, filters, page_size=page_size, max_pages=max_pages, sample=sample,
                                        **transport_options)) as pages:
            with (staging / "observations.jsonl").open("w", encoding="utf-8", newline="\n") as handle:
                async for body, rows, stamp, total in pages:
                    capture = _capture(staging, "json", body, len(rows), stamp, len(captures) + 1, 200)
                    captures.append(capture)
                    _observations(handle, rows, capture, "ogd_daily", coverage, filters=filters)
        return _finish(output, staging, "ogd_daily", OGD_SOURCE, params, captures, coverage, complete=not sample,
                       provider_total=total)


def _read_export(path: Path):
    if path.suffix.lower() != ".csv" or not path.is_file() or path.stat().st_size > MAX_EXPORT_BYTES:
        raise DataError("Select an official CSV export within the file size limit.")
    with path.open("rb") as handle:
        body = handle.read(MAX_EXPORT_BYTES + 1)
    if len(body) > MAX_EXPORT_BYTES:
        raise DataError("Export exceeds the file size limit.")
    try:
        reader = csv.DictReader(io.StringIO(body.decode("utf-8-sig"), newline=""), strict=True)
        headers = reader.fieldnames or []
        if (len(headers) > 60 or len(set(headers)) != len(headers)
                or not REQUIRED_COLUMNS.issubset(headings(dict.fromkeys(headers)))):
            raise DataError("CSV is missing the official observation columns or has ambiguous columns.")
        return body, reader, export_price_unit(headers)
    except (UnicodeError, csv.Error):
        raise DataError("Export is not a valid UTF-8 CSV file.") from None


def import_export(output: Path, path: Path, *, report_url: str, first: date, last: date, retrieved_at: datetime,
                  filters: dict[str, str]) -> tuple[Path, bool]:
    if report_url not in REPORT_URLS or first > last or retrieved_at.utcoffset() is None:
        raise DataError("Provide a supported official report, ordered dates, and a timezone-aware retrieval timestamp.")
    if last > retrieved_at.astimezone(INDIA).date():
        raise DataError("The requested report range ends after its retrieval date in India.")
    api_filters(filters)
    body, reader, price_unit = _read_export(path)
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".receiving-", dir=output) as temp:
        staging = Path(temp)
        coverage = Coverage()
        capture = _capture(staging, "csv", body, 0, retrieved_at.astimezone(timezone.utc), 1)

        def rows():
            try:
                for number, row in enumerate(reader, start=1):
                    if number > MAX_EXPORT_ROWS:
                        raise DataError("Export exceeds the row limit.")
                    if None in row or any(value is None for value in row.values()):
                        raise DataError("CSV rows do not match the export header.")
                    yield row
            except csv.Error:
                raise DataError("Invalid CSV row structure.") from None

        with (staging / "observations.jsonl").open("w", encoding="utf-8", newline="\n") as handle:
            _observations(handle, rows(), capture, "agmarknet_export", coverage, filters=filters,
                          date_range=(first, last), price_unit=price_unit)
        actual_rows = coverage.observations + sum(coverage.rejected.values())
        if not actual_rows or not coverage.observations:
            raise DataError("CSV export contains no validated observations for the supplied report.")
        capture = capture.model_copy(update={"rows": actual_rows})
        params = {"format": "csv", "report_from": first.isoformat(), "report_to": last.isoformat(), "filters": filters,
                  "price_header_policy": EXPORT_PRICE_HEADER_POLICY}
        return _finish(output, staging, "agmarknet_export", report_url, params, [capture], coverage, complete=False)
