import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api.router import router as api_router
from .core.config import Settings, load_settings
from .modules.system.router import router as system_router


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
        logger.info("FutureCrop API started.")
        yield
    finally:
        logger.removeHandler(handler)
        handler.close()
        logger.propagate = previous_propagation
        logger.setLevel(previous_level)


def create_app(settings: Settings | None = None) -> FastAPI:
    config = settings if settings is not None else load_settings()
    application = FastAPI(
        title="FutureCrop API",
        description="Backend foundation for FutureCrop with application information, health, and module discovery.",
        version="0.1.0",
        debug=config.debug,
        lifespan=_lifespan,
    )
    application.state.settings = config
    application.add_middleware(
        CORSMiddleware,
        allow_origins=config.cors_origins,
        allow_methods=["GET"],
        allow_headers=["Content-Type", "Authorization"],
        allow_credentials=False,
    )
    application.include_router(system_router)
    application.include_router(api_router)
    return application
