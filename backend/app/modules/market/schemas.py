"""Query and response contracts for attributable, observed market prices."""

import re
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from .observations import FILTER_FIELDS

Identity = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
FilterLabel = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
PositivePrice = Annotated[Decimal, Field(gt=0, allow_inf_nan=False)]
CoverageScope = Literal["daily_provider", "historical_snapshot"]
SnapshotState = Literal["unconfigured", "unavailable", "production_blocked", "local_only", "public"]


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    state: FilterLabel | None = None
    district: FilterLabel | None = None
    market: FilterLabel | None = None
    commodity: FilterLabel | None = None
    variety: FilterLabel | None = None
    grade: FilterLabel | None = None

    @field_validator(*FILTER_FIELDS)
    @classmethod
    def validate_label(cls, value: str | None) -> str | None:
        if value and (not value.isprintable() or any(token in value for token in ("*", "?", "://"))):
            raise ValueError("Use a printable exact filter label.")
        return value

    def filters(self) -> dict[str, str]:
        return {field: value for field in FILTER_FIELDS if (value := getattr(self, field)) is not None}


class PageQuery(Selection):
    limit: int = Field(default=50, ge=1, le=100)
    offset: int = Field(default=0, ge=0, le=10_000)


class LatestQuery(PageQuery):
    sort: Literal["newest", "oldest", "commodity", "market"] = "newest"


class SeriesQuery(PageQuery):
    series_id: Identity | None = None
    market_id: Identity | None = None
    commodity_id: Identity | None = None


class FiltersQuery(SeriesQuery):
    scope: CoverageScope = "historical_snapshot"

    @model_validator(mode="after")
    def ids_require_history(self):
        if self.scope == "daily_provider" and any((self.series_id, self.market_id, self.commodity_id)):
            raise ValueError("Use exact provider labels for daily filters.")
        return self


class HistoryQuery(SeriesQuery):
    start_date: date
    end_date: date

    @field_validator("start_date", "end_date", mode="before")
    @classmethod
    def validate_date_format(cls, value):
        if isinstance(value, str) and not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            raise ValueError("Use an ISO calendar date.")
        return value

    @model_validator(mode="after")
    def validate_window(self):
        if not self.series_id and not (self.market_id and self.commodity_id):
            raise ValueError("Select a series or an exact market and commodity.")
        if not date(1900, 1, 1) <= self.start_date <= self.end_date <= date(2100, 12, 31):
            raise ValueError("Use ordered dates between 1900 and 2100.")
        if (self.end_date - self.start_date).days >= 3660:
            raise ValueError("The price history window cannot exceed 3,660 calendar days.")
        return self


class Pagination(BaseModel):
    offset: int
    limit: int
    returned: int
    total: int
    next_offset: int | None
    truncated: bool = False


class MarketIdentity(BaseModel):
    market_id: Identity
    commodity_id: Identity
    provider_market_id: str | None
    provider_commodity_id: str | None
    state: str
    district: str
    market: str
    commodity: str
    variety: str | None
    grade: str | None


class SeriesIdentity(MarketIdentity):
    series_id: Identity
    price_definition: str
    currency: str | None
    price_unit: str | None
    price_unit_verified: bool


class PriceValues(BaseModel):
    observation_date: date
    min_price: PositivePrice | None
    max_price: PositivePrice | None
    modal_price: PositivePrice

    @model_validator(mode="after")
    def validate_triplet(self):
        if ((self.min_price is not None and self.min_price > self.modal_price)
                or (self.max_price is not None and self.max_price < self.modal_price)):
            raise ValueError("Prices must follow minimum, modal, and maximum order.")
        return self


class DailyPrice(PriceValues):
    series: SeriesIdentity
    days_since_observed: int


class DataSource(BaseModel):
    identifier: str
    kind: str
    source_url: str | None
    license_url: str | None
    attribution: str
    local_inspection: bool
    public_display: Literal["attributed_raw", "approved_snapshot", "restricted"]
    redistribution: Literal["conditional_license", "review_required"]
    model_training: Literal["review_required"] = "review_required"


class DailyFreshness(BaseModel):
    retrieved_at: datetime
    cache: Literal["miss", "hit", "stale_fallback"]
    age_seconds: int
    ttl_seconds: int
    latest_observation_date: date | None


class LatestPrices(BaseModel):
    records: list[DailyPrice]
    source: DataSource
    freshness: DailyFreshness
    pagination: Pagination
    invalid_or_out_of_scope: int
    price_definition: Literal["reported_wholesale_observation"] = "reported_wholesale_observation"
    sort_scope: Literal["provider_page"] = "provider_page"


class SeriesQuality(BaseModel):
    observations: int
    first_date: date | None
    last_date: date | None
    duration_days: int
    reporting_fraction: float
    missing_calendar_days: int
    longest_gap_days: int
    duplicates: int
    conflict_dates: int
    verified_unit_observations: int
    historical_visualization: bool
    seasonal_analysis: bool
    forecast_evaluation: bool
    forecast_blockers: list[str]


class SeriesSummary(BaseModel):
    series: SeriesIdentity
    quality: SeriesQuality


class HistoricalSeries(BaseModel):
    dataset_version: Identity
    records: list[SeriesSummary]
    pagination: Pagination


class HistoricalPrice(PriceValues):
    source_ids: list[Identity]


class HistoryWindow(BaseModel):
    start_date: date
    end_date: date
    observed_days: int
    calendar_days: int
    missing_calendar_days: int
    reporting_fraction: float
    longest_gap_days: int


class PriceHistory(BaseModel):
    dataset_version: Identity
    series: SeriesSummary
    records: list[HistoricalPrice]
    sources: list[DataSource]
    window: HistoryWindow
    pagination: Pagination


class FilterOptions(BaseModel):
    scope: CoverageScope
    options: list[SeriesIdentity]
    pagination: Pagination
    freshness: DailyFreshness | None = None


class SnapshotCoverage(BaseModel):
    dataset_version: Identity
    schema_version: int
    built_at: datetime
    as_of_date: date
    first_observation_date: date | None
    last_observation_date: date | None
    market_count: int
    commodity_count: int
    series_count: int
    observation_count: int
    verified_unit_observations: int
    series_with_gaps: int
    series_with_conflicts: int
    seasonal_series_count: int
    forecasting_candidate_count: int
    sources: list[DataSource]


class MarketDataStatus(BaseModel):
    provider: Literal["unconfigured", "configured", "responding", "rate_limited", "unavailable"]
    provider_unit_policy: Literal["unknown_unless_explicit"] = "unknown_unless_explicit"
    latest_provider_observation_date: date | None
    snapshot_state: SnapshotState
    snapshot: SnapshotCoverage | None
    forecasting: Literal["unavailable"] = "unavailable"
    seasonal_analysis: Literal["unavailable"] = "unavailable"
