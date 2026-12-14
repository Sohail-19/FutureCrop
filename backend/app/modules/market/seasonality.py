"""Observed-only monthly comparisons with the Phase 9.2 matched-year rules."""

from calendar import monthrange
from collections import defaultdict
from datetime import date
from decimal import Decimal
from statistics import median
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, model_validator

from .forecast_schemas import Notice
from .notices import notice
from .schemas import DataSource, Identity, SeriesIdentity


class SeasonalityQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")

    series_id: Identity
    start_date: date | None = None
    end_date: date | None = None

    @model_validator(mode="after")
    def validate_dates(self):
        if (self.start_date is None) != (self.end_date is None):
            raise ValueError("Supply both seasonal date limits or neither.")
        if self.start_date and not (
            date(1900, 1, 1) <= self.start_date <= self.end_date <= date(2100, 12, 31)
            and (self.end_date - self.start_date).days < 3660
        ):
            raise ValueError("Use an ordered historical window of at most 3,660 days.")
        return self


class MonthlyPrice(BaseModel):
    period: str
    year: int
    month: int
    count: int
    calendar_days: int
    reporting_fraction: float
    median: Decimal
    q25: Decimal
    q75: Decimal
    minimum: Decimal
    maximum: Decimal


class ComparableYear(BaseModel):
    year: int
    reference_median: Decimal
    monthly_deviations: dict[int, Decimal]


class SeasonalHistory(BaseModel):
    status: Literal["descriptive", "monthly_only", "unavailable"]
    dataset_version: Identity
    series: SeriesIdentity
    start_date: date
    end_date: date
    observations: int
    calendar_days: int
    reporting_fraction: float
    sources: list[DataSource]
    monthly: list[MonthlyPrice]
    comparable_years: list[ComparableYear]
    relative_high_months: list[int]
    relative_low_months: list[int]
    recurring_pattern_validated: Literal[False] = False
    limitations: list[Notice]


def matched_years(monthly: list[dict]) -> tuple[dict, dict, list[int], list[int]]:
    """Match only years with sufficient reporting in all twelve months."""
    by_year = defaultdict(dict)
    for row in monthly:
        if row["count"] >= 3 and row["reporting_fraction"] >= .50:
            by_year[row["year"]][row["month"]] = row["median"]
    comparable = {year: months for year, months in sorted(by_year.items()) if len(months) == 12}
    refs = {year: median(months.values()) for year, months in comparable.items()}
    deviations = {month: {year: values[month] - refs[year] for year, values in comparable.items()}
                  for month in range(1, 13)}
    highs = [month for month, values in deviations.items() if len(values) >= 2 and all(p > 0 for p in values.values())]
    lows = [month for month, values in deviations.items() if len(values) >= 2 and all(p < 0 for p in values.values())]
    return refs, deviations, highs, lows


def _quartile(ordered: list[Decimal], numerator: int) -> Decimal:
    index, remainder = divmod((len(ordered) - 1) * numerator, 4)
    return ordered[index] if not remainder else (
        ordered[index] + (ordered[index + 1] - ordered[index]) * Decimal(remainder) / 4
    )


def _monthly(rows: list[tuple[date, Decimal]]) -> list[dict]:
    by_month = defaultdict(list)
    for day, price in rows:
        by_month[(day.year, day.month)].append(price)
    results = []
    for (year, month), prices in sorted(by_month.items()):
        ordered = sorted(prices)
        expected = monthrange(year, month)[1]
        results.append(dict(period=f"{year}-{month:02}", year=year, month=month, count=len(ordered),
                            calendar_days=expected, reporting_fraction=len(ordered) / expected,
                            median=median(ordered), q25=_quartile(ordered, 1), q75=_quartile(ordered, 3),
                            minimum=ordered[0], maximum=ordered[-1]))
    return results


def seasonal_history(repository, query: SeasonalityQuery) -> SeasonalHistory:
    if repository.metadata is None:
        raise HTTPException(503)
    series, rows, sources, first, last = repository.observed_modal_prices(query.series_id, query.start_date, query.end_date)
    day_count = (last - first).days + 1
    fraction = len(rows) / day_count
    identity = series.series
    comparable_unit = identity.price_unit_verified and identity.currency == "INR" and identity.price_unit == "quintal"
    monthly = _monthly(rows) if comparable_unit else []
    refs, deviations, highs, lows = matched_years(monthly)
    supported = (day_count >= 730 and fraction >= .60 and len(refs) >= 2
                 and series.quality.seasonal_analysis and comparable_unit)
    years = [ComparableYear(year=year, reference_median=value,
                            monthly_deviations={month: matches[year] for month, matches in deviations.items()})
             for year, value in refs.items()] if supported else []
    limitations = [notice("historical_only")]
    if not supported:
        limitations.append(notice("partial_seasonal_evidence" if monthly else "insufficient_seasonal_evidence"))
    return SeasonalHistory(
        status="descriptive" if supported else "monthly_only" if monthly else "unavailable",
        dataset_version=repository.metadata.dataset_version, series=identity, start_date=first, end_date=last,
        observations=len(rows), calendar_days=day_count, reporting_fraction=fraction, sources=sources, monthly=monthly,
        comparable_years=years, relative_high_months=highs if supported else [], relative_low_months=lows if supported else [],
        limitations=limitations,
    )
