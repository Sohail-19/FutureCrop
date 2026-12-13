from typing import NoReturn

from fastapi import HTTPException, Response

from ...core.errors import ErrorResponse
from ..schemas import ModuleId
from ..status import create_status_router
from .schemas import CropCatalog, CropModelStatus, CropPredictionRequest, SuitabilityRequest, SuitabilityResponse
from .suitability import assess_suitability, catalog

router = create_status_router(ModuleId.CROP)
INVALID_BODY = {422: {"model": ErrorResponse, "description": "Invalid crop assessment input"}}


@router.get("/catalog", response_model=CropCatalog)
async def get_catalog() -> CropCatalog:
    return catalog()


@router.post("/suitability", response_model=SuitabilityResponse, responses=INVALID_BODY)
async def suitability(request: SuitabilityRequest, response: Response) -> SuitabilityResponse:
    response.headers["Cache-Control"] = "no-store"
    return assess_suitability(request)


@router.get("/model/status", response_model=CropModelStatus)
async def model_status() -> CropModelStatus:
    return CropModelStatus()


@router.post(
    "/predict", status_code=503, response_model=ErrorResponse,
    responses=INVALID_BODY, summary="Production prediction eligibility boundary",
)
async def predict(request: CropPredictionRequest) -> NoReturn:
    # Approval requires a separately reviewed serving artifact and input contract.
    # There is no benchmark import, loader or configuration override on this path.
    raise HTTPException(status_code=503)
