from typing import Annotated

from fastapi import APIRouter, Depends

from ...core.errors import ErrorResponse
from ...core.firestore import FirestoreOwner, require_firestore_owner
from .schemas import FarmDeletion, FarmInput, FarmerInput, FarmerProfile, FarmProfile
from .storage import ProfileStorage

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
    owner: Annotated[FirestoreOwner, Depends(require_firestore_owner)],
) -> ProfileStorage:
    return ProfileStorage(owner.firebase, owner.uid, owner.request_id)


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
