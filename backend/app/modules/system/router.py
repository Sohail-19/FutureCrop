from fastapi import APIRouter, Request, Response

from .schemas import ApplicationInfo, LivenessResponse, ReadinessResponse

router = APIRouter(tags=["System"])


@router.get("/", response_model=ApplicationInfo)
async def get_application_info(request: Request) -> ApplicationInfo:
    return ApplicationInfo(name=request.app.title, status="running")


@router.get("/health/live", response_model=LivenessResponse)
async def get_liveness() -> LivenessResponse:
    return LivenessResponse(status="alive")


@router.get("/health/ready", response_model=ReadinessResponse)
async def get_readiness(response: Response) -> ReadinessResponse:
    response.headers["Cache-Control"] = "no-store"
    return ReadinessResponse(status="ready")
