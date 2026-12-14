"""Import an authorized CEDA market-level API capture, using the published v1 response schema."""

import hashlib
import json
from dataclasses import replace
from datetime import date, datetime
from pathlib import Path
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

from .archive import INDIA, MAX_EXPORT_BYTES, MAX_EXPORT_ROWS
from .inputs import Record, Source, normalize_record
from .records import DataError, RowLocation

CEDA_URL = "https://ceda.ashoka.edu.in/agmarknet"
CEDA_TERMS = "https://ceda.ashoka.edu.in/api-terms-conditions/"
CEDA_CONTRACT = "https://api.ceda.ashoka.edu.in/documentation/"
CedaId = Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]


class CaptureScope(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)

    commodity_id: CedaId
    state_id: CedaId
    district_id: CedaId
    from_date: date
    to_date: date
    retrieved_at: datetime


def _response(path: Path, name: str, files: list):
    file = path / name
    if file.is_symlink() or not file.is_file() or file.stat().st_size > MAX_EXPORT_BYTES:
        raise DataError("CEDA capture file is missing or exceeds the byte limit.")
    with file.open("rb") as handle:
        body = handle.read(MAX_EXPORT_BYTES + 1)
    if len(body) > MAX_EXPORT_BYTES:
        raise DataError("CEDA capture file exceeds the byte limit.")
    files.append({"name": name, "bytes": len(body), "sha256": hashlib.sha256(body).hexdigest()})
    return json.loads(body)


def _items(body, key: str):
    rows = body.get(key) if isinstance(body, dict) else None
    if (not isinstance(rows, list) or not rows or len(rows) > MAX_EXPORT_ROWS
            or any(not isinstance(row, dict) for row in rows)):
        raise DataError("CEDA capture does not contain the expected bounded response list.")
    return rows


def _id(value) -> bool:
    return type(value) is int and 0 < value <= 2_147_483_647


def _one_name(rows, id_field, code, name_field):
    matching = [row.get(name_field) for row in rows if _id(row.get(id_field)) and row[id_field] == code]
    if len(matching) != 1 or not isinstance(matching[0], str) or not matching[0].strip():
        raise DataError("CEDA capture lacks a unique identifier and label for the requested scope.")
    return matching[0]


def ceda_input(path: Path):
    files = []
    scope = CaptureScope.model_validate(_response(path, "capture.json", files))
    if (scope.retrieved_at.utcoffset() is None or scope.from_date > scope.to_date
            or (scope.to_date - scope.from_date).days > 5 * 366
            or scope.to_date > scope.retrieved_at.astimezone(INDIA).date()):
        raise DataError("CEDA capture requires a bounded date range and timezone-aware retrieval time.")
    commodities = _items(_response(path, "commodities.json", files), "commodities")
    geographies = _items(_response(path, "geographies.json", files), "geographies")
    markets = _items(_response(path, "markets.json", files), "data")
    prices = _items(_response(path, "prices.json", files), "data")
    commodity = _one_name(commodities, "id", scope.commodity_id, "name")
    state = _one_name(geographies, "state_id", scope.state_id, "state_name")
    geography = next(row for row in geographies if _id(row.get("state_id")) and row["state_id"] == scope.state_id)
    district = _one_name(_items(geography, "districts"), "district_id", scope.district_id, "district_name")
    market_names = {}
    for row in markets:
        market_id = row.get("market_id")
        name = row.get("market_name")
        if (not _id(market_id) or market_id in market_names or not isinstance(name, str) or not name.strip()
                or not _in_scope(row, scope)):
            raise DataError("CEDA market identifiers are invalid, ambiguous, or outside the selected district.")
        market_names[market_id] = name

    source = Source(
        "ceda_api", "ceda_market_min_modal_max", CEDA_URL, CEDA_TERMS,
        "CEDA Agri Market Data (CEDA-AMD), 2000-2023; Centre for Economic Data & Analysis, Ashoka University",
        "noncommercial_under_terms", "noncommercial_with_visual_logo_text_credit_and_verified_units",
        "confirm_standalone_redistribution", "hold_measurement_and_series_review", "confirm_model_publication",
        {**scope.model_dump(mode="json"), "files": files, "contract": CEDA_CONTRACT},
    )

    def records():
        for number, row in enumerate(prices, 1):
            market_id = row.get("market_id")
            if (not _in_scope(row, scope) or not _id(row.get("commodity_id"))
                    or row["commodity_id"] != scope.commodity_id or not _id(market_id) or market_id not in market_names):
                yield Record("prices.json", number, {}, None, None, "CEDA price record outside the resolved market scope.")
                continue
            item = normalize_record(
                {"date": row.get("date"), "state": state, "district": district, "market": market_names[market_id],
                 "market_id": str(market_id), "commodity": commodity,
                 "min_price": row.get("min_price"), "modal_price": row.get("modal_price"), "max_price": row.get("max_price")},
                RowLocation("ceda_api", scope.retrieved_at, "prices.json", number),
                first=scope.from_date, last=scope.to_date,
            )
            # The published response does not report variety, grade, currency or price unit.
            # Geography and commodity IDs come from verified lookups within this capture.
            original = {**item.labels, "commodity_id": scope.commodity_id,
                        "census_state_id": scope.state_id, "census_district_id": scope.district_id}
            yield replace(item, labels=original, provider_commodity_id=str(scope.commodity_id))

    return source, records()


def _in_scope(row: dict, scope: CaptureScope) -> bool:
    return (_id(row.get("census_state_id")) and row["census_state_id"] == scope.state_id
            and _id(row.get("census_district_id")) and row["census_district_id"] == scope.district_id)
