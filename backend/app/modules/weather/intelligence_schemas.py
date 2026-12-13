from enum import StrEnum
from typing import Literal

from pydantic import BaseModel

from .advisory_schemas import (
    ActivityAdvisory, AdvisoryPeriod, AdvisorySnapshot, Category, RuleSource,
)
from .schemas import Temperature
from ...core.messages import TranslatedResponse


class PlannerWindow(ActivityAdvisory):
    period: AdvisoryPeriod
    rank: int
    duration_hours: int


class ActivityPlan(BaseModel):
    activity: Category
    duration_hours: int
    assessed_windows: int
    incomplete_windows: int
    windows: tuple[PlannerWindow, ...]


class CropStage(TranslatedResponse):
    id: str
    label: str


class CropOption(TranslatedResponse):
    id: str
    label: str
    stages: tuple[CropStage, ...]


class WeatherReading(TranslatedResponse):
    label: str
    value: Temperature
    unit: Literal["mm", "%", "°C", "km/h", "h", "WMO", "m³/m³"]


class WeatherExplanation(TranslatedResponse):
    title: str
    recommendation: str
    explanation: str
    period: AdvisoryPeriod | None
    evidence: tuple[WeatherReading, ...] = ()
    limitations: tuple[str, ...]
    missing_inputs: tuple[str, ...] = ()
    rule_id: str
    rule_version: Literal[1] = 1
    sources: tuple[RuleSource, ...]


class CropGuidance(WeatherExplanation):
    crop: str | None
    stage: str | None
    status: Literal["stage_guidance", "general_weather", "insufficient_data"]


class DiseaseIndicator(WeatherExplanation):
    crop: Literal["potato"] = "potato"
    disease: Literal["late_blight"] = "late_blight"
    status: Literal["conditions_conducive", "screen_not_met", "insufficient_data"]


class Hazard(StrEnum):
    PRECIPITATION = "heavy_precipitation"
    WIND = "strong_wind"
    THUNDER = "thunderstorms"
    HEAT = "high_temperature"
    COLD = "low_temperature"


class HazardIndicator(WeatherExplanation):
    hazard: Hazard
    status: Literal["forecast_indicator"] = "forecast_indicator"


class WeatherIntelligence(AdvisorySnapshot):
    forecast_hours: int
    planner: ActivityPlan
    crop_catalog: tuple[CropOption, ...]
    crop_guidance: CropGuidance
    disease_indicators: tuple[DiseaseIndicator, ...]
    hazards: tuple[HazardIndicator, ...]
    incomplete_hazards: tuple[Hazard, ...]
