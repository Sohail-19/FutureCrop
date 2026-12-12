from datetime import date
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, Field, StringConstraints

Latitude = Annotated[float, Field(ge=-90, le=90, allow_inf_nan=False, strict=True)]
Longitude = Annotated[float, Field(ge=-180, le=180, allow_inf_nan=False, strict=True)]
Temperature = Annotated[float, Field(allow_inf_nan=False, strict=True)]
Amount = Annotated[float, Field(ge=0, allow_inf_nan=False, strict=True)]
Percentage = Annotated[float, Field(ge=0, le=100, strict=True)]
Direction = Annotated[float, Field(ge=0, le=360, strict=True)]
SoilMoisture = Annotated[float, Field(ge=0, le=1, strict=True)]
WeatherCode = Annotated[int, Field(ge=0, le=99, strict=True)]
LocationText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160, strict=True)]


class Coordinates(BaseModel, frozen=True):
    latitude: Latitude
    longitude: Longitude


class WeatherConditions(BaseModel):
    time: AwareDatetime
    temperature_c: Temperature | None
    relative_humidity_percent: Percentage | None
    precipitation_mm: Amount | None
    weather_code: WeatherCode | None
    wind_speed_kmh: Amount | None
    wind_direction_degrees: Direction | None
    wind_gusts_kmh: Amount | None


class CurrentConditions(WeatherConditions):
    interval_seconds: Annotated[int, Field(gt=0, le=3600, strict=True)]
    apparent_temperature_c: Temperature | None
    is_day: bool | None


class HourlyConditions(WeatherConditions):
    apparent_temperature_c: Temperature | None = None
    precipitation_probability_percent: Percentage | None
    soil_temperature_0cm_c: Temperature | None = Field(description="Modeled grid estimate at the soil surface.")
    soil_moisture_0_to_1cm_m3_m3: SoilMoisture | None = Field(description="Modeled volumetric soil moisture estimate at 0–1 cm.")
    reference_et0_mm: Amount | None = Field(description="Reference evapotranspiration for the preceding hour.")


class DailyConditions(BaseModel):
    date: date
    temperature_min_c: Temperature | None
    temperature_max_c: Temperature | None
    precipitation_total_mm: Amount | None
    precipitation_probability_max_percent: Percentage | None
    wind_speed_max_kmh: Amount | None
    wind_gusts_max_kmh: Amount | None
    wind_direction_dominant_degrees: Direction | None
    weather_code: WeatherCode | None
    sunrise: AwareDatetime | None
    sunset: AwareDatetime | None
    reference_et0_mm: Amount | None = Field(description="Reference evapotranspiration summed over the forecast day.")


class ForecastSource(BaseModel):
    name: Literal["Open-Meteo"] = "Open-Meteo"
    url: Literal["https://open-meteo.com/"] = "https://open-meteo.com/"
    license: Literal["CC BY 4.0"] = "CC BY 4.0"
    license_url: Literal["https://creativecommons.org/licenses/by/4.0/"] = "https://creativecommons.org/licenses/by/4.0/"
    changes: Literal["Selected and normalized by FutureCrop."] = "Selected and normalized by FutureCrop."


class LocationSource(ForecastSource):
    data_source: Literal["GeoNames"] = "GeoNames"
    data_source_url: Literal["https://www.geonames.org/"] = "https://www.geonames.org/"


class WeatherLocation(Coordinates):
    id: Annotated[int, Field(gt=0, le=9_007_199_254_740_991, strict=True)]
    name: LocationText
    admin1: LocationText | None = None
    admin2: LocationText | None = None
    admin3: LocationText | None = None
    admin4: LocationText | None = None
    country: LocationText | None = None
    country_code: Literal["IN"]
    timezone: LocationText | None = None


class LocationSearch(BaseModel):
    results: Annotated[tuple[WeatherLocation, ...], Field(max_length=10)]
    attribution: LocationSource = Field(default_factory=LocationSource)


class ForecastValidity(BaseModel):
    hourly_start: AwareDatetime
    hourly_end: AwareDatetime = Field(description="Timestamp of the last hourly forecast sample, inclusive.")
    daily_start: AwareDatetime
    daily_end: AwareDatetime = Field(description="End of the last provider forecast day, exclusive.")


class CacheFreshness(BaseModel):
    hit: bool
    age_seconds: int
    ttl_seconds: int
    expires_at: AwareDatetime


class WeatherForecast(BaseModel):
    requested_coordinates: Coordinates
    grid_coordinates: Coordinates | None
    timezone: str
    daily_utc_offset_seconds: int = Field(description="Fixed UTC offset used by Open-Meteo to aggregate forecast days.")
    provider: ForecastSource
    retrieved_at: AwareDatetime
    model_updated_at: AwareDatetime | None = Field(description="Null because this provider response does not identify its model update time.")
    validity: ForecastValidity
    cache: CacheFreshness
    current: CurrentConditions
    hourly: Annotated[tuple[HourlyConditions, ...], Field(min_length=48, max_length=48)]
    daily: Annotated[tuple[DailyConditions, ...], Field(min_length=7, max_length=7)]
