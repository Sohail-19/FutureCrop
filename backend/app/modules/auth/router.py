from typing import Annotated

from fastapi import APIRouter, Depends, Response

from ...core.auth import VerifiedIdentity, require_identity
from ...core.errors import ErrorResponse

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.get(
    "/me",
    responses={
        401: {"model": ErrorResponse, "description": "Missing or rejected Firebase ID token"},
        403: {"model": ErrorResponse, "description": "HTTPS required in production"},
        503: {"model": ErrorResponse, "description": "Firebase verification unavailable"},
    },
)
def read_identity(response: Response, identity: Annotated[VerifiedIdentity, Depends(require_identity)]) -> VerifiedIdentity:
    response.headers["Cache-Control"] = "no-store"
    return identity
