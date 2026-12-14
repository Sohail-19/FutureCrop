"""Fail-closed market forecasting with a pinned plain-JSON release boundary."""

import hashlib
import re
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from decimal import Decimal
from statistics import median
from typing import Literal

from fastapi import HTTPException

from ...core.config import BACKEND_ENV_FILE, Settings
from .forecast_schemas import (
    MAX_REPORT_AGE_DAYS, MIN_TEST_ORIGINS, AvailableForecast, AvailableInterval, ForecastModel, ForecastResult,
    ForecastStatus, IntervalResult, LatestObservation, ModelStatus, Notice, RegistryDocument, SafePointArtifact, StatusQuery,
    UnavailableForecast, UnavailableInterval,
)
from .notices import notice
from .observations import INDIA, stable_json
from .repository import MarketRepository
from .schemas import HistoryQuery, SeriesIdentity
from .sources import DMI_PRICE

MAX_REGISTRY_BYTES = 1_048_576
MAX_EVALUATION_AGE_DAYS = 90
MAX_SHIFT_RATIO = Decimal("0.20")


def artifact_digest(artifact: SafePointArtifact) -> str:
    return hashlib.sha256(stable_json(artifact.model_dump(mode="json"))).hexdigest()


@dataclass(frozen=True)
class ForecastRegistry:
    status: Literal["unconfigured", "invalid", "loaded"]
    models: dict[tuple[str, int], ForecastModel]

    @classmethod
    def load(cls, settings: Settings) -> "ForecastRegistry":
        path, expected = settings.market_forecast_registry_path, settings.market_forecast_registry_sha256
        if path is None:
            return cls("unconfigured", {})
        if not expected or not re.fullmatch(r"[\da-fA-F]{64}", expected, re.ASCII):
            return cls("invalid", {})
        try:
            path = (BACKEND_ENV_FILE.parent / path).resolve(strict=True)
            if not path.is_file() or path.stat().st_size > MAX_REGISTRY_BYTES:
                return cls("invalid", {})
            with path.open("rb") as file:
                contents = file.read(MAX_REGISTRY_BYTES + 1)
            if len(contents) > MAX_REGISTRY_BYTES or hashlib.sha256(contents).hexdigest() != expected.lower():
                return cls("invalid", {})
            document = RegistryDocument.model_validate_json(contents)
            return cls("loaded", {(entry.series.series_id, entry.horizon_days): entry for entry in document.models})
        except (OSError, RuntimeError, ValueError):
            return cls("invalid", {})


def _verified_identity(series: SeriesIdentity) -> bool:
    return (series.currency == "INR" and series.price_unit == "quintal"
            and series.price_unit_verified and series.price_definition == DMI_PRICE)


def _review_blockers(entry: ForecastModel, origin: datetime) -> list[Notice]:
    review, evaluation = entry.release, entry.evaluation
    reasons = []
    if review is None or review.approved_at > origin:
        reasons.append(notice("release_not_approved"))
    if (evaluation is None or evaluation.test_count < MIN_TEST_ORIGINS[entry.horizon_days]
            or not 0 <= (origin.date() - evaluation.test_last_target).days <= MAX_EVALUATION_AGE_DAYS
            or review is not None and review.approved_at.astimezone(INDIA).date() < evaluation.test_last_target):
        reasons.append(notice("evaluation_unavailable"))
    if evaluation and evaluation.mae > evaluation.best_naive_mae:
        reasons.append(notice("baseline_underperformance"))
    if review is None:
        return reasons
    if entry.source_eligibility != "official_source_review_required" or not _verified_identity(entry.series):
        reasons.append(notice("incompatible_series"))
    artifact = review.artifact
    if (
        artifact_digest(artifact) != review.artifact_sha256 or artifact.model_id != entry.model_id
        or artifact.series_id != entry.series.series_id or artifact.horizon_days != entry.horizon_days
        or artifact.dataset_version != entry.dataset_version
    ):
        reasons.append(notice("artifact_integrity_failed"))
    if artifact.method != entry.model_name or (
        (entry.model_type, artifact.method) not in {("last_observed", "last_observed"), ("moving_average", "trailing_mean_7")}
    ):
        reasons.append(notice("unsupported_model"))
    return reasons


def _interval(entry: ForecastModel, price: Decimal, prices: list[Decimal]) -> IntervalResult:
    review, cal, evaluation = entry.release, entry.calibration, entry.evaluation
    if not review.interval_approved:
        return UnavailableInterval(reasons=[notice("interval_not_approved")])
    if (cal is None or cal.count < 30 or cal.independent_count < 30 or cal.independent_coverage is None
            or cal.independent_count != evaluation.test_count):
        return UnavailableInterval(reasons=[notice("insufficient_calibration")])
    if (
        cal.nominal_coverage != Decimal(".80") or cal.independent_coverage < Decimal(".75")
        or cal.radius is None or cal.radius <= 0 or 2 * cal.radius > evaluation.fit_median
        or not cal.mean_width or cal.mean_width > 2 * cal.radius + Decimal("0.01")
        or not cal.tuning_last_target < cal.first_origin < cal.last_target < evaluation.test_first_origin
    ):
        return UnavailableInterval(reasons=[notice("unreliable_calibration")])
    if len(prices) < 3:
        return UnavailableInterval(reasons=[notice("features_unavailable")])
    if evaluation.material_shift or abs(median(prices) / evaluation.fit_median - 1) > MAX_SHIFT_RATIO:
        return UnavailableInterval(reasons=[notice("distribution_shift")])
    return AvailableInterval(
        lower=max(Decimal(0), price - cal.radius), upper=price + cal.radius, nominal_coverage=cal.nominal_coverage,
        independent_coverage=cal.independent_coverage, calibration_observations=cal.count,
        independent_observations=cal.independent_count, limitation=notice("interval_estimate"),
    )


class ForecastService:
    def __init__(self, registry: ForecastRegistry, repository: MarketRepository):
        self.registry = registry
        self.repository = repository

    @staticmethod
    def _origin(now: datetime) -> datetime:
        return datetime.combine(now.astimezone(INDIA).date(), time.min, tzinfo=INDIA)

    def get(self, series_id: str, horizon: int, *, research_visible: bool = False,
            now: datetime | None = None) -> ForecastResult:
        origin = self._origin(now or datetime.now(INDIA))
        entry = self.registry.models.get((series_id, horizon))
        if horizon not in MAX_REPORT_AGE_DAYS:
            reasons = [notice("unsupported_horizon")]
        elif self.registry.status != "loaded":
            reasons = [notice("registry_invalid" if self.registry.status == "invalid" else "registry_unconfigured")]
        elif entry is None or entry.release is None and not research_visible:
            reasons = [notice("model_unavailable")]
        else:
            return self._quote(entry, origin)
        return UnavailableForecast(series_id=series_id, horizon_days=horizon, reasons=reasons)

    def _quote(self, entry: ForecastModel, origin: datetime) -> ForecastResult:
        horizon, series_id = entry.horizon_days, entry.series.series_id
        max_age = MAX_REPORT_AGE_DAYS[horizon]
        reasons = _review_blockers(entry, origin)
        review = entry.release
        if not reasons and self.repository.state != "public":
            reasons.append(notice("snapshot_unavailable"))
        if reasons:
            if review is None:
                if (origin.date() - entry.latest_evaluated_observation).days > max_age:
                    reasons.append(notice("stale_observations", max_days=max_age))
                reasons.append(notice("publication_timing_unverified"))
            return UnavailableForecast(series_id=series_id, horizon_days=horizon, reasons=reasons)
        if (self.repository.metadata.dataset_version != review.snapshot_version
                or self.repository.verified_sha256 != review.snapshot_sha256):
            return UnavailableForecast(series_id=series_id, horizon_days=horizon, reasons=[notice("snapshot_unavailable")])
        try:
            history = self.repository.history(HistoryQuery(
                series_id=series_id, start_date=origin.date() - timedelta(days=7),
                end_date=origin.date() - timedelta(days=1), limit=7,
            ))
        except HTTPException as error:
            error_code = "incompatible_series" if error.status_code == 404 else "snapshot_unavailable"
            return UnavailableForecast(series_id=series_id, horizon_days=horizon, reasons=[notice(error_code)])
        if history.series.series != entry.series or not _verified_identity(history.series.series):
            reasons.append(notice("incompatible_series"))
        elif not history.records or (origin.date() - history.records[-1].observation_date).days > max_age:
            reasons.append(notice("stale_observations", max_days=max_age))
        elif not history.sources or any(source.public_display != "approved_snapshot" for source in history.sources):
            reasons.append(notice("snapshot_unavailable"))
        timings = {item.date: item for item in review.timings}
        if not reasons and any(
            (item := timings.get(row.observation_date)) is None or item.version_published_at >= origin
            or item.first_published_at.astimezone(INDIA).date() < row.observation_date for row in history.records
        ):
            reasons.append(notice("publication_timing_unverified"))
        if not reasons and review.artifact.method == "trailing_mean_7" and len(history.records) < 4:
            reasons.append(notice("features_unavailable"))
        if reasons:
            return UnavailableForecast(series_id=series_id, horizon_days=horizon, reasons=reasons)
        latest = history.records[-1]
        timing = timings[latest.observation_date]
        prices = [row.modal_price for row in history.records]
        point = latest.modal_price if review.artifact.method == "last_observed" else sum(prices) / len(prices)
        return AvailableForecast(
            series=entry.series, origin=origin, target_date=origin.date() + timedelta(days=horizon),
            latest_observation=LatestObservation(
                date=latest.observation_date, modal_price=latest.modal_price, first_published_at=timing.first_published_at,
                version_published_at=timing.version_published_at, age_days=(origin.date() - latest.observation_date).days,
                max_age_days=max_age,
            ),
            horizon_days=horizon, predicted_modal_price=point, model_id=entry.model_id, model_name=entry.model_name,
            model_type=entry.model_type, model_version=entry.version, evaluation=entry.evaluation, sources=history.sources,
            interval=_interval(entry, point, prices), limitations=[notice("forecast_estimate")],
        )

    def status(self, query: StatusQuery, *, research_visible: bool, now: datetime | None = None) -> ForecastStatus:
        origin = self._origin(now or datetime.now(INDIA))
        entries = list(self.registry.models.values())
        models, available_count, eligible_count = [], 0, 0
        availability_blockers: dict[bytes, Notice] = {}
        reasons = []
        for entry in entries:
            reasons_for_entry = _review_blockers(entry, origin)
            eligible = not reasons_for_entry
            eligible_count += int(eligible)
            response = self._quote(entry, origin) if eligible or entry.release is None and research_visible else None
            available = isinstance(response, AvailableForecast)
            available_count += int(available)
            if eligible and isinstance(response, UnavailableForecast):
                for reason in response.reasons:
                    availability_blockers[stable_json([reason.key, reason.params])] = reason
            selected = ((query.series_id is None or query.series_id == entry.series.series_id)
                        and (query.horizon_days is None or query.horizon_days == entry.horizon_days))
            if selected and (research_visible or eligible and self.repository.state == "public"):
                models.append(ModelStatus(
                    evidence_stage="release_reviewed" if entry.release else "evaluated_historical" if entry.evaluation
                    else "trained_research",
                    model_id=entry.model_id, version=entry.version, model_name=entry.model_name, model_type=entry.model_type,
                    series=entry.series, horizon_days=entry.horizon_days, training_first_date=entry.training_first_date,
                    training_last_date=entry.training_last_date, latest_evaluated_observation=entry.latest_evaluated_observation,
                    dataset_version=entry.dataset_version, dataset_sha256=entry.dataset_sha256,
                    artifact_sha256=entry.release.artifact_sha256 if entry.release else entry.research_artifact_sha256,
                    source_eligibility=entry.source_eligibility, evaluation=entry.evaluation, calibration=entry.calibration,
                    production_release_eligible=eligible, currently_forecastable=available,
                    release_blockers=response.reasons if isinstance(response, UnavailableForecast) else reasons_for_entry,
                ))
        if query.series_id is not None and query.horizon_days is not None and not models:
            result = self.get(query.series_id, query.horizon_days, research_visible=research_visible, now=origin)
            reasons = result.reasons if isinstance(result, UnavailableForecast) else []
        elif self.registry.status != "loaded":
            reasons = [notice("registry_invalid" if self.registry.status == "invalid" else "registry_unconfigured")]
        elif not eligible_count:
            reasons = [notice("release_not_approved")]
        elif not available_count:
            reasons = list(availability_blockers.values())
        return ForecastStatus(
            registry=self.registry.status, registered_models=len(entries),
            evaluated_models=sum(entry.evaluation is not None for entry in entries),
            release_reviewed_models=sum(entry.release is not None for entry in entries),
            production_release_eligible_models=eligible_count, currently_forecastable_models=available_count,
            models=models, reasons=reasons,
        )
