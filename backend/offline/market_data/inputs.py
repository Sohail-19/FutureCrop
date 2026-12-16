"""Replay attributable source files, retaining rejected rows and original observation fields."""

import csv
import hashlib
import re
from collections.abc import Iterable
from datetime import date
from pathlib import Path

from app.modules.market.observations import FILTER_FIELDS, INDIA, DataError, Record, RowLocation, normalize_record
from app.modules.market.provider import GODL, MAX_PAGE_BYTES, MAX_PAGE_SIZE, OGD_RESOURCE, OGD_SOURCE, api_filters, page_records
from app.modules.market.sources import AGMARKNET_POLICY, DMI_ATTRIBUTION, DMI_PRICE, OGD_DISPLAY_POLICY, REPORT_URLS, Source

from .archive import EXPORT_PRICE_HEADER_POLICY, Manifest, _read_export, verify_bundle

LEGACY_SHA256 = "6cb065ec7df3a08c10d4267827d88b02753ddc26654ffd51531349f38d6a43c3"
LEGACY_HEADER = [
    "State", "District", "Market", "Commodity", "Variety", "Grade", "Arrival_Date",
    "Min Price", "Max Price", "Modal Price",
]


def _report_rows(reader: csv.DictReader, max_rows: int = 100_000):
    try:
        for number, row in enumerate(reader, 1):
            if number > max_rows:
                raise DataError("Report exceeds the supported row limit.")
            if None in row or None in row.values():
                raise DataError("CSV row does not match its header.")
            yield number, row
    except csv.Error:
        raise DataError("Invalid CSV row structure.") from None


def legacy_input(path: Path) -> tuple[Source, Iterable[Record]]:
    body, reader, _ = _read_export(path)
    digest = hashlib.sha256(body).hexdigest()
    if digest != LEGACY_SHA256 or reader.fieldnames != LEGACY_HEADER:
        raise DataError("Legacy input must be the verified original CSV. Mixed or modified files are excluded.")
    source = Source(
        "legacy_csv", "legacy_reported_min_modal_max_definition_unverified", None, None,
        "Owner-retained original market CSV; publisher and original export unverified",
        "owner_authorized", "hold", "hold", "hold_measurements_and_source", "hold",
        {"files": [{"name": "Price_Agriculture_commodities_Week.csv", "bytes": len(body), "sha256": digest}],
         "retrieved_at": None, "verified_genuine_csv": True},
    )
    records = (
        normalize_record(row, RowLocation("legacy_csv", None,
                                          "Price_Agriculture_commodities_Week.csv", number),
                         first=date(2023, 7, 27), last=date(2023, 8, 2))
        for number, row in _report_rows(reader)
    )
    return source, records


def bundle_input(path: Path) -> tuple[Source, Iterable[Record]]:
    return _manifest_input(path, verify_bundle(path))


def daily_archive_inputs(directory: Path) -> Iterable[tuple[Source, Iterable[Record]]]:
    """Replay completed, verified acquisitions and ignore interrupted archive staging folders."""
    for path in sorted(directory.iterdir()):
        if not re.fullmatch(r"[a-f0-9]{64}", path.name):
            continue
        if path.is_symlink() or not path.is_dir():
            raise DataError("Invalid path for a completed acquisition bundle.")
        manifest = verify_bundle(path)
        if path.name != manifest.batch_id:
            raise DataError("Acquisition directory does not match its verified bundle ID.")
        if manifest.source_id == "ogd_daily":
            yield _manifest_input(path, manifest)


def _manifest_input(path: Path, manifest: Manifest) -> tuple[Source, Iterable[Record]]:
    ogd = manifest.source_id == "ogd_daily"
    if (manifest.retrieved_at.utcoffset() is None
            or any(capture.retrieved_at.utcoffset() is None for capture in manifest.captures)
            or (ogd and (manifest.source_url != OGD_SOURCE or manifest.resource_id != OGD_RESOURCE))
            or (not ogd and manifest.source_url not in REPORT_URLS)):
        raise DataError("Unsupported acquisition source.")
    # Keep only reconstructed safe manifest fields. Free-form filters and URLs supplied in raw
    # provider metadata are deliberately left in the original local bundle.
    params = manifest.parameters
    first = None if ogd else date.fromisoformat(params["report_from"])
    last = manifest.retrieved_at.astimezone(INDIA).date() if ogd else date.fromisoformat(params["report_to"])
    page_size = params.get("page_size")
    if ogd and (type(page_size) is not int or not 1 <= page_size <= MAX_PAGE_SIZE
                or any(capture.bytes > MAX_PAGE_BYTES for capture in manifest.captures)):
        raise DataError("OGD capture exceeds supported page limits.")
    safe_params = ({"page_size": page_size, "sample": not manifest.complete} if ogd else
                   {"report_from": first.isoformat(), "report_to": last.isoformat(),
                    "price_header_policy": EXPORT_PRICE_HEADER_POLICY})
    filters = {}
    supplied_filters = params.get("filters", {})
    if not isinstance(supplied_filters, dict):
        raise DataError("Acquisition filters are invalid.")
    for field in FILTER_FIELDS:
        key = f"filters[{field + '.keyword' if field == 'state' else field}]" if ogd else field
        value = supplied_filters.get(key)
        if value is not None:
            if not isinstance(value, str):
                raise DataError("Acquisition filters are invalid.")
            filters[field] = value
    api_filters(filters)
    source = Source(
        manifest.source_id, DMI_PRICE, OGD_SOURCE if ogd else manifest.source_url,
        GODL if ogd else AGMARKNET_POLICY, DMI_ATTRIBUTION,
        "allowed", OGD_DISPLAY_POLICY if ogd else "review_export",
        "godl_with_attribution" if ogd else "review_export",
        "godl_subject_to_measurement_review" if ogd else "review_export",
        "godl_subject_to_attribution_review" if ogd else "review_export",
        {"bundle_id": manifest.batch_id, "retrieved_at": manifest.retrieved_at.isoformat(),
         "files": [capture.model_dump(mode="json") for capture in manifest.captures],
         "parameters": safe_params, "complete": manifest.complete, "provider_total": manifest.provider_total},
    )

    def records():
        for index, capture in enumerate(manifest.captures):
            raw = path / capture.name
            if ogd:
                rows, _ = page_records(raw.read_bytes(), index * page_size, page_size)
                unit = None
            else:
                _, reader, unit = _read_export(raw)
                rows = (row for _, row in _report_rows(reader))
            actual_count = 0
            for number, row in enumerate(rows, 1):
                actual_count = number
                yield normalize_record(row, RowLocation(manifest.source_id, capture.retrieved_at, capture.name, number),
                                       unit=unit, currency="INR" if ogd or unit is not None else None,
                                       first=first, last=last, filters=filters)
            if actual_count != capture.rows:
                raise DataError("Acquisition contains a different row count than its manifest.")
    return source, records()
