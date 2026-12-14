from ipaddress import ip_address
from typing import Annotated

from fastapi import HTTPException, Query, Request, Response
from starlette.concurrency import run_in_threadpool

from ...core.errors import ErrorResponse
from ..schemas import ModuleId
from ..status import create_status_router
from .decisions import DecisionRequest, MarketDecision, assess_decision
from .forecast_schemas import ForecastQuery, ForecastResult, ForecastStatus, StatusQuery
from .forecasts import ForecastService
from .schemas import (
    FilterOptions, FiltersQuery, HistoricalSeries, HistoryQuery, LatestPrices, LatestQuery, MarketDataStatus, PriceHistory,
    SeriesQuery,
)
from .seasonality import SeasonalHistory, SeasonalityQuery, seasonal_history
from .service import MarketService

router = create_status_router(ModuleId.MARKET)
_VALIDATION = {422: {"model": ErrorResponse, "description": "Invalid market selection or pagination"}}
_UNAVAILABLE = {503: {"model": ErrorResponse, "description": "Market data source is not available"}}
_PROVIDER = {
    **_VALIDATION, **_UNAVAILABLE,
    429: {"model": ErrorResponse, "description": "Official daily provider rate limit or cooldown"},
    502: {"model": ErrorResponse, "description": "Official daily provider response unavailable or unusable"},
    504: {"model": ErrorResponse, "description": "Official daily provider did not respond in time"},
}
_LOCAL_ONLY = {403: {"model": ErrorResponse, "description": "This snapshot is available only over loopback"}}
_SNAPSHOT = {**_VALIDATION, **_UNAVAILABLE, **_LOCAL_ONLY}


def _loopback(value: str | None) -> bool:
    try:
        return ip_address(value).is_loopback
    except ValueError:
        return False


def _local_request(request: Request) -> bool:
    return bool(
        request.client and _loopback(request.client.host)
        and (request.url.hostname == "localhost" or _loopback(request.url.hostname))
        and not any(name in request.headers for name in ("forwarded", "x-forwarded-for", "x-forwarded-host"))
    )


def _service(request: Request, response: Response) -> MarketService:
    response.headers["Cache-Control"] = "no-store"
    return request.app.state.market


def _snapshot_allowed(request: Request, service: MarketService) -> bool:
    return service.repository.state == "public" or _local_request(request)


def _assert_snapshot_scope(request: Request, service: MarketService) -> None:
    if service.repository.state == "local_only" and not _snapshot_allowed(request, service):
        raise HTTPException(403)


@router.get("/prices/latest", responses=_PROVIDER)
async def prices_latest(request: Request, response: Response, query: Annotated[LatestQuery, Query()]) -> LatestPrices:
    """Show reported wholesale prices from one page of the official daily resource."""
    return await _service(request, response).latest(query)


@router.get("/prices/history", responses={
    **_SNAPSHOT, 404: {"model": ErrorResponse, "description": "Historical series not found"},
    409: {"model": ErrorResponse, "description": "Selection matches multiple distinct series"},
})
async def prices_history(request: Request, response: Response, query: Annotated[HistoryQuery, Query()]) -> PriceHistory:
    """Read actual prices in chronological order for one comparable historical series."""
    service = _service(request, response)
    _assert_snapshot_scope(request, service)
    return await run_in_threadpool(service.repository.history, query)


@router.get("/series", responses=_SNAPSHOT)
async def series(request: Request, response: Response, query: Annotated[SeriesQuery, Query()]) -> HistoricalSeries:
    """Find historical series with genuine observations and their measured coverage."""
    service = _service(request, response)
    _assert_snapshot_scope(request, service)
    return await run_in_threadpool(service.repository.discover, query)


@router.get("/filters", responses={**_PROVIDER, **_LOCAL_ONLY})
async def filters(request: Request, response: Response, query: Annotated[FiltersQuery, Query()]) -> FilterOptions:
    """List actually observed filter combinations within the selected source and page."""
    service = _service(request, response)
    if query.scope == "daily_provider":
        return await service.daily_filters(query)
    _assert_snapshot_scope(request, service)
    page = await run_in_threadpool(service.repository.discover, query)
    return FilterOptions(scope="historical_snapshot", options=[row.series for row in page.records], pagination=page.pagination)


@router.get("/data/status")
async def data_status(request: Request, response: Response) -> MarketDataStatus:
    """Describe configured sources and the historical evidence without polling the provider."""
    service = _service(request, response)
    return service.status(_snapshot_allowed(request, service))


def _forecasts(request: Request, response: Response) -> ForecastService:
    response.headers["Cache-Control"] = "no-store"
    return request.app.state.market_forecasts


def _research_visible(request: Request) -> bool:
    return request.app.state.settings.environment != "production" and _local_request(request)


@router.get("/forecast/status", responses=_VALIDATION)
async def forecast_status(request: Request, response: Response, query: Annotated[StatusQuery, Query()]) -> ForecastStatus:
    """Explain the difference between retrospective evidence and a currently forecastable series."""
    service = _forecasts(request, response)
    return await run_in_threadpool(service.status, query, research_visible=_research_visible(request))


@router.get("/forecast", responses=_VALIDATION)
async def forecast(request: Request, response: Response, query: Annotated[ForecastQuery, Query()]) -> ForecastResult:
    """Return a forecast only from a fresh, approved, integrity-checked release."""
    service = _forecasts(request, response)
    return await run_in_threadpool(service.get, query.series_id, query.horizon_days,
                                   research_visible=_research_visible(request))


@router.get("/seasonality", responses={
    **_SNAPSHOT, 404: {"model": ErrorResponse, "description": "Historical series not found"},
})
async def seasonality(request: Request, response: Response, query: Annotated[SeasonalityQuery, Query()]) -> SeasonalHistory:
    """Summarize actual reports and matched-year evidence under the snapshot's publication policy."""
    service = _service(request, response)
    _assert_snapshot_scope(request, service)
    return await run_in_threadpool(seasonal_history, service.repository, query)


@router.post("/decision", responses=_VALIDATION)
async def decision(request: Request, response: Response, inputs: DecisionRequest) -> MarketDecision:
    """Compare net proceeds under explicit costs and reviewed price uncertainty."""
    service = _forecasts(request, response)
    return await run_in_threadpool(assess_decision, inputs, service, research_visible=_research_visible(request))
