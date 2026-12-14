"""Canonical market series dimensions, comparable values."""

import unicodedata
from decimal import Decimal
from hashlib import sha256

from .observations import Record, name_key, stable_json
from .sources import Source

STATE_ALIASES = {"orissa": "odisha", "uttaranchal": "uttarakhand", "uttrakhand": "uttarakhand"}
COMMODITY_ALIASES = {"soyabean": "soybean", "soya bean": "soybean"}
INR_FACTORS = {"quintal": Decimal(1), "kg": Decimal(100), "tonne": Decimal("0.1")}
UNKNOWN_LABELS = {None, "other", "unknown", "unspecified", "other variety", "ungraded"}


def identifier(*parts) -> str:
    serialized = tuple(part.hex() if isinstance(part, bytes) else part for part in parts)
    return sha256(stable_json(serialized)).hexdigest()


def dimension_key(*parts) -> bytes:
    return bytes.fromhex(identifier(*parts))


def label(value: str | None, aliases: dict | None = None) -> str | None:
    if value is None:
        return None
    key = name_key(unicodedata.normalize("NFC", value))
    return aliases.get(key, key) if aliases else key


def decimal_text(value: Decimal | None) -> str | None:
    return format(value.normalize(), "f") if value is not None else None


def canonical(source: Source, record: Record):
    row = record.observation
    state, district = label(row.state, STATE_ALIASES), label(row.district)
    market = label(row.market)
    commodity = label(row.commodity, COMMODITY_ALIASES)
    variety, grade = label(row.variety), label(row.grade)
    market_id = row.market_id
    factor = INR_FACTORS.get(row.price_unit) if record.currency == "INR" else None
    unit = "quintal" if factor is not None else label(row.price_unit)
    # Unknown units or variety/grade cannot establish comparability across providers.
    ambiguous = source.kind if unit is None or variety in UNKNOWN_LABELS or grade in UNKNOWN_LABELS else None
    location_key = dimension_key(state, district)
    market_key = dimension_key(location_key, market, source.kind if market_id else None, market_id)
    commodity_key = dimension_key(commodity, source.kind if record.provider_commodity_id else None,
                                  record.provider_commodity_id)
    variety_key = dimension_key(commodity_key, variety)
    grade_key = dimension_key(grade)
    series_key = dimension_key(market_key, commodity_key, variety_key, grade_key, record.currency, unit,
                               source.price_definition, ambiguous)
    prices = (row.min_price, row.modal_price, row.max_price)
    values = tuple(decimal_text(v * factor if factor is not None and v is not None else v) for v in prices)
    values += (decimal_text(row.arrival_quantity), label(row.arrival_unit))
    return (
        (location_key, state, district),
        (market_key, location_key, market, source.kind if market_id else None, market_id),
        (commodity_key, commodity, source.kind if record.provider_commodity_id else None, record.provider_commodity_id),
        (variety_key, commodity_key, variety),
        (grade_key, grade),
        (series_key, market_key, commodity_key, variety_key, grade_key, record.currency, unit,
         source.price_definition, factor is not None, variety not in UNKNOWN_LABELS and grade not in UNKNOWN_LABELS),
        values,
    )
