from typing import Annotated, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from ...core.messages import TranslatedResponse
from ..profiles.schemas import Season, SoilType

CropId = Literal["rice", "wheat", "maize", "mustard", "potato", "cotton", "sugarcane"]
Source = Literal["manual", "farm_profile", "laboratory_test", "field_observation", "weather_forecast", "weather_grid", "historical_climate"]
Month = Annotated[int, Field(strict=True, ge=1, le=12)]
SoilPH = Annotated[float, Field(strict=True, ge=0, le=14)]
AirTemperature = Annotated[float, Field(strict=True, ge=-100, le=100)]
Rainfall = Annotated[float, Field(strict=True, ge=0)]
Place = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Texture = Literal["sandy_loam", "clay_loam", "silt_loam", "silty_clay_loam"]
FieldSoil = SoilType | Texture


class CropInput(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, hide_input_in_errors=True)


T = TypeVar("T")


class Reading(CropInput, Generic[T]):
    value: T
    source: Source


class Location(CropInput):
    state: Place
    zone: Literal["plains", "hills"] | None = None
    source: Source


class PHReading(Reading[SoilPH]):
    # A saved profile provides the value. The caller confirms it came from a laboratory.
    laboratory_confirmed: bool = Field(default=False, strict=True)


class TemperatureReading(Reading[AirTemperature]):
    period: Literal["daily_mean", "instantaneous", "daily_minimum", "daily_maximum"]
    crop_stage: Literal["vegetative", "establishment", "reproductive", "maturity", "unknown"]


class RainfallReading(Reading[Rainfall]):
    period: Literal["hour", "day", "seven_day_forecast", "growing_season", "year"]


class AssessmentSite(CropInput):
    location: Location | None = None
    season: Reading[Season] | None = None
    planting_month: Reading[Month] | None = None
    soil_ph: PHReading | None = None
    soil_type: Reading[FieldSoil] | None = None
    well_drained: Reading[Annotated[bool, Field(strict=True)]] | None = None
    air_temperature_c: TemperatureReading | None = None
    rainfall_mm: RainfallReading | None = None


class SuitabilityRequest(CropInput):
    site: AssessmentSite
    crops: Annotated[list[CropId], Field(min_length=1, max_length=7)] | None = None

    @field_validator("crops")
    @classmethod
    def unique_crops(cls, crops):
        if crops is not None and len(set(crops)) != len(crops):
            raise ValueError("Crop IDs must be unique.")
        return crops


class CropPredictionRequest(CropInput):
    site: AssessmentSite


class CropModelStatus(BaseModel):
    prediction_available: Literal[False] = False
    production_eligible: Literal[False] = False
    educational_benchmark: Literal["offline_only"] = "offline_only"
    blockers: tuple[str, ...] = (
        "data_provenance_and_rights", "feature_measurement_definitions", "representative_crop_coverage",
        "independent_field_validation",
    )


class SourceReference(BaseModel):
    title: str
    url: str


class CatalogEntry(TranslatedResponse):
    crop: CropId
    region: str
    season: str
    planting_months: tuple[int, ...] | None
    growing_season: str | None
    temperature: str
    vegetative_daily_mean_c: tuple[float, float] | None
    soils: str
    soil_types: tuple[str, ...]
    ph_range: tuple[float, float] | None
    drainage: bool | None
    water: str
    limitation: str
    sources: tuple[SourceReference, ...]


class CropCatalog(BaseModel):
    reference_version: str
    crops: list[CatalogEntry]


FactorStatus = Literal["within_reference", "outside_reference", "missing_input", "incompatible_input", "not_assessed", "reference_only"]


class Factor(TranslatedResponse):
    name: str
    status: FactorStatus
    reason: str
    source: Source | None = None
    input_value: str | float | int | bool | None = None
    weight: int = 0


class EvidenceCoverage(BaseModel):
    applicable_factors: list[str]
    evaluated_factors: list[str]
    applicable_weight: int
    evaluated_weight: int
    matched_weight: int


class CropAssessment(TranslatedResponse):
    crop: CropId
    status: Literal["scored", "insufficient_information", "outside_reference_scope"]
    score: Annotated[float, Field(ge=0, le=100)] | None
    factors: list[Factor]
    matched_conditions: list[str]
    unmatched_conditions: list[str]
    missing_inputs: list[str]
    coverage: EvidenceCoverage
    sources: tuple[SourceReference, ...]
    limitations: tuple[str, ...]


class RankedMatch(BaseModel):
    crop: CropId
    score: float


class SuitabilityResponse(BaseModel):
    reference_version: str
    assessments: list[CropAssessment]
    ranked_matches: Annotated[list[RankedMatch], Field(max_length=3)]
    ranking_status: Literal["ranked", "insufficient_comparable_evidence", "different_evidence_coverage"]
