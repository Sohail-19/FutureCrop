from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, computed_field

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Place = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Phone = Annotated[str, StringConstraints(strip_whitespace=True, max_length=28, pattern=r"^\+?[0-9][0-9 .()\-]{4,26}[0-9]$")]
CropName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]
NpkReading = Annotated[float, Field(strict=True, ge=0, le=1_000_000)]
AreaUnit = Literal["ha", "acre", "m2"]
SoilType = Literal["sandy", "loamy", "clayey", "silty", "alluvial", "black", "red", "laterite", "other"]
Irrigation = Literal["rainfed", "drip", "sprinkler", "surface", "other"]
Season = Literal["kharif", "rabi", "zaid", "other"]
HECTARES_PER_UNIT: dict[AreaUnit, float] = {"ha": 1, "acre": 0.40468564224, "m2": 0.0001}


class ProfileInput(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, hide_input_in_errors=True)


class FarmerInput(ProfileInput):
    full_name: Name
    preferred_language: Literal["en", "hi"]
    state: Place | None = None
    district: Place | None = None
    phone: Phone | None = None
    years_farming: Annotated[int, Field(strict=True, ge=0, le=100)] | None = None


class FarmCoordinates(ProfileInput):
    latitude: Annotated[float, Field(strict=True, ge=-90, le=90)]
    longitude: Annotated[float, Field(strict=True, ge=-180, le=180)]


class SoilMeasurements(ProfileInput):
    nitrogen_mg_kg: NpkReading | None = None
    phosphorus_mg_kg: NpkReading | None = None
    potassium_mg_kg: NpkReading | None = None
    ph: Annotated[float, Field(strict=True, ge=0, le=14)] | None = None


class FarmInput(ProfileInput):
    farm_name: Name
    coordinates: FarmCoordinates | None = None
    state: Place | None = None
    district: Place | None = None
    locality: Place | None = None
    area: Annotated[float, Field(strict=True, gt=0, le=1_000_000_000)]
    area_unit: AreaUnit
    soil_type: SoilType | None = None
    soil_measurements: SoilMeasurements = Field(default_factory=SoilMeasurements)
    irrigation_method: Irrigation | None = None
    current_crops: Annotated[list[CropName], Field(max_length=12)] = Field(default_factory=list)
    growing_season: Season | None = None


class FarmerProfile(FarmerInput):
    created_at: AwareDatetime
    updated_at: AwareDatetime


class FarmProfile(FarmInput):
    created_at: AwareDatetime
    updated_at: AwareDatetime

    @computed_field
    @property
    def area_hectares(self) -> float:
        return self.area * HECTARES_PER_UNIT[self.area_unit]


class FarmDeletion(BaseModel):
    deleted: Literal[True] = True
