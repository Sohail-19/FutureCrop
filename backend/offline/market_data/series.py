"""Canonical market series dimensions, comparable values, and coverage screening."""

import unicodedata
from datetime import date, timedelta
from decimal import Decimal
from hashlib import sha256
from statistics import median

from .archive import _json
from .inputs import Record, Source
from .records import name_key

STATE_ALIASES = {"orissa": "odisha", "uttaranchal": "uttarakhand", "uttrakhand": "uttarakhand"}
COMMODITY_ALIASES = {"soyabean": "soybean", "soya bean": "soybean"}
INR_FACTORS = {"quintal": Decimal(1), "kg": Decimal(100), "tonne": Decimal("0.1")}
UNKNOWN_LABELS = {None, "other", "unknown", "unspecified", "other variety", "ungraded"}


def identifier(*parts) -> str:
    serialized = tuple(part.hex() if isinstance(part, bytes) else part for part in parts)
    return sha256(_json(serialized)).hexdigest()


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


def coverage(dates: list[date], prices: list[Decimal], *, duplicates: int, conflicts: int, verified_unit: bool,
             identified: bool, as_of: date) -> dict:
    start, end = (dates[0], dates[-1]) if dates else (None, None)
    duration = (end - start).days + 1 if start else 0
    count = len(dates)
    frequency = count / duration if duration else 0
    gaps = max(((b - a).days - 1 for a, b in zip(dates, dates[1:])), default=0)
    midpoint = median(prices) if prices else None
    mad = median(abs(price - midpoint) for price in prices) if len(prices) >= 20 else None
    outliers = [day.isoformat() for day, price in zip(dates, prices, strict=True)
                if mad and abs(price - midpoint) > 6 * mad]
    month_years = {}
    for day in dates:
        month_years.setdefault(day.month, set()).add(day.year)
    months = {str(month): sorted(years) for month, years in sorted(month_years.items())}
    # Hold out the last 180 calendar dates, preserving chronological order.
    test_days = sum(day > end - timedelta(days=180) for day in dates)
    historical = count >= 30 and duration >= 90
    seasonal = (duration >= 730 and frequency >= .4 and gaps <= 90 and len(months) == 12
                and all(len(years) >= 2 for years in months.values()))
    blockers = []
    if not verified_unit:
        blockers.append("unverified_or_unsupported_price_unit")
    if not identified:
        blockers.append("variety_or_grade_unresolved")
    if duration < 1095 or count < 550:
        blockers.append("insufficient_history")
    if frequency < .55 or gaps > 45:
        blockers.append("reporting_gaps")
    if count - test_days < 365 or test_days < 90:
        blockers.append("insufficient_chronological_split")
    if conflicts:
        blockers.append("unresolved_conflicts")
    return {
        "observations": count, "first_date": start, "last_date": end, "duration_days": duration,
        "reporting_fraction": round(frequency, 6), "missing_calendar_days": duration - count,
        "longest_gap_days": gaps, "verified_market_closures": 0, "duplicates": duplicates,
        "conflict_dates": conflicts, "verified_unit_observations": count if verified_unit else 0,
        "min_modal": decimal_text(min(prices)) if prices else None, "median_modal": decimal_text(midpoint),
        "max_modal": decimal_text(max(prices)) if prices else None, "mad_modal": decimal_text(mad),
        "outlier_dates": outliers, "month_year_coverage": months,
        "train_observations": count - test_days, "test_observations": test_days,
        "latest_display": bool(end and verified_unit and 0 <= (as_of - end).days <= 7),
        "historical_visualization": historical and verified_unit,
        "seasonal_analysis": seasonal and verified_unit,
        "forecast_evaluation": not blockers,
        "forecast_blockers": blockers,
    }
