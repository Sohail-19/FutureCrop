"""Bounded, provider-independent input and evidence contracts for agricultural tools."""

import re
from datetime import date
from typing import Literal

from pydantic import AwareDatetime, ConfigDict, Field, HttpUrl, field_validator, model_validator

from ..crop.fertilizer import FertilizerRequest
from ..crop.schemas import SuitabilityRequest
from ..crop.soil import SoilHealthRequest
from ..market.decisions import DecisionRequest
from ..market.forecast_schemas import HorizonQuery
from ..market.schemas import HistoryQuery, Identity, Selection
from ..schemes.assessment import EligibilityFacts
from ..schemes.schemas import Category
from ..weather.schemas import Coordinates
from .knowledge_contracts import Operation
from .knowledge_records.schema import Contract


class MarketInputs(Selection):
    series_id: Identity | None = None
    start_date: date | None = None
    end_date: date | None = None
    horizon_days: HorizonQuery = 7

    @model_validator(mode="after")
    def ordered_window(self):
        if (self.start_date is None) != (self.end_date is None):
            raise ValueError("Supply both history dates.")
        if self.start_date and self.end_date:
            # Use the same date bounds as the public history API.
            HistoryQuery(series_id=self.series_id or "0" * 64, start_date=self.start_date, end_date=self.end_date)
        return self


class DeviceCoordinates(Coordinates):
    model_config = ConfigDict(extra="forbid")


class ToolInputs(Contract):
    weather_location: str | None = Field(default=None, min_length=2, max_length=80)
    coordinates: DeviceCoordinates | None = None
    use_farm_location: bool = Field(default=False, strict=True)
    crop_site: SuitabilityRequest | None = None
    soil: SoilHealthRequest | None = None
    fertilizer: FertilizerRequest | None = None
    market: MarketInputs | None = None
    decision: DecisionRequest | None = None
    scheme_id: str | None = Field(default=None, pattern=r"^[a-z][a-z0-9-]{1,79}$")
    scheme_category: Category | None = None
    scheme_query: str | None = Field(default=None, min_length=2, max_length=80)
    scheme_scope: Literal["central", "state"] | None = None
    eligibility: EligibilityFacts | None = None

    @field_validator("weather_location")
    @classmethod
    def public_place(cls, value: str | None) -> str | None:
        if value and (not re.fullmatch(r"[^\W\d_][^\d@:/<>&?#]{1,79}", value)
                      or not value.isprintable()):
            raise ValueError("Supply a public place name.")
        return value.strip() if value else None

    @model_validator(mode="after")
    def one_location(self):
        if sum(map(bool, (self.weather_location, self.coordinates, self.use_farm_location))) > 1:
            raise ValueError("Choose one weather location.")
        if self.eligibility is not None and not self.scheme_id:
            raise ValueError("Choose a scheme before supplying screening facts.")
        return self

    @property
    def private(self) -> bool:
        return any(item is not None for item in (self.coordinates, self.crop_site, self.soil, self.fertilizer,
                                                  self.decision, self.eligibility)) or self.use_farm_location


class EvidenceSource(Contract):
    name: str = Field(min_length=1, max_length=300)
    url: HttpUrl | None = None

    @field_validator("url")
    @classmethod
    def https_only(cls, url):
        if url and (url.scheme != "https" or url.username is not None or url.password is not None or url.port != 443):
            raise ValueError("Use an approved HTTPS source link.")
        return url


class ModuleFact(Contract):
    label: str = Field(min_length=1, max_length=200)
    value: str | None = Field(default=None, max_length=700)
    unit: str | None = Field(default=None, max_length=80)


ResultStatus = Literal["available", "missing_inputs", "ambiguous", "blocked", "unavailable", "no_data", "stale"]


class ModuleEvidence(Contract):
    evidence_id: str = Field(pattern=r"^module-[a-f0-9]{32}$")
    operation: Operation
    status: ResultStatus
    title: str = Field(min_length=1, max_length=300)
    summary: str | None = Field(default=None, min_length=1, max_length=700)
    facts: tuple[ModuleFact, ...] = Field(default=(), max_length=24)
    sources: tuple[EvidenceSource, ...] = Field(default=(), max_length=5)
    observed_at: date | AwareDatetime | None = None
    retrieved_at: AwareDatetime
    valid_until: AwareDatetime | None = None
    timezone: str | None = None
    public_place: str | None = Field(default=None, max_length=80)
    freshness: str | None = None
    limitations: tuple[str, ...] = Field(default=(), max_length=6)
