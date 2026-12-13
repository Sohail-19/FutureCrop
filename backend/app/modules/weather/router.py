from typing import Annotated

from fastapi import Depends, Query, Request, Response

from ...core.errors import ErrorResponse
from ..schemas import ModuleId
from ..status import create_status_router
from .advisory_schemas import Category, WeatherAdvisories
from .geocoding import normalize_query
from .intelligence_schemas import WeatherIntelligence
from .schemas import Coordinates, LocationSearch, WeatherForecast
from .service import WeatherService

router = create_status_router(ModuleId.WEATHER)
_PROVIDER_ERRORS = {
    429: {"model": ErrorResponse, "description": "Provider rate limit or active provider cooldown"},
    502: {"model": ErrorResponse, "description": "Unusable or unreachable provider response"},
    503: {"model": ErrorResponse, "description": "Weather provider requests are at capacity"},
    504: {"model": ErrorResponse, "description": "Provider request timed out"},
}
_COORDINATE_ERRORS = {422: {"model": ErrorResponse, "description": "Missing or invalid coordinates"}, **_PROVIDER_ERRORS}


async def coordinate_query(
    latitude: Annotated[float, Query(ge=-90, le=90, allow_inf_nan=False)],
    longitude: Annotated[float, Query(ge=-180, le=180, allow_inf_nan=False)],
) -> Coordinates:
    return Coordinates(latitude=latitude, longitude=longitude)


LocationQuery = Annotated[Coordinates, Depends(coordinate_query)]
SelectionQuery = Annotated[str | None, Query(min_length=1, max_length=40, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")]


@router.get(
    "/forecast",
    response_model=WeatherForecast,
    responses=_COORDINATE_ERRORS,
)
async def forecast(
    request: Request,
    response: Response,
    coordinates: LocationQuery,
) -> WeatherForecast:
    """Return model-based current conditions and a local hourly and daily forecast."""
    service: WeatherService = request.app.state.weather
    response.headers["Cache-Control"] = "no-store"
    return await service.get_forecast(coordinates)


@router.get("/advisories", response_model=WeatherAdvisories, responses=_COORDINATE_ERRORS)
async def advisories(request: Request, response: Response, coordinates: LocationQuery) -> WeatherAdvisories:
    """Screen future weather for five farm activities using the shared forecast cache."""
    service: WeatherService = request.app.state.weather
    response.headers["Cache-Control"] = "no-store"
    return await service.get_advisories(coordinates)


@router.get("/intelligence", response_model=WeatherIntelligence, responses={
    **_COORDINATE_ERRORS, 422: {"model": ErrorResponse, "description": "Invalid coordinates or activity, crop, or stage selection"},
})
async def intelligence(
    request: Request, response: Response, coordinates: LocationQuery, activity: Category = Category.HARVESTING,
    crop: SelectionQuery = None, stage: SelectionQuery = None,
) -> WeatherIntelligence:
    """Return ranked activity windows, crop guidance, and forecast risk indicators."""
    service: WeatherService = request.app.state.weather
    response.headers["Cache-Control"] = "no-store"
    return await service.get_intelligence(coordinates, activity, crop, stage)


@router.get(
    "/locations",
    response_model=LocationSearch,
    responses={422: {"model": ErrorResponse, "description": "Missing or invalid search query"}, **_PROVIDER_ERRORS},
)
async def locations(request: Request, response: Response, q: Annotated[str, Query(min_length=2, max_length=100)]) -> LocationSearch:
    """Search the provider's indexed Indian places and postal codes."""
    service: WeatherService = request.app.state.weather
    response.headers["Cache-Control"] = "no-store"
    return await service.search_locations(normalize_query(q))
