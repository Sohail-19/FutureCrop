import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.exceptions import HTTPException
from starlette.middleware import Middleware

from .api.router import router as api_router
from .core.auth import firebase_admin_app
from .core.config import Settings, load_settings
from .core.errors import REQUEST_ID_HEADER, ErrorResponse, handle_http_exception, handle_request_validation
from .core.middleware import RequestIdMiddleware, UnexpectedErrorMiddleware
from .modules.system.router import router as system_router
from .modules.weather.service import WeatherService, create_weather_client


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
    logger = logging.getLogger("futurecrop")
    previous_level = logger.level
    previous_propagation = logger.propagate
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(levelname)s %(name)s %(message)s"))
    logger.addHandler(handler)
    logger.setLevel(app.state.settings.log_level)
    logger.propagate = False
    try:
        with firebase_admin_app(app.state.settings.firebase_project_id) as firebase_auth:
            app.state.firebase_auth = firebase_auth
            async with create_weather_client() as weather_client:
                weather = WeatherService(weather_client, app.state.settings.weather_cache_ttl_seconds)
                app.state.weather = weather
                try:
                    logger.info("FutureCrop API started.")
                    yield
                finally:
                    await weather.close()
    finally:
        logger.removeHandler(handler)
        handler.close()
        logger.propagate = previous_propagation
        logger.setLevel(previous_level)


def create_app(settings: Settings | None = None) -> FastAPI:
    config = settings if settings is not None else load_settings()
    application = FastAPI(
        title="FutureCrop API",
        description="FutureCrop application information, health, module discovery, agricultural weather forecasts, and account identity.",
        version="0.1.0",
        debug=config.debug,
        lifespan=_lifespan,
        responses={500: {"model": ErrorResponse, "description": "Unexpected API failure"}},
        exception_handlers={
            HTTPException: handle_http_exception,
            RequestValidationError: handle_request_validation,
        },
        middleware=[
            Middleware(RequestIdMiddleware),
            Middleware(
                CORSMiddleware,
                allow_origins=config.cors_origins,
                allow_methods=["GET", "PUT", "DELETE"],
                allow_headers=["Content-Type", "Authorization"],
                allow_credentials=False,
                expose_headers=[REQUEST_ID_HEADER],
            ),
            Middleware(UnexpectedErrorMiddleware),
        ],
    )
    application.state.settings = config
    application.state.firebase_auth = None
    application.include_router(system_router)
    application.include_router(api_router)
    return application
