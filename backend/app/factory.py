import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException
from starlette.middleware import Middleware

from .api.router import router as api_router
from .core.auth import firebase_admin_app
from .core.config import Settings, load_settings
from .core.errors import ErrorResponse, handle_http_exception, handle_request_validation
from .core.middleware import ApiCorsMiddleware, RequestIdMiddleware, UnexpectedErrorMiddleware
from .modules.assistant.chat import ChatService
from .modules.assistant.knowledge import KnowledgeService
from .modules.assistant.sessions import ChatSessions
from .modules.assistant.speech import AssistantSpeech
from .modules.assistant.tools import AgriculturalTools
from .modules.market.forecasts import ForecastRegistry, ForecastService
from .modules.market.provider import create_ogd_client
from .modules.market.repository import MarketRepository
from .modules.market.service import MarketService
from .modules.schemes.service import SchemeCatalog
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
    # HTTP client request logs can contain query parameters or headers. Use the
    # application's fixed provider event diagnostics instead of URL logging.
    transport_loggers = [(logging.getLogger(name), logging.getLogger(name).level) for name in ("httpx", "httpcore")]
    for transport_logger, _ in transport_loggers:
        transport_logger.setLevel(logging.WARNING)
    # Hosted start commands can omit --no-access-log. Never let production
    # Uvicorn access records include private coordinate or search query strings.
    access_logger = logging.getLogger("uvicorn.access")
    previous_access_disabled = access_logger.disabled
    if app.state.settings.environment == "production":
        access_logger.disabled = True
    try:
        settings = app.state.settings
        with firebase_admin_app(settings.firebase_project_id,
                                settings.firebase_admin_credentials_file.get_secret_value()) as firebase_auth:
            app.state.firebase_auth = firebase_auth
            key = settings.ogd_api_key.get_secret_value()
            async with create_weather_client() as weather_client, create_ogd_client(key) as market_client:
                weather = WeatherService(weather_client, settings.weather_cache_ttl_seconds,
                                         per_minute=settings.weather_requests_per_minute, per_day=settings.weather_requests_per_day)
                app.state.weather = weather
                repository = await run_in_threadpool(MarketRepository, settings)
                market = MarketService(market_client, key, settings.market_cache_ttl_seconds, repository,
                                       per_minute=settings.market_requests_per_minute, per_day=settings.market_requests_per_day)
                app.state.market = market
                try:
                    app.state.market_forecasts = ForecastService(
                        await run_in_threadpool(ForecastRegistry.load, settings), repository,
                    )
                    app.state.knowledge = await run_in_threadpool(KnowledgeService.load, settings)
                    app.state.assistant = ChatService.configure(settings, app.state.knowledge, AgriculturalTools(
                        weather, market, app.state.market_forecasts, app.state.scheme_catalog,
                    ))
                    app.state.assistant_speech = AssistantSpeech.configure(settings, app.state.knowledge)
                    try:
                        logger.info("FutureCrop API started.")
                        yield
                    finally:
                        try:
                            await app.state.chat_sessions.close()
                            await app.state.assistant.close()
                        finally:
                            try:
                                await app.state.assistant_speech.close()
                            finally:
                                await run_in_threadpool(app.state.knowledge.close)
                finally:
                    try:
                        await market.close()
                        await weather.close()
                    finally:
                        await run_in_threadpool(repository.close)
    finally:
        logger.removeHandler(handler)
        handler.close()
        logger.propagate = previous_propagation
        logger.setLevel(previous_level)
        access_logger.disabled = previous_access_disabled
        for transport_logger, level in transport_loggers:
            transport_logger.setLevel(level)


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
            Middleware(ApiCorsMiddleware, allow_origins=config.cors_origins),
            Middleware(UnexpectedErrorMiddleware),
        ],
    )
    application.state.settings = config
    application.state.firebase_auth = None
    application.state.scheme_catalog = SchemeCatalog.load()
    application.state.knowledge = KnowledgeService()
    application.state.assistant = ChatService(application.state.knowledge)
    application.state.assistant_speech = AssistantSpeech(application.state.knowledge)
    application.state.chat_sessions = ChatSessions()
    application.include_router(system_router)
    application.include_router(api_router)
    return application
