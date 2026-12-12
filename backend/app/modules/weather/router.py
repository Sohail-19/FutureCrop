from typing import Annotated

from fastapi import Query, Request, Response

from ...core.errors import ErrorResponse
from ..schemas import ModuleId
from ..status import create_status_router
from .geocoding import normalize_query
from .schemas import Coordinates, LocationSearch, WeatherForecast
from .service import WeatherService

router = create_status_router(ModuleId.WEATHER)
_PROVIDER_ERRORS = {
    429: {"model": ErrorResponse, "description": "Provider rate limit or active provider cooldown"},
    502: {"model": ErrorResponse, "description": "Unusable or unreachable provider response"},
    503: {"model": ErrorResponse, "description": "Weather provider requests are at capacity"},
    504: {"model": ErrorResponse, "description": "Provider request timed out"},
}


@router.get(
    "/forecast",
    response_model=WeatherForecast,
    responses={
        422: {"model": ErrorResponse, "description": "Missing or invalid coordinates"},
        **_PROVIDER_ERRORS,
    },
)
async def forecast(
    request: Request,
    response: Response,
    latitude: Annotated[float, Query(ge=-90, le=90, allow_inf_nan=False)],
    longitude: Annotated[float, Query(ge=-180, le=180, allow_inf_nan=False)],
) -> WeatherForecast:
    """Return model-based current conditions and a local hourly and daily forecast."""
    service: WeatherService = request.app.state.weather
    response.headers["Cache-Control"] = "no-store"
    return await service.get_forecast(Coordinates(latitude=latitude, longitude=longitude))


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
