from ..schemas import ModuleId
from ..status import create_status_router

router = create_status_router(ModuleId.ASSISTANT)
