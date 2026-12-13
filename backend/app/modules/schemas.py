from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, ConfigDict, PositiveInt


class ModuleId(StrEnum):
    CROP = "crop"
    WEATHER = "weather"
    MARKET = "market"
    SCHEMES = "schemes"
    ASSISTANT = "assistant"


class ModuleMetadata(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: ModuleId
    name: str
    status: Literal["planned", "partial", "available"]
    planned_features: PositiveInt


class ModuleDiscoveryResponse(BaseModel):
    modules: list[ModuleMetadata]
    total_planned_features: PositiveInt
