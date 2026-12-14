"""Build a bounded, public-safe evidence packet from trusted market service results."""

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel

from .forecast_schemas import ForecastStatus, Horizon, Notice
from .notices import notice
from .schemas import DailyFreshness, DataSource, HistoryWindow, LatestPrices, PriceHistory, PriceValues, SeriesIdentity
from .seasonality import SeasonalHistory
from .sources import DAILY_ATTRIBUTION

MAX_DAILY_OBSERVATIONS = 5


class CurrentMarketEvidence(BaseModel):
    observations: list[PriceValues]
    freshness: DailyFreshness
    source: DataSource


class HistoricalMarketEvidence(BaseModel):
    window: HistoryWindow
    page_observations: int
    first_report: PriceValues
    last_report: PriceValues
    lowest_modal: Decimal
    highest_modal: Decimal
    sources: list[DataSource]


class SeasonalMarketEvidence(BaseModel):
    start: date
    end: date
    observations: int
    reporting_fraction: float
    comparable_years: list[int]
    relative_high_months: list[int]
    relative_low_months: list[int]
    recurring_pattern_validated: Literal[False]
    sources: list[DataSource]
    limitations: list[Notice]


class ForecastAvailability(BaseModel):
    horizon_days: Horizon
    available: bool
    reasons: list[Notice]


class MarketContext(BaseModel):
    series: SeriesIdentity | None
    current: CurrentMarketEvidence | None
    historical: HistoricalMarketEvidence | None
    seasonal: SeasonalMarketEvidence | None
    forecast: ForecastAvailability
    limitations: list[Notice]


def _same_series(first: SeriesIdentity, second: SeriesIdentity) -> bool:
    return (
        first.series_id == second.series_id and first.market_id == second.market_id
        and first.commodity_id == second.commodity_id and first.price_definition == second.price_definition
        and first.price_unit == second.price_unit and first.currency == second.currency
        and first.price_unit_verified == second.price_unit_verified
    )


def _public_snapshot_sources(sources: list[DataSource]) -> bool:
    return bool(sources) and all(source.public_display == "approved_snapshot" for source in sources)


def _report(price: PriceValues) -> PriceValues:
    return PriceValues(
        observation_date=price.observation_date, min_price=price.min_price,
        max_price=price.max_price, modal_price=price.modal_price,
    )


def _current(series: SeriesIdentity, result: LatestPrices | None) -> CurrentMarketEvidence | None:
    if result is None or result.source != DAILY_ATTRIBUTION:
        return None
    rows = sorted(
        (row for row in result.records if _same_series(row.series, series)),
        key=lambda row: row.observation_date, reverse=True,
    )[:MAX_DAILY_OBSERVATIONS]
    if not rows:
        return None
    return CurrentMarketEvidence(
        observations=[_report(row) for row in rows],
        freshness=result.freshness.model_copy(update={"latest_observation_date": rows[0].observation_date}),
        source=result.source,
    )


def _history(series: SeriesIdentity, result: PriceHistory | None) -> HistoricalMarketEvidence | None:
    if (result is None or not _same_series(series, result.series.series)
            or not result.records or not _public_snapshot_sources(result.sources)):
        return None
    rows = result.records
    source_ids = {source.identifier for source in result.sources}
    if any(not row.source_ids or set(row.source_ids) - source_ids for row in rows):
        return None
    return HistoricalMarketEvidence(
        window=result.window, page_observations=len(rows), first_report=_report(rows[0]), last_report=_report(rows[-1]),
        lowest_modal=min(row.modal_price for row in rows), highest_modal=max(row.modal_price for row in rows),
        sources=result.sources,
    )


def _season(series: SeriesIdentity, result: SeasonalHistory | None) -> SeasonalMarketEvidence | None:
    if (result is None or not _same_series(series, result.series)
            or not result.monthly or not _public_snapshot_sources(result.sources)):
        return None
    return SeasonalMarketEvidence(
        start=result.start_date, end=result.end_date, observations=result.observations,
        reporting_fraction=result.reporting_fraction, comparable_years=[row.year for row in result.comparable_years],
        relative_high_months=result.relative_high_months, relative_low_months=result.relative_low_months,
        recurring_pattern_validated=False, sources=result.sources, limitations=result.limitations,
    )


def _forecast(series: SeriesIdentity, horizon: Horizon, result: ForecastStatus | None) -> ForecastAvailability:
    model = next((
        row for row in result.models
        if row.horizon_days == horizon and _same_series(row.series, series)
        and row.production_release_eligible and row.evidence_stage == "release_reviewed"
        and row.source_eligibility == "official_source_review_required"
    ), None) if result else None
    if model and model.currently_forecastable:
        return ForecastAvailability(horizon_days=horizon, available=True, reasons=[])
    registry_reason = "registry_" + result.registry if result and result.registry != "loaded" else "model_unavailable"
    return ForecastAvailability(horizon_days=horizon, available=False,
                                reasons=model.release_blockers if model and model.release_blockers else [notice(registry_reason)])


def build_market_context(
    series: SeriesIdentity, horizon: Horizon, *, daily: LatestPrices | None = None, history: PriceHistory | None = None,
    seasonal: SeasonalHistory | None = None, forecast: ForecastStatus | None = None,
) -> MarketContext:
    """Compose validated internal results. Apply public source policy even on a local server."""
    current = _current(series, daily)
    verified = series.price_unit_verified and series.currency == "INR" and series.price_unit == "quintal"
    historical = _history(series, history) if verified else None
    seasons = _season(series, seasonal) if verified else None
    limitations = [notice("context_observed_only")]
    if not verified:
        limitations.append(notice("context_unverified_unit"))
    if current and current.freshness.cache == "stale_fallback":
        limitations.append(notice("context_cached_source"))
    limitations.append(notice("context_history_page" if historical else "context_public_history_unavailable"))
    availability = _forecast(series, horizon, forecast) if verified else ForecastAvailability(
        horizon_days=horizon, available=False, reasons=[notice("incompatible_series")],
    )
    return MarketContext(
        series=series if current or historical or seasons or availability.available else None,
        current=current, historical=historical, seasonal=seasons, forecast=availability, limitations=limitations,
    )
