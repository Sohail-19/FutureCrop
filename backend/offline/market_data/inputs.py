"""Replay attributable source files, retaining rejected rows and original observation fields."""

import csv
import hashlib
import math
import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from .archive import AGMARKNET_POLICY, INDIA, REPORT_URLS, _json, _read_export, verify_bundle
from .provider import GODL, MAX_PAGE_BYTES, MAX_PAGE_SIZE, OGD_RESOURCE, OGD_SOURCE, api_filters, page_records
from .records import FILTER_FIELDS, DataError, Observation, RowLocation, headings, name_key, observe

LEGACY_SHA256 = "6cb065ec7df3a08c10d4267827d88b02753ddc26654ffd51531349f38d6a43c3"
DMI_PRICE = "dmi_reported_wholesale_min_modal_max"
DMI_ATTRIBUTION = "Directorate of Marketing and Inspection (DMI), Ministry of Agriculture and Farmers Welfare"
# Data values are copied only from recognized observation fields, never from arbitrary provider metadata.
LEGACY_HEADER = [
    "State", "District", "Market", "Commodity", "Variety", "Grade", "Arrival_Date",
    "Min Price", "Max Price", "Modal Price",
]
_PRIVATE_VALUE = re.compile(
    r"https?://|-----BEGIN .+PRIVATE KEY-----|\bBearer\s+[\w.-]+|"
    r"\b(?:api[-_ ]?key|access[-_ ]?token|password)\s*[:=]|\beyJ[\w-]+\.[\w-]+\.[\w-]+", re.IGNORECASE
)


@dataclass(frozen=True)
class Source:
    kind: str
    price_definition: str
    url: str | None
    terms: str | None
    attribution: str
    local_processing: str
    public_display: str
    redistribution: str
    model_training: str
    model_publication: str
    manifest: dict[str, Any]

    @property
    def id(self) -> str:
        return hashlib.sha256(_json(self.__dict__)).hexdigest()


@dataclass(frozen=True)
class Record:
    file: str
    number: int
    labels: dict
    observation: Observation | None
    currency: str | None
    issue: str | None
    provider_commodity_id: str | None = None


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


def normalize_record(row: dict, location: RowLocation, *, unit: str | None = None, currency: str | None = None,
                     first: date | None = None, last: date | None = None,
                     filters: dict[str, str] | None = None) -> Record:
    # Preserve only recognized scalar observation fields and their original headers. Keep the
    # archived file for byte-for-byte evidence, including unrecognized columns.
    original = {}
    try:
        private = False
        for key, value in row.items():
            if not headings({key: value}) or type(value) not in (str, int, float, type(None)):
                continue
            if isinstance(value, str) and _PRIVATE_VALUE.search(value):
                private = True
                continue
            original[key] = str(value) if type(value) is float and not math.isfinite(value) else value
        if private:
            raise DataError("Unexpected URL or credential-like observation field was removed.")
        observation = observe(row, location, export_price_unit=unit)
        observed = observation.observation_date
        if (first and observed < first) or (last and observed > last):
            raise DataError("Observation date outside the source range.")
        if any(not getattr(observation, field) or name_key(getattr(observation, field)) != name_key(value)
               for field, value in (filters or {}).items()):
            raise DataError("Observation outside the requested filters.")
        if headings(row).get("currency"):
            currency = observation.currency
        return Record(location.raw_file, location.raw_row, original, observation, currency, None)
    except DataError as error:
        return Record(location.raw_file, location.raw_row, original, None, currency, str(error))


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
    manifest = verify_bundle(path)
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
                   {"report_from": first.isoformat(), "report_to": last.isoformat()})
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
        "allowed", "godl_with_attribution_and_verified_units" if ogd else "review_export",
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
                                       unit=unit, currency="INR" if ogd or unit == "quintal" else None,
                                       first=first, last=last, filters=filters)
            if actual_count != capture.rows:
                raise DataError("Acquisition contains a different row count than its manifest.")
    return source, records()
