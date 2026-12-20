import asyncio
import json
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone, tzinfo
from email.utils import parsedate_to_datetime
from math import ceil
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from fastapi import HTTPException

from .schemas import Coordinates, CurrentConditions, DailyConditions, HourlyConditions

_logger = logging.getLogger("futurecrop.provider")

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
HOURLY_COUNT = 48
DAILY_COUNT = 7
MAX_RESPONSE_BYTES = 128 * 1024

# Provider key -> (public field, expected provider unit). Field names carry public units.
_CONDITIONS = {
    "temperature_2m": ("temperature_c", "°C"),
    "relative_humidity_2m": ("relative_humidity_percent", "%"),
    "precipitation": ("precipitation_mm", "mm"),
    "weather_code": ("weather_code", "wmo code"),
    "wind_speed_10m": ("wind_speed_kmh", "km/h"),
    "wind_direction_10m": ("wind_direction_degrees", "°"),
    "wind_gusts_10m": ("wind_gusts_kmh", "km/h"),
}
_CURRENT = {
    **_CONDITIONS,
    "apparent_temperature": ("apparent_temperature_c", "°C"),
    "is_day": ("is_day", ""),
}
_HOURLY = {
    **_CONDITIONS,
    "apparent_temperature": ("apparent_temperature_c", "°C"),
    "precipitation_probability": ("precipitation_probability_percent", "%"),
    "soil_temperature_0cm": ("soil_temperature_0cm_c", "°C"),
    "soil_moisture_0_to_1cm": ("soil_moisture_0_to_1cm_m3_m3", "m³/m³"),
    "et0_fao_evapotranspiration": ("reference_et0_mm", "mm"),
}
_DAILY = {
    "temperature_2m_min": ("temperature_min_c", "°C"),
    "temperature_2m_max": ("temperature_max_c", "°C"),
    "precipitation_sum": ("precipitation_total_mm", "mm"),
    "precipitation_probability_max": ("precipitation_probability_max_percent", "%"),
    "wind_speed_10m_max": ("wind_speed_max_kmh", "km/h"),
    "wind_gusts_10m_max": ("wind_gusts_max_kmh", "km/h"),
    "wind_direction_10m_dominant": ("wind_direction_dominant_degrees", "°"),
    "weather_code": ("weather_code", "wmo code"),
    "sunrise": ("sunrise", "unixtime"),
    "sunset": ("sunset", "unixtime"),
    "et0_fao_evapotranspiration": ("reference_et0_mm", "mm"),
}
_OPTIONAL_SERIES = {
    "apparent_temperature", "soil_temperature_0cm", "soil_moisture_0_to_1cm",
    "et0_fao_evapotranspiration", "sunrise", "sunset",
}
_MISSING_SOLAR_EVENT = (1 << 63) - 1


@dataclass(frozen=True)
class ProviderForecast:
    grid_coordinates: Coordinates | None
    zone: ZoneInfo
    daily_start: datetime
    retrieved_at: datetime
    current: CurrentConditions
    hourly: tuple[HourlyConditions, ...]
    daily: tuple[DailyConditions, ...]


def _timestamp(value: object, zone: tzinfo) -> datetime:
    if type(value) is not int:
        raise ValueError("Expected an integer Unix timestamp.")
    return datetime.fromtimestamp(value, zone)


def _block(payload: dict, name: str) -> tuple[dict, dict]:
    block, units = payload[name], payload[f"{name}_units"]
    if not isinstance(block, dict) or not isinstance(units, dict) or units.get("time") != "unixtime":
        raise ValueError("Invalid forecast data or time unit.")
    return block, units


def _value(block: dict, units: dict, key: str, expected_unit: str, *, optional: bool = False) -> object:
    value = block.get(key)
    if key in units and units[key] != expected_unit:
        raise ValueError("Unexpected weather unit.")
    if optional and value is None:
        return None
    if key not in block or key not in units:
        raise ValueError("Missing required weather data or unit.")
    return value


def _series(
    block: dict, units: dict, fields: dict[str, tuple[str, str]], size: int,
) -> dict[str, list]:
    columns = {}
    for key, (field, unit) in fields.items():
        optional = key in _OPTIONAL_SERIES
        values = _value(block, units, key, unit, optional=optional)
        if values is None and optional:
            values = [None] * size
        if not isinstance(values, list) or len(values) != size:
            raise ValueError("Weather values must align with forecast timestamps.")
        columns[field] = values
    return columns


def _timeline(values: object, minimum: int, maximum: int, step: int, zone: tzinfo) -> tuple[datetime, ...]:
    if not isinstance(values, list) or not minimum <= len(values) <= maximum:
        raise ValueError("Unexpected forecast length.")
    times = tuple(_timestamp(value, zone) for value in values)
    if any(right - left != step for left, right in zip(values, values[1:])):
        raise ValueError("Forecast timestamps must be contiguous.")
    return times


def _solar_event(value: object, day: datetime, zone: ZoneInfo) -> datetime | None:
    if value is None or value == _MISSING_SOLAR_EVENT:
        return None
    instant = _timestamp(value, zone)
    if instant.astimezone(day.tzinfo).date() != day.date():
        raise ValueError("Solar event outside its forecast day.")
    return instant


def _normalize(payload: object, retrieved_at: datetime) -> ProviderForecast:
    if not isinstance(payload, dict):
        raise ValueError("Expected one forecast location.")
    zone = ZoneInfo(payload["timezone"])
    offset = payload["utc_offset_seconds"]
    if type(offset) is not int or abs(offset) > 14 * 3600:
        raise ValueError("Invalid forecast time offset.")
    daily_zone = timezone(timedelta(seconds=offset))
    grid = None
    if "latitude" in payload or "longitude" in payload:
        grid = Coordinates(latitude=payload["latitude"], longitude=payload["longitude"])

    block, units = _block(payload, "current")
    current_values = {field: _value(block, units, key, unit) for key, (field, unit) in _CURRENT.items()}
    is_day = current_values["is_day"]
    if is_day is not None:
        if type(is_day) is not int or is_day not in (0, 1):
            raise ValueError("Invalid day indicator.")
        current_values["is_day"] = bool(is_day)
    current = CurrentConditions(
        time=_timestamp(block["time"], zone),
        interval_seconds=_value(block, units, "interval", "seconds"),
        **current_values,
    )
    if daily_zone.utcoffset(None) not in (current.time.utcoffset(), retrieved_at.astimezone(zone).utcoffset()):
        raise ValueError("Forecast time offset disagrees with the timezone.")
    age = retrieved_at.timestamp() - current.time.timestamp()
    if not -current.interval_seconds <= age <= 3600:
        raise ValueError("Unexpected current conditions timestamp.")

    block, units = _block(payload, "hourly")
    hours = _timeline(block["time"], HOURLY_COUNT, HOURLY_COUNT + 1, 3600, zone)
    columns = _series(block, units, _HOURLY, len(hours))
    hourly = tuple(
        HourlyConditions(time=instant, **{key: values[i] for key, values in columns.items()})
        for i, instant in enumerate(hours)
    )

    block, units = _block(payload, "daily")
    days = _timeline(block["time"], DAILY_COUNT, DAILY_COUNT + 1, 86400, daily_zone)
    if days[0].hour or days[0].minute or days[0].second:
        raise ValueError("Expected provider day boundaries at local midnight.")
    columns = _series(block, units, _DAILY, len(days))
    daily = []
    for i, day in enumerate(days):
        values = {key: items[i] for key, items in columns.items()}
        for event in ("sunrise", "sunset"):
            values[event] = _solar_event(values[event], day, zone)
        row = DailyConditions(date=day.date(), **values)
        if (
            row.temperature_min_c is not None and row.temperature_max_c is not None
            and row.temperature_min_c > row.temperature_max_c
        ):
            raise ValueError("Daily minimum temperature exceeds maximum.")
        daily.append(row)

    return ProviderForecast(grid, zone, days[0], retrieved_at, current, hourly, tuple(daily))


def _retry_delay(value: str | None, reset_at: str | None = None) -> int:
    now = datetime.now(timezone.utc)
    if value is not None:
        value = value.strip()
        if value.isascii() and value.isdecimal() and len(value) <= 10:
            return min(86_400, max(1, int(value)))
        try:
            retry_at = parsedate_to_datetime(value)
            if retry_at.tzinfo is not None:
                return min(86_400, max(1, ceil((retry_at - now).total_seconds())))
        except (ValueError, OverflowError):
            pass
    # Open-Meteo supplies an absolute Unix reset time for quota errors. If
    # an intermediary loses Retry-After, retain the provider's valid deadline.
    if reset_at is not None:
        reset_at = reset_at.strip()
        if reset_at.isascii() and reset_at.isdecimal() and len(reset_at) <= 12:
            remaining = ceil(int(reset_at) - now.timestamp())
            if 0 <= remaining <= 86_400:
                return max(1, remaining)
    return 60


async def request_provider_json(
    client: httpx.AsyncClient, url: str, params: dict[str, str | int | float],
) -> object:
    try:
        async with asyncio.timeout(8):
            async with client.stream("GET", url, params=params) as response:
                retry_after = response.headers.get("Retry-After")
                if response.status_code == 429 or (response.status_code == 503 and retry_after):
                    reset_at = response.headers.get("X-RateLimit-Reset") if response.status_code == 429 else None
                    delay = _retry_delay(retry_after, reset_at)
                    if response.status_code == 429:
                        # Only record recognized quota intervals, never provider bodies or request URLs.
                        window = response.headers.get("X-RateLimit-Window")
                        if window in {"60", "3600", "86400"}:
                            _logger.warning("provider=weather event=upstream_quota_window window_seconds=%s", window)
                    raise HTTPException(response.status_code, headers={"Retry-After": str(delay)})
                response.raise_for_status()
                if response.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/json":
                    raise ValueError("Unexpected provider media type.")
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_RESPONSE_BYTES:
                        raise ValueError("Provider response exceeds its size limit.")
        return json.loads(body)
    except (TimeoutError, httpx.TimeoutException):
        raise HTTPException(504) from None
    except (httpx.HTTPError, ValueError, RecursionError):
        raise HTTPException(502) from None


async def fetch_forecast(client: httpx.AsyncClient, coordinates: Coordinates) -> ProviderForecast:
    payload = await request_provider_json(client, FORECAST_URL, {
        "latitude": coordinates.latitude,
        "longitude": coordinates.longitude,
        "current": ",".join(_CURRENT),
        "hourly": ",".join(_HOURLY),
        "daily": ",".join(_DAILY),
        "forecast_hours": HOURLY_COUNT + 1,
        # Near midnight in fractional-offset zones, upstream can start its range on the previous day.
        "forecast_days": DAILY_COUNT + 1,
        "timezone": "auto",
        "timeformat": "unixtime",
        "temperature_unit": "celsius",
        "wind_speed_unit": "kmh",
        "precipitation_unit": "mm",
    })
    try:
        return _normalize(payload, datetime.now(timezone.utc))
    except (KeyError, TypeError, ValueError, OverflowError, OSError, ZoneInfoNotFoundError):
        raise HTTPException(502) from None
