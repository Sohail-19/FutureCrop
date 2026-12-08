from fastapi import FastAPI

from .schemas import ApplicationInfo, LivenessResponse, ReadinessResponse

app = FastAPI(
    title="FutureCrop API",
    description="Backend foundation for FutureCrop with application information and health endpoints.",
    version="0.1.0",
)


@app.get("/", response_model=ApplicationInfo)
async def get_application_info() -> ApplicationInfo:
    return ApplicationInfo(name=app.title, status="running")


@app.get("/health/live", response_model=LivenessResponse)
async def get_liveness() -> LivenessResponse:
    return LivenessResponse(status="alive")


@app.get("/health/ready", response_model=ReadinessResponse)
async def get_readiness() -> ReadinessResponse:
    return ReadinessResponse(status="ready")
