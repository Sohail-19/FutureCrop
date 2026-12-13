from dataclasses import dataclass
from math import fsum
from zoneinfo import ZoneInfo

from ...core.messages import message
from .advisories import HOUR, candidate_windows, interval_start, window_period
from .advisory_rules import IMD_RAIN
from .advisory_schemas import RuleSource
from .intelligence_schemas import Hazard, HazardIndicator, WeatherReading
from .schemas import HourlyConditions

IMD_CRITERIA = RuleSource(
    title=message("imd_definitions_for_rain_temperature_and_storms", "IMD · Definitions for rain, temperature and storms"),
    url="https://mausam.imd.gov.in/Forecast/marquee_data/Press%20Release%2010.06.2025.pdf#page=15",
)
WMO_FORECAST = RuleSource(title=message("open_meteo_forecast_weather_codes", "Open-Meteo · Forecast weather codes"), url="https://open-meteo.com/en/docs#weather_variable_documentation")
RAIN_BENCHMARK_MM = 64.5
THUNDER_CODES = {95, 96, 99}


@dataclass(frozen=True)
class HourlyHazard:
    hazard: Hazard
    title: str
    explanation: str
    recommendation: str
    limitations: str


_HOURLY_HAZARDS = (
    HourlyHazard(Hazard.WIND, message("strong_wind_or_gusts", "Strong wind or gusts"), message("sustained_wind_reached_30_km_h_or", "Sustained wind reached 30 km/h or gusts reached 40 km/h."),
                 message("check_trellises_and_covers_pause_spraying_and", "Check trellises and covers. Pause spraying and exposed work when field conditions warrant."),
                 message("these_are_futurecrop_thresholds_an_imd_squall", "These are FutureCrop thresholds. An IMD squall also depends on a sudden rise and duration.")),
    HourlyHazard(Hazard.THUNDER, message("thunderstorm_signal", "Thunderstorm signal"), message("the_forecast_contains_an_open_meteo_thunderstorm", "The forecast contains an Open-Meteo thunderstorm code."),
                 message("review_imd_updates_and_move_outdoor_work", "Review IMD updates and move outdoor work to a suitable time. Seek shelter if thunder is heard."),
                 message("a_modeled_thunderstorm_code_cannot_locate_or", "A modeled thunderstorm code cannot locate or confirm lightning or hail at a field.")),
    HourlyHazard(Hazard.HEAT, message("high_air_temperature", "High air temperature"), message("the_forecast_reaches_the_40_c_farm", "The forecast reaches the 40 °C farm heat screen."),
                 message("check_crop_water_stress_and_avoid_the", "Check crop water stress and avoid the hottest period for strenuous field work where possible."),
                 message("futurecrop_s_screen_uses_absolute_grid_air", "FutureCrop’s screen uses absolute grid air temperature. IMD heat-wave criteria also use geographic, climatological and duration conditions.")),
    HourlyHazard(Hazard.COLD, message("low_air_temperature", "Low air temperature"), message("the_forecast_falls_to_4_c_or", "The forecast falls to 4 °C or below."),
                 message("inspect_sensitive_crops_and_check_local_cold", "Inspect sensitive crops and check local cold or frost guidance before taking protective action."),
                 message("this_futurecrop_screen_uses_2_m_air", "This FutureCrop screen uses 2 m air temperature. Ground or leaf temperatures and frost can differ.")),
)


def _status(hazard: Hazard, row: HourlyConditions) -> bool | None:
    if hazard == Hazard.WIND:
        wind, gust = row.wind_speed_kmh, row.wind_gusts_kmh
        if (wind is not None and wind >= 30) or (gust is not None and gust >= 40):
            return True
        return False if wind is not None and gust is not None else None
    if hazard == Hazard.THUNDER:
        return None if row.weather_code is None else row.weather_code in THUNDER_CODES
    if row.temperature_c is None:
        return None
    return row.temperature_c >= 40 if hazard == Hazard.HEAT else row.temperature_c <= 4


def _observed(window: tuple[HourlyConditions, ...], field: str, choice, label: str, unit: str) -> tuple[WeatherReading, ...]:
    values = [getattr(hour, field) for hour in window if getattr(hour, field) is not None]
    return (WeatherReading(label=label, value=choice(values), unit=unit),) if values else ()


def _hourly_indicator(rule: HourlyHazard, window: tuple[HourlyConditions, ...], zone: ZoneInfo) -> HazardIndicator:
    if rule.hazard == Hazard.WIND:
        evidence = (*_observed(window, "wind_speed_kmh", max, message("highest_sustained_wind", "Highest sustained wind"), "km/h"),
                    *_observed(window, "wind_gusts_kmh", max, message("highest_wind_gust", "Highest wind gust"), "km/h"))
        missing = tuple(label for field, label in (
            ("wind_speed_kmh", message("some_wind_readings", "Some sustained wind readings")),
            ("wind_gusts_kmh", message("some_gust_readings", "Some wind gust readings")),
        ) if any(getattr(hour, field) is None for hour in window))
    elif rule.hazard == Hazard.THUNDER:
        evidence = _observed(window, "weather_code", max, message("highest_thunderstorm_weather_code", "Highest thunderstorm weather code"), "WMO")
        missing = ()
    else:
        heat = rule.hazard == Hazard.HEAT
        evidence = _observed(window, "temperature_c", max if heat else min,
                             message("highest_air_temperature", "Highest air temperature") if heat else message("lowest_air_temperature", "Lowest air temperature"), "°C")
        missing = ()
    return HazardIndicator(
        hazard=rule.hazard, title=rule.title, recommendation=rule.recommendation, explanation=rule.explanation,
        period=window_period(window, zone), evidence=evidence, missing_inputs=missing,
        limitations=(rule.limitations,), rule_id=f"weather.hazard.{rule.hazard}",
        sources=(WMO_FORECAST, IMD_CRITERIA) if rule.hazard == Hazard.THUNDER else (IMD_CRITERIA, IMD_RAIN),
    )


def _precipitation(hours: tuple[HourlyConditions, ...], zone: ZoneInfo) -> tuple[HazardIndicator | None, bool]:
    # Keep one peak rolling period to avoid many overlapping alerts about the same accumulation.
    best_total = 0.0
    best = None
    gaps = False
    for window in candidate_windows(hours, 24):
        amounts = [row.precipitation_mm for row in window if row.precipitation_mm is not None]
        if len(amounts) != 24:
            gaps = True
            continue
        total = fsum(amounts)
        if best is None or total > best_total:
            best_total, best = total, window

    if best is None or best_total < RAIN_BENCHMARK_MM:
        return None, best is None or gaps
    return HazardIndicator(
        hazard=Hazard.PRECIPITATION, title=message("heavy_precipitation", "Heavy precipitation"),
        recommendation=message("check_field_drainage_and_delay_exposed_operations", "Check field drainage and delay exposed operations if access or runoff is a concern."),
        explanation=message("the_peak_rolling_24_hour_forecast_reaches", "The peak rolling 24-hour forecast reaches the 64.5 mm amount used as the screen."),
        period=window_period(best, zone), evidence=(WeatherReading(label=message("rolling_24_hour_precipitation", "Rolling 24-hour precipitation"), value=best_total, unit="mm"),),
        limitations=(message("futurecrop_compares_rolling_grid_precipitation_with_imd", "FutureCrop compares rolling grid precipitation with IMD’s published heavy rainfall amount. The forecast interval can differ from IMD reporting."),
                     message("the_screen_does_not_predict_flooding_waterlogging", "The screen does not predict flooding, waterlogging or crop loss.")),
        rule_id="weather.hazard.heavy_precipitation", sources=(IMD_CRITERIA, IMD_RAIN),
    ), gaps


def evaluate_hazards(hours: tuple[HourlyConditions, ...], zone: ZoneInfo):
    alerts: list[HazardIndicator] = []
    missing = []
    precipitation, rain_incomplete = _precipitation(hours, zone)
    if precipitation:
        alerts.append(precipitation)
    if rain_incomplete:
        missing.append(Hazard.PRECIPITATION)

    for rule in _HOURLY_HAZARDS:
        selected: list[HourlyConditions] = []
        incomplete = not hours
        for hour in hours:
            status = _status(rule.hazard, hour)
            incomplete = incomplete or status is None
            adjacent = not selected or interval_start(hour) - interval_start(selected[-1]) == HOUR
            if selected and (not status or not adjacent):
                alerts.append(_hourly_indicator(rule, tuple(selected), zone))
                selected.clear()
            if status:
                selected.append(hour)
        if selected:
            alerts.append(_hourly_indicator(rule, tuple(selected), zone))
        if incomplete:
            missing.append(rule.hazard)
    return tuple(sorted(alerts, key=lambda alert: alert.period.start.timestamp())), tuple(missing)
