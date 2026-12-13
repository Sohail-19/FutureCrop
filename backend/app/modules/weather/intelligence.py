from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from .advisories import HOUR, candidate_windows, evaluate_window, interval_start, upcoming_hours
from .advisory_rules import RULES
from .advisory_schemas import Category, Suitability
from .crop_weather import CROP_CATALOG, crop_guidance, potato_disease
from .intelligence_schemas import ActivityPlan, PlannerWindow, WeatherIntelligence
from .schemas import HourlyConditions, WeatherForecast
from .weather_hazards import evaluate_hazards

_PLAN_ORDER = {
    Suitability.FAVORABLE: 0, Suitability.CAUTION: 1, Suitability.INSUFFICIENT: 2, Suitability.UNFAVORABLE: 3,
}


def plan_activity(activity: Category, hours: tuple[HourlyConditions, ...], zone: ZoneInfo) -> ActivityPlan:
    rule = next(rule for rule in RULES if rule.category == activity)
    candidates = []
    incomplete = 0
    for window in candidate_windows(hours, rule.hours):
        decision, result = evaluate_window(rule, window, zone)
        incomplete += result.status == Suitability.INSUFFICIENT
        # A clear spray screen remains caution. Within caution, rank such windows
        # ahead of windows with a positive warning, then prefer an earlier start.
        candidates.append((_PLAN_ORDER[result.status], decision is not rule.clear, interval_start(window[0]), result))

    selected = []
    starts = []
    separation = min(rule.hours, 6) * HOUR
    for _, _, start, result in sorted(candidates, key=lambda entry: entry[:3]):
        if any(abs(start - prior) < separation for prior in starts):
            continue
        selected.append(PlannerWindow(**result.model_dump(), rank=len(selected) + 1, duration_hours=rule.hours))
        starts.append(start)
        if len(selected) == 8:
            break
    return ActivityPlan(activity=activity, duration_hours=rule.hours, assessed_windows=len(candidates),
                        incomplete_windows=incomplete, windows=tuple(selected))


def evaluate_intelligence(
    forecast: WeatherForecast, now: datetime, activity: Category, crop: str | None, stage: str | None,
) -> WeatherIntelligence:
    zone = ZoneInfo(forecast.timezone)
    hours = upcoming_hours(forecast, now, zone, 48)
    hazards, incomplete = evaluate_hazards(hours, zone)
    return WeatherIntelligence(
        requested_coordinates=forecast.requested_coordinates, timezone=forecast.timezone,
        provider=forecast.provider, retrieved_at=forecast.retrieved_at, evaluated_at=now.astimezone(timezone.utc),
        cache=forecast.cache, forecast_hours=len(hours), planner=plan_activity(activity, hours, zone),
        crop_catalog=CROP_CATALOG, crop_guidance=crop_guidance(crop, stage, hours, zone),
        disease_indicators=(potato_disease(stage, hours, zone),) if crop == "potato" else (),
        hazards=hazards, incomplete_hazards=incomplete,
    )
