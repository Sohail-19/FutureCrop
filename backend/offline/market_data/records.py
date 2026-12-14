"""Typed, attributable observations and coverage checks. Original files stay in the archive."""

import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict

SourceId = Literal["ogd_daily", "agmarknet_export"]
ObservationSourceId = Literal["ogd_daily", "agmarknet_export", "legacy_csv", "ceda_api"]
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
REQUIRED_COLUMNS = {"observation_date", "state", "district", "market", "commodity", "modal_price"}
FILTER_FIELDS = ("state", "district", "market", "commodity", "variety", "grade")
_SERIES_FIELDS = (*FILTER_FIELDS, "market_id", "currency", "price_unit")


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


def headings(row: dict) -> dict:
    fields = {}
    for name, value in row.items():
        field = _FIELDS.get(re.sub(r"[^a-z0-9]", "", name.lower())) if isinstance(name, str) else None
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
    if (minimum is not None and minimum > modal) or (maximum is not None and maximum < modal):
        raise DataError("Inconsistent price order.")
    currency = _text(fields.get("currency"))
    if currency and currency.casefold().strip(".") not in {"inr", "rs", "rupee", "rupees", "₹"}:
        raise DataError("Unsupported currency.")
    price_unit = _unit(fields.get("price_unit"), price=True)
    if price_unit and export_price_unit and price_unit != export_price_unit:
        raise DataError("Price unit conflicts with the export.")
    arrival_value = _quantity(fields.get("arrival_quantity"), allow_zero=True)
    return Observation(
        **identity, observation_date=observed_date, min_price=minimum, max_price=maximum,
        modal_price=modal, currency="INR", price_unit=price_unit or export_price_unit,
        arrival_quantity=arrival_value, arrival_unit=_unit(fields.get("arrival_unit")),
        source_id=location.source_id, retrieved_at=location.retrieved_at, raw_file=location.raw_file,
        raw_row=location.raw_row,
    )


class Coverage:
    def __init__(self):
        self.series = defaultdict(dict)
        self.series_counts = Counter()
        self.duplicates = 0
        self.missing = Counter()
        self.rejected = Counter()
        self.geography = {key: set() for key in ("states", "districts", "markets", "commodities", "varieties", "grades")}
        self.earliest: date | None = None
        self.latest: date | None = None
        self.observations = 0

    def add(self, row: Observation) -> None:
        self.observations += 1
        series_key = tuple(name_key(value) if isinstance(value, str) else None for value in
                           (getattr(row, field) for field in _SERIES_FIELDS))
        self.series_counts[series_key] += 1
        state, district, market, commodity, variety, grade, market_id, _, _ = series_key
        self.geography["states"].add(state)
        self.geography["districts"].add((state, district))
        self.geography["markets"].add((state, district, market, market_id))
        self.geography["commodities"].add(commodity)
        if variety:
            self.geography["varieties"].add(variety)
        if grade:
            self.geography["grades"].add(grade)
        for field in ("variety", "grade", "market_id", "price_unit", "min_price", "max_price", "arrival_quantity", "arrival_unit"):
            if getattr(row, field) is None:
                self.missing[field] += 1
        day = row.observation_date
        self.earliest = min(self.earliest or day, day)
        self.latest = max(self.latest or day, day)
        days = self.series[series_key]
        prices = days.setdefault(day, set())
        values = (row.min_price, row.modal_price, row.max_price, row.arrival_quantity, row.arrival_unit)
        if values in prices:
            self.duplicates += 1
        prices.add(values)

    def summary(self) -> dict:
        series = []
        conflicts = 0
        candidates = []
        for key, days in sorted(self.series.items(), key=lambda item: tuple(value or "" for value in item[0])):
            key_fields = dict(zip(_SERIES_FIELDS, key, strict=True))
            dates = sorted(days)
            missing_days = (dates[-1] - dates[0]).days + 1 - len(dates)
            longest_gap = max(((after - before).days - 1 for before, after in zip(dates, dates[1:])), default=0)
            conflict_days = sum(len(values) > 1 for values in days.values())
            conflicts += conflict_days
            report = {
                "series": key_fields, "observations": self.series_counts[key],
                "distinct_observations": sum(map(len, days.values())), "reporting_days": len(dates),
                "first_day": dates[0], "last_day": dates[-1], "missing_calendar_days": missing_days,
                "longest_gap_days": longest_gap, "conflicting_dates": conflict_days,
            }
            series.append(report)
            if (len(dates) >= 300 and (dates[-1] - dates[0]).days >= 730 and longest_gap <= 45
                    and not conflict_days and all(key_fields[field] for field in ("variety", "grade", "price_unit"))
                    and all(key_fields[field] not in {"other", "unknown", "unspecified"} for field in ("variety", "grade"))):
                candidates.append(key_fields)
        return {
            "received_rows": self.observations + sum(self.rejected.values()),
            "validated_rows": self.observations,
            "first_day": self.earliest, "last_day": self.latest,
            **{key: len(values) for key, values in self.geography.items()},
            "rejected_rows": dict(self.rejected), "missing_fields": dict(self.missing),
            "duplicate_rows": self.duplicates, "conflicting_series_dates": conflicts,
            "series": series, "candidate_series": candidates,
        }
