from fastapi import FastAPI

from .api.router import router as api_router
from .modules.system.router import router as system_router

app = FastAPI(
    title="FutureCrop API",
    description="Backend foundation for FutureCrop with application information, health, and module discovery.",
    version="0.1.0",
)

app.include_router(system_router)
app.include_router(api_router)
