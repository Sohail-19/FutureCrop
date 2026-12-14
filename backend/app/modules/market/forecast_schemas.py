"""Contracts for reviewed forecasts, withheld decisions, and descriptive history."""

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from ...core.messages import Message
from .schemas import DataSource, Identity, PositivePrice, SeriesIdentity

Horizon = Literal[1, 3, 7]
PointMethod = Literal["last_observed", "trailing_mean_7"]
MAX_REPORT_AGE_DAYS = {1: 3, 3: 4, 7: 7}
MIN_TEST_ORIGINS = {1: 20, 3: 15, 7: 12}
Ratio = Annotated[Decimal, Field(ge=0, le=1, allow_inf_nan=False)]
Amount = Annotated[Decimal, Field(ge=0, le=1_000_000_000, max_digits=14, decimal_places=3, allow_inf_nan=False)]
MetricAmount = Annotated[Decimal, Field(ge=0, le=1_000_000_000, allow_inf_nan=False)]
Label = Annotated[str, Field(min_length=1, max_length=100)]
HorizonQuery = Annotated[int, Field(ge=1, le=366)]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)


class Notice(Message):
    english: str
    hindi: str


class Evaluation(StrictModel):
    test_count: int = Field(ge=1)
    test_first_origin: date
    test_last_target: date
    mae: MetricAmount
    rmse: MetricAmount
    reference_baseline: Label
    reference_mae: MetricAmount
    best_naive_mae: MetricAmount
    fit_median: PositivePrice
    material_shift: bool

    @model_validator(mode="after")
    def ordered(self):
        if self.test_first_origin >= self.test_last_target:
            raise ValueError("The evaluation period is invalid.")
        return self


class Calibration(StrictModel):
    count: int = Field(ge=0)
    tuning_last_target: date
    first_origin: date
    last_target: date
    nominal_coverage: Ratio
    radius: MetricAmount | None = None
    independent_coverage: Ratio | None = None
    independent_count: int = Field(ge=0)
    mean_width: MetricAmount | None = None


class SafePointArtifact(StrictModel):
    version: Literal[1] = 1
    model_id: Identity
    series_id: Identity
    dataset_version: Identity
    horizon_days: Horizon
    method: PointMethod


class ReportTiming(StrictModel):
    date: date
    first_published_at: AwareDatetime
    version_published_at: AwareDatetime

    @model_validator(mode="after")
    def ordered(self):
        if self.version_published_at < self.first_published_at:
            raise ValueError("The report version predates its first publication.")
        return self


class ReleaseReview(StrictModel):
    approval_id: Annotated[str, Field(pattern=r"^[a-zA-Z0-9._-]{1,100}$")]
    approved_at: AwareDatetime
    snapshot_version: Identity
    snapshot_sha256: Identity
    publication_evidence_sha256: Identity
    independent_evaluation_reviewed: Literal[True]
    public_data_and_model_rights_confirmed: Literal[True]
    interval_approved: bool = False
    timings: Annotated[list[ReportTiming], Field(min_length=1, max_length=31)]
    artifact: SafePointArtifact
    artifact_sha256: Identity

    @model_validator(mode="after")
    def unique_report_dates(self):
        if len({item.date for item in self.timings}) != len(self.timings):
            raise ValueError("The release contains duplicate report dates.")
        return self


class ForecastModel(StrictModel):
    model_id: Identity
    version: Identity
    model_type: Label
    model_name: Label
    series: SeriesIdentity
    horizon_days: Horizon
    training_first_date: date
    training_last_date: date
    latest_evaluated_observation: date
    dataset_version: Identity
    dataset_sha256: Identity
    research_artifact_sha256: Identity
    source_eligibility: Literal["local_research_only", "official_source_review_required"]
    evaluation: Evaluation | None = None
    calibration: Calibration | None = None
    release: ReleaseReview | None = None

    @model_validator(mode="after")
    def chronology(self):
        if not self.training_first_date <= self.training_last_date <= self.latest_evaluated_observation:
            raise ValueError("The model training dates are invalid.")
        if self.evaluation and not (
            self.training_last_date < self.evaluation.test_first_origin <= self.evaluation.test_last_target
            <= self.latest_evaluated_observation
        ):
            raise ValueError("The historical evaluation overlaps training or available observations.")
        return self


class RegistryDocument(StrictModel):
    schema_version: Literal[1] = 1
    models: Annotated[list[ForecastModel], Field(max_length=256)]

    @model_validator(mode="after")
    def unique_models(self):
        if (len({(model.series.series_id, model.horizon_days) for model in self.models}) != len(self.models)
                or len({model.model_id for model in self.models}) != len(self.models)):
            raise ValueError("The registry repeats a model or series horizon.")
        return self


class ForecastQuery(StrictModel):
    series_id: Identity
    horizon_days: HorizonQuery


class StatusQuery(StrictModel):
    series_id: Identity | None = None
    horizon_days: HorizonQuery | None = None

    @model_validator(mode="after")
    def horizon_requires_series(self):
        if self.horizon_days is not None and self.series_id is None:
            raise ValueError("A forecast horizon requires a series identifier.")
        return self


class UnavailableForecast(BaseModel):
    status: Literal["unavailable"] = "unavailable"
    series_id: Identity
    horizon_days: int
    reasons: list[Notice]


class LatestObservation(BaseModel):
    date: date
    modal_price: PositivePrice
    first_published_at: AwareDatetime
    version_published_at: AwareDatetime
    age_days: int
    max_age_days: int


class AvailableInterval(BaseModel):
    status: Literal["available"] = "available"
    lower: Annotated[Decimal, Field(ge=0, allow_inf_nan=False)]
    upper: PositivePrice
    nominal_coverage: Ratio
    independent_coverage: Ratio
    calibration_observations: int
    independent_observations: int
    limitation: Notice


class UnavailableInterval(BaseModel):
    status: Literal["unavailable"] = "unavailable"
    reasons: list[Notice]


IntervalResult = Annotated[AvailableInterval | UnavailableInterval, Field(discriminator="status")]


class AvailableForecast(BaseModel):
    status: Literal["available"] = "available"
    series: SeriesIdentity
    origin: AwareDatetime
    latest_observation: LatestObservation
    target_date: date
    horizon_days: Horizon
    predicted_modal_price: PositivePrice
    currency: Literal["INR"] = "INR"
    price_unit: Literal["quintal"] = "quintal"
    model_id: Identity
    model_name: Label
    model_type: Label
    model_version: Identity
    evaluation: Evaluation
    sources: list[DataSource]
    interval: IntervalResult
    limitations: list[Notice]


ForecastResult = Annotated[AvailableForecast | UnavailableForecast, Field(discriminator="status")]


class ModelStatus(BaseModel):
    evidence_stage: Literal["trained_research", "evaluated_historical", "release_reviewed"]
    model_id: Identity
    version: Identity
    model_name: Label
    model_type: Label
    series: SeriesIdentity
    horizon_days: Horizon
    training_first_date: date
    training_last_date: date
    latest_evaluated_observation: date
    dataset_version: Identity
    dataset_sha256: Identity
    artifact_sha256: Identity
    source_eligibility: str
    evaluation: Evaluation | None
    calibration: Calibration | None
    production_release_eligible: bool
    currently_forecastable: bool
    release_blockers: list[Notice]


class ForecastStatus(BaseModel):
    registry: Literal["unconfigured", "invalid", "loaded"]
    registered_models: int
    evaluated_models: int
    release_reviewed_models: int
    production_release_eligible_models: int
    currently_forecastable_models: int
    models: list[ModelStatus]
    reasons: list[Notice]
