from enum import StrEnum
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, Field, HttpUrl

from ...core.messages import TranslatedResponse
from .schemas import CacheFreshness, Coordinates, ForecastSource, Temperature


class Category(StrEnum):
    IRRIGATION = "irrigation"
    SOWING = "sowing"
    HARVESTING = "harvesting"
    SPRAYING = "pesticide_spraying"
    FERTILIZER = "fertilizer"


class Suitability(StrEnum):
    FAVORABLE = "potentially_favorable"
    CAUTION = "caution"
    UNFAVORABLE = "unfavorable"
    INSUFFICIENT = "insufficient_data"


class Metric(StrEnum):
    RAIN = "rain_total"
    RAIN_PEAK = "rain_peak"
    RAIN_CHANCE = "rain_probability_peak"
    AIR_LOW = "air_temperature_min"
    AIR_HIGH = "air_temperature_max"
    SOIL_LOW = "soil_temperature_min"
    SOIL_HIGH = "soil_temperature_max"
    SOIL_MOISTURE = "soil_moisture_min"
    ET0 = "reference_et0_total"
    HUMIDITY_LOW = "humidity_min"
    HUMIDITY_HIGH = "humidity_max"
    WIND_LOW = "wind_min"
    WIND_HIGH = "wind_max"
    GUST = "gust_max"


class AdvisoryEvidence(BaseModel):
    metric: Metric
    value: Temperature
    unit: Literal["mm", "%", "°C", "km/h", "m³/m³"]
    soil_estimate: bool = False


class ScreeningThreshold(BaseModel, frozen=True):
    metric: Metric
    comparison: Literal["gt", "gte", "lte"]
    value: Temperature


class RuleSource(TranslatedResponse, frozen=True):
    title: str
    url: HttpUrl


class AdvisoryPeriod(BaseModel):
    start: AwareDatetime
    end: AwareDatetime


class ActivityAdvisory(TranslatedResponse):
    category: Category
    status: Suitability
    recommendation: str
    explanation: str
    period: AdvisoryPeriod | None
    evidence: tuple[AdvisoryEvidence, ...]
    missing_weather: tuple[Metric, ...]
    limitations: tuple[str, ...]
    rule_id: str
    rule_version: int
    sources: tuple[RuleSource, ...]
    matched_screening_thresholds: tuple[ScreeningThreshold, ...]


class AdvisorySnapshot(BaseModel):
    requested_coordinates: Coordinates
    timezone: str
    provider: ForecastSource
    retrieved_at: AwareDatetime
    evaluated_at: AwareDatetime
    cache: CacheFreshness


class WeatherAdvisories(AdvisorySnapshot):
    advisories: Annotated[tuple[ActivityAdvisory, ...], Field(min_length=5, max_length=5)]
