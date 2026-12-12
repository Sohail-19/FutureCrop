from fastapi import APIRouter

from ..modules.assistant.router import router as assistant_router
from ..modules.auth.router import router as auth_router
from ..modules.crop.router import router as crop_router
from ..modules.market.router import router as market_router
from ..modules.profiles.router import router as profiles_router
from ..modules.registry import MODULE_REGISTRY
from ..modules.schemas import ModuleDiscoveryResponse
from ..modules.schemes.router import router as schemes_router
from ..modules.weather.router import router as weather_router

router = APIRouter(prefix="/api/v1")


@router.get("/modules", tags=["Modules"], response_model=ModuleDiscoveryResponse)
async def discover_modules() -> ModuleDiscoveryResponse:
    modules = list(MODULE_REGISTRY.values())
    return ModuleDiscoveryResponse(
        modules=modules,
        total_planned_features=sum(module.planned_features for module in modules),
    )


router.include_router(crop_router)
router.include_router(weather_router)
router.include_router(market_router)
router.include_router(schemes_router)
router.include_router(assistant_router)
router.include_router(auth_router)
router.include_router(profiles_router)
