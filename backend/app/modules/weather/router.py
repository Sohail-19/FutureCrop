from typing import Annotated

from fastapi import Query, Request

from ...core.errors import ErrorResponse
from ..schemas import ModuleId
from ..status import create_status_router
from .schemas import Coordinates, WeatherForecast
from .service import ForecastService

router = create_status_router(ModuleId.WEATHER)


@router.get(
    "/forecast",
    response_model=WeatherForecast,
    responses={
        422: {"model": ErrorResponse, "description": "Missing or invalid coordinates"},
        429: {"model": ErrorResponse, "description": "Provider rate limit or active provider cooldown"},
        502: {"model": ErrorResponse, "description": "Unusable or unreachable forecast provider response"},
        503: {"model": ErrorResponse, "description": "Forecast requests are at capacity"},
        504: {"model": ErrorResponse, "description": "Forecast provider request timed out"},
    },
)
async def forecast(
    request: Request,
    latitude: Annotated[float, Query(ge=-90, le=90, allow_inf_nan=False)],
    longitude: Annotated[float, Query(ge=-180, le=180, allow_inf_nan=False)],
) -> WeatherForecast:
    """Return model-based current conditions and a local hourly and daily forecast."""
    service: ForecastService = request.app.state.weather
    return await service.get_forecast(Coordinates(latitude=latitude, longitude=longitude))
