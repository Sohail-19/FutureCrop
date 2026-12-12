from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from ...core.auth import VerifiedIdentity, require_identity
from ...core.errors import ErrorResponse
from .schemas import FarmDeletion, FarmInput, FarmerInput, FarmerProfile, FarmProfile
from .storage import ProfileStorage, firestore_disabled

router = APIRouter(tags=["Profiles"], responses={
    401: {"model": ErrorResponse, "description": "Missing or rejected Firebase ID token"},
    403: {"model": ErrorResponse, "description": "Access denied"},
    503: {"model": ErrorResponse, "description": "Profile storage or identity verification unavailable"},
})
_WRITE_ERRORS = {
    409: {"model": ErrorResponse, "description": "The profile changed concurrently"},
    422: {"model": ErrorResponse, "description": "Invalid profile fields"},
}


async def owner_storage(
    request: Request, response: Response, identity: Annotated[VerifiedIdentity, Depends(require_identity)],
) -> ProfileStorage:
    uid = identity.uid
    if "/" in uid or uid in (".", "..") or (uid.startswith("__") and uid.endswith("__")):
        raise HTTPException(403)
    firebase = request.app.state.firebase_auth
    if not request.app.state.settings.firestore_enabled or firebase is None or firestore_disabled():
        raise HTTPException(503)
    response.headers["Cache-Control"] = "no-store"
    return ProfileStorage(firebase, uid, request.state.request_id)


OwnerStorage = Annotated[ProfileStorage, Depends(owner_storage)]


@router.get("/profile")
async def read_farmer(storage: OwnerStorage) -> FarmerProfile | None:
    return await storage.read(FarmerProfile)


@router.put("/profile", responses=_WRITE_ERRORS)
async def save_farmer(profile: FarmerInput, storage: OwnerStorage) -> FarmerProfile:
    return await storage.save(profile, FarmerProfile)


@router.get("/farm")
async def read_farm(storage: OwnerStorage) -> FarmProfile | None:
    return await storage.read(FarmProfile, farm=True)


@router.put("/farm", responses=_WRITE_ERRORS)
async def save_farm(farm: FarmInput, storage: OwnerStorage) -> FarmProfile:
    return await storage.save(farm, FarmProfile, farm=True)


@router.delete("/farm")
async def delete_farm(storage: OwnerStorage) -> FarmDeletion:
    await storage.delete_farm()
    return FarmDeletion()
