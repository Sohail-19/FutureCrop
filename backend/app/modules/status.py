from fastapi import APIRouter

from .registry import MODULE_REGISTRY
from .schemas import ModuleId, ModuleMetadata


def create_status_router(module_id: ModuleId) -> APIRouter:
    metadata = MODULE_REGISTRY[module_id]
    router = APIRouter(prefix=f"/{metadata.id}", tags=[metadata.name])

    @router.get("/status", response_model=ModuleMetadata)
    async def get_status() -> ModuleMetadata:
        return metadata

    return router
