"""Validate attributable source rows consistently across ingestion and live reads."""

import json
import math
import re
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict

SourceId = Literal["ogd_daily", "agmarknet_export"]
INDIA = ZoneInfo("Asia/Kolkata")
ObservationSourceId = Literal["ogd_daily", "agmarknet_export", "legacy_csv", "ceda_api", "khandelwal_v134"]
_NUMBER = re.compile(r"[+-]?(?:[0-9]{1,15}|[0-9]{1,3}(?:,[0-9]{3}){1,4})(?:\.[0-9]{1,8})?")
_MISSING = {"", "na", "n/a", "nan", "null", "-", "--", "not reported", "not available"}

# Map documented fields and the labels used by downloadable mandi reports.
_ALIASES = {
    "observation_date": ("arrivaldate", "pricedate", "reporteddate", "date"),
    "state": ("state", "statename"),
    "district": ("district", "districtname"),
    "market": ("market", "marketname", "apmc", "apmcs", "apmcname", "mandi", "mandiname"),
    "market_id": ("marketid", "marketcode", "apmcid", "apmccode"),
    "commodity": ("commodity", "commodityname"),
    "variety": ("variety", "varietyname"),
    "grade": ("grade", "gradename"),
    "min_price": ("minprice", "minimumprice", "minpricersquintal", "minpricersperquintal"),
    "max_price": ("maxprice", "maximumprice", "maxpricersquintal", "maxpricersperquintal"),
    "modal_price": ("modalprice", "modalpricersquintal", "modalpricersperquintal"),
    "currency": ("currency", "pricecurrency"),
    "price_unit": ("priceunit", "unitofprice", "priceuom"),
    "arrival_quantity": ("arrivalquantity", "arrivals", "commodityarrivals", "quantityarrivals"),
    "arrival_unit": ("arrivalunit", "arrivalsunit", "arrivaluom"),
}
_FIELDS = {alias: field for field, aliases in _ALIASES.items() for alias in aliases}
_PRICE_FIELDS = ("min_price", "modal_price", "max_price")
_PRICE_HEADING = re.compile(
    r"((?:min(?:imum)?|modal|max(?:imum)?)price)(?:rs|inr)(?:per)?(quintal|qtl|100kg|kg|tonne|mt|number|piece)"
)
_HEADER_UNITS = {"qtl": "quintal", "100kg": "quintal", "mt": "tonne", "piece": "number"}
REQUIRED_COLUMNS = {"observation_date", "state", "district", "market", "commodity", "modal_price"}
FILTER_FIELDS = ("state", "district", "market", "commodity", "variety", "grade")


class DataError(Exception):
    """Safe errors never include request URLs, provider bodies or input values."""


@dataclass(frozen=True)
class RowLocation:
    source_id: ObservationSourceId
    retrieved_at: datetime | None
    raw_file: str
    raw_row: int


class Observation(BaseModel):
    model_config = ConfigDict(frozen=True)

    observation_date: date
    state: str
    district: str
    market: str
    market_id: str | None
    commodity: str
    variety: str | None
    grade: str | None
    min_price: Decimal | None
    max_price: Decimal | None
    modal_price: Decimal
    currency: str
    price_unit: str | None
    arrival_quantity: Decimal | None
    arrival_unit: str | None
    source_id: ObservationSourceId
    retrieved_at: datetime | None
    raw_file: str
    raw_row: int


def name_key(value: str) -> str:
    return " ".join(value.casefold().split())


def _heading(name: str) -> tuple[str | None, str | None]:
    normalized = re.sub(r"[^a-z0-9]", "", name.lower().replace("₹", "rs"))
    if match := _PRICE_HEADING.fullmatch(normalized):
        price, unit = match.groups()
        return _FIELDS[price], _HEADER_UNITS.get(unit, unit)
    return _FIELDS.get(normalized), None


def export_price_unit(columns: list[str]) -> str | None:
    """Use a header-level unit only when all named price columns explicitly agree."""
    prices = headings({column: column for column in columns})
    units = {_heading(prices[field])[1] for field in _PRICE_FIELDS if field in prices}
    return next(iter(units)) if len(units) == 1 else None


def headings(row: dict) -> dict:
    fields = {}
    for name, value in row.items():
        field = _heading(name)[0] if isinstance(name, str) else None
        if field:
            if field in fields:
                raise DataError("Ambiguous observation fields.")
            fields[field] = value
    return fields


def _text(value) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str) or len(value) > 200 or any(ord(char) < 32 for char in value.strip()):
        raise DataError("Invalid text field.")
    return value.strip() if name_key(value) not in _MISSING else None


def _quantity(value, *, allow_zero: bool = False) -> Decimal | None:
    if value is None or (isinstance(value, str) and name_key(value) in _MISSING):
        return None
    text = str(value).strip()
    if not _NUMBER.fullmatch(text):
        raise DataError("Invalid numeric value.")
    number = Decimal(text.replace(",", ""))
    if number < 0 or (number == 0 and not allow_zero):
        raise DataError("Non-positive numeric value.")
    return number


def _date(value) -> date:
    text = _text(value)
    if text:
        for pattern in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d %b %Y", "%d-%b-%Y"):
            try:
                return datetime.strptime(text, pattern).date()
            except ValueError:
                continue
    raise DataError("Invalid observation date.")


def _unit(value, *, price: bool = False) -> str | None:
    text = _text(value)
    if text is None:
        return None
    key = re.sub(r"[^a-z0-9]", "", text.casefold())
    if price:
        key = re.sub(r"^(?:rs|inr)(?:per)?", "", key)
    return {
        "quintal": "quintal", "quintals": "quintal", "qtl": "quintal", "qtls": "quintal", "100kg": "quintal",
        "kg": "kg", "kilogram": "kg", "kilograms": "kg",
        "tonne": "tonne", "tonnes": "tonne", "mt": "tonne",
        "number": "number", "piece": "number", "pieces": "number",
    }.get(key, text)


def observe(row: dict, location: RowLocation, *, export_price_unit: str | None = None) -> Observation:
    fields = headings(row)
    identity = {key: _text(fields.get(key)) for key in (*FILTER_FIELDS, "market_id")}
    if not all(identity[key] for key in ("state", "district", "market", "commodity")):
        raise DataError("Missing market or commodity identity.")
    observed_date = _date(fields.get("observation_date"))
    try:
        minimum, modal, maximum = (_quantity(fields.get(key)) for key in ("min_price", "modal_price", "max_price"))
    except DataError:
        raise DataError("Invalid price value.") from None
    if modal is None:
        raise DataError("Missing modal price.")
    currency = _text(fields.get("currency"))
    if currency and currency.casefold().strip(".") not in {"inr", "rs", "rupee", "rupees", "₹"}:
        raise DataError("Unsupported currency.")
    price_unit = _unit(fields.get("price_unit"), price=True)
    if price_unit and export_price_unit and price_unit != export_price_unit:
        raise DataError("Price unit conflicts with the export.")
    header_units = {unit for name in row if isinstance(name, str) and (unit := _heading(name)[1])}
    reported_unit = price_unit or export_price_unit
    if len(header_units) > 1 or (reported_unit and header_units and header_units != {reported_unit}):
        raise DataError("Price units conflict across observation fields.")
    if (minimum is not None and minimum > modal) or (maximum is not None and maximum < modal):
        raise DataError("Inconsistent price order.")
    arrival_value = _quantity(fields.get("arrival_quantity"), allow_zero=True)
    return Observation(
        **identity, observation_date=observed_date, min_price=minimum, max_price=maximum,
        modal_price=modal, currency="INR", price_unit=reported_unit,
        arrival_quantity=arrival_value, arrival_unit=_unit(fields.get("arrival_unit")),
        source_id=location.source_id, retrieved_at=location.retrieved_at, raw_file=location.raw_file,
        raw_row=location.raw_row,
    )


def stable_json(value) -> bytes:
    def dates(item):
        if isinstance(item, (date, datetime)):
            return item.isoformat()
        raise TypeError("Expected JSON data.")

    return (json.dumps(value, sort_keys=True, ensure_ascii=False, default=dates) + "\n").encode("utf-8")


_PRIVATE_VALUE = re.compile(
    r"https?://|-----BEGIN .+PRIVATE KEY-----|\bBearer\s+[\w.-]+|"
    r"\b(?:api[-_ ]?key|access[-_ ]?token|password)\s*[:=]|\beyJ[\w-]+\.[\w-]+\.[\w-]+", re.IGNORECASE
)


@dataclass(frozen=True)
class Record:
    file: str
    number: int
    labels: dict
    observation: Observation | None
    currency: str | None
    issue: str | None
    provider_commodity_id: str | None = None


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
