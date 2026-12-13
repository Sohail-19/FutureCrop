from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from math import fsum
from operator import ge, gt, le
from zoneinfo import ZoneInfo

from ...core.messages import message
from .advisory_rules import RULES, Decision, Rule
from .advisory_schemas import (
    ActivityAdvisory, AdvisoryEvidence, AdvisoryPeriod, Metric as M, Suitability as S, WeatherAdvisories,
)
from .schemas import HourlyConditions, WeatherForecast

HOUR = timedelta(hours=1)
LOOKAHEAD_HOURS = 24
_OPERATORS = {"gt": gt, "gte": ge, "lte": le}
_METRICS = {
    M.RAIN: ("precipitation_mm", "mm", fsum),
    M.RAIN_PEAK: ("precipitation_mm", "mm", max),
    M.RAIN_CHANCE: ("precipitation_probability_percent", "%", max),
    M.AIR_LOW: ("temperature_c", "°C", min),
    M.AIR_HIGH: ("temperature_c", "°C", max),
    M.SOIL_LOW: ("soil_temperature_0cm_c", "°C", min),
    M.SOIL_HIGH: ("soil_temperature_0cm_c", "°C", max),
    M.SOIL_MOISTURE: ("soil_moisture_0_to_1cm_m3_m3", "m³/m³", min),
    M.ET0: ("reference_et0_mm", "mm", fsum),
    M.HUMIDITY_LOW: ("relative_humidity_percent", "%", min),
    M.HUMIDITY_HIGH: ("relative_humidity_percent", "%", max),
    M.WIND_LOW: ("wind_speed_kmh", "km/h", min),
    M.WIND_HIGH: ("wind_speed_kmh", "km/h", max),
    M.GUST: ("wind_gusts_kmh", "km/h", max),
}
_SOIL = {M.SOIL_LOW, M.SOIL_HIGH, M.SOIL_MOISTURE}


def _aggregate(hours: tuple[HourlyConditions, ...], field: str, reduce: Callable) -> float | None:
    values = [getattr(hour, field) for hour in hours]
    if any(value is None for value in values):
        return None
    return reduce(values)


def interval_start(hour: HourlyConditions) -> datetime:
    # Precipitation and ET₀ belong to the hour ending at the sample timestamp.
    return hour.time.astimezone(timezone.utc) - HOUR


def candidate_windows(hours: tuple[HourlyConditions, ...], length: int):
    for offset in range(len(hours) - length + 1):
        window = hours[offset:offset + length]
        if window[-1].time.astimezone(timezone.utc) - interval_start(window[0]) == length * HOUR:
            yield window


def _select_decision(rule: Rule, values: dict[M, float]) -> Decision:
    complete = all(metric in values for metric in rule.required)
    for decision in rule.decisions:
        if not complete and decision.status != S.UNFAVORABLE:
            continue
        if all(
            check.metric in values and _OPERATORS[check.comparison](values[check.metric], check.value)
            for check in decision.thresholds
        ):
            return decision
    if complete:
        return rule.clear
    return Decision(S.INSUFFICIENT, message("check_the_forecast_and_field_conditions_before", "Check the forecast and field conditions before planning."),
                    message("one_or_more_weather_inputs_for_this", "One or more weather inputs for this activity are unavailable in this period."))


def _result(rule: Rule, decision: Decision, period: AdvisoryPeriod | None, evidence: tuple[AdvisoryEvidence, ...]):
    observed = {reading.metric for reading in evidence}
    return ActivityAdvisory(
        category=rule.category, status=decision.status, recommendation=decision.recommendation,
        explanation=decision.explanation, period=period, evidence=evidence,
        missing_weather=tuple(metric for metric in (*rule.required, *rule.optional) if metric not in observed),
        limitations=rule.limitations, rule_id=rule.id, rule_version=rule.version, sources=rule.sources,
        matched_screening_thresholds=decision.thresholds,
    )


def window_period(window: tuple[HourlyConditions, ...], zone: ZoneInfo) -> AdvisoryPeriod:
    return AdvisoryPeriod(start=interval_start(window[0]).astimezone(zone), end=window[-1].time.astimezone(zone))


def evaluate_window(rule: Rule, window: tuple[HourlyConditions, ...], zone: ZoneInfo) -> tuple[Decision, ActivityAdvisory]:
    evidence = []
    for metric in (*rule.required, *rule.optional):
        field, unit, reduce = _METRICS[metric]
        value = _aggregate(window, field, reduce)
        if value is not None:
            evidence.append(AdvisoryEvidence(metric=metric, value=value, unit=unit, soil_estimate=metric in _SOIL))

    decision = _select_decision(rule, {reading.metric: reading.value for reading in evidence})
    return decision, _result(rule, decision, window_period(window, zone), tuple(evidence))


def _screen(rule: Rule, hours: tuple[HourlyConditions, ...], zone: ZoneInfo, expired: bool) -> ActivityAdvisory:
    # Prefer the first clear window. When none qualifies, prefer a complete caution
    # window, then missing coverage, then report a representative unfavorable period.
    alternatives: dict[S, ActivityAdvisory] = {}
    for window in candidate_windows(hours, rule.hours):
        decision, result = evaluate_window(rule, window, zone)
        if decision is rule.clear:
            return result
        alternatives.setdefault(decision.status, result)

    for status in (S.CAUTION, S.INSUFFICIENT, S.UNFAVORABLE):
        if status in alternatives:
            return alternatives[status]

    explanation = (message("the_forecast_snapshot_has_expired", "The forecast snapshot has expired.") if expired
                   else message("no_upcoming_period", "No complete upcoming {hours}-hour forecast period is available for this activity.", hours=rule.hours))
    return _result(
        rule, Decision(S.INSUFFICIENT, message("refresh_the_forecast_before_planning_this_activity", "Refresh the forecast before planning this activity."), explanation), None, (),
    )


def upcoming_hours(forecast: WeatherForecast, now: datetime, zone: ZoneInfo, limit: int) -> tuple[HourlyConditions, ...]:
    if now >= forecast.cache.expires_at:
        return ()
    local_now = now.astimezone(zone)
    # Work on instants to retain repeated local hours and skip nonexistent DST hours.
    first = local_now.replace(minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    if first < now:
        first += HOUR
    end = first + limit * HOUR
    return tuple(hour for hour in forecast.hourly if first <= interval_start(hour) < end)


def evaluate_advisories(forecast: WeatherForecast, now: datetime) -> WeatherAdvisories:
    """Evaluate weather-only rules on complete future intervals from one forecast snapshot."""
    zone = ZoneInfo(forecast.timezone)
    expired = now >= forecast.cache.expires_at
    hours = upcoming_hours(forecast, now, zone, LOOKAHEAD_HOURS)
    return WeatherAdvisories(
        requested_coordinates=forecast.requested_coordinates, timezone=forecast.timezone, provider=forecast.provider,
        retrieved_at=forecast.retrieved_at, evaluated_at=now, cache=forecast.cache,
        advisories=tuple(_screen(rule, hours, zone, expired) for rule in RULES),
    )
