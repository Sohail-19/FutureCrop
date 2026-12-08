from typing import Literal

from pydantic import BaseModel


class ApplicationInfo(BaseModel):
    name: str
    status: Literal["running"]


class LivenessResponse(BaseModel):
    status: Literal["alive"]


class ReadinessResponse(BaseModel):
    status: Literal["ready"]
