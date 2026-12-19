import asyncio
from collections import OrderedDict
from collections.abc import Awaitable, Callable, Hashable
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from time import monotonic
from typing import TypeVar

import httpx
from fastapi import HTTPException

from ...core.provider_limits import ProviderLimits, WEATHER_REQUESTS_PER_DAY, WEATHER_REQUESTS_PER_MINUTE
from .advisories import evaluate_advisories
from .advisory_schemas import Category, WeatherAdvisories
from .geocoding import fetch_locations
from .intelligence import evaluate_intelligence
from .intelligence_schemas import WeatherIntelligence
from .provider import DAILY_COUNT, HOURLY_COUNT, ProviderForecast, fetch_forecast
from .schemas import (
    CacheFreshness, Coordinates, DailyConditions, ForecastSource, ForecastValidity, HourlyConditions,
    LocationSearch, WeatherForecast,
)

CACHE_CAPACITY = 128
MAX_IN_FLIGHT = 12
LOCATION_TTL_SECONDS = 600

Key = TypeVar("Key", bound=Hashable)
Value = TypeVar("Value")


def create_weather_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(
        timeout=httpx.Timeout(5, connect=3),
        limits=httpx.Limits(max_connections=MAX_IN_FLIGHT, max_keepalive_connections=MAX_IN_FLIGHT),
        follow_redirects=False,
        trust_env=False,
    )


@dataclass(frozen=True)
class _CacheEntry:
    forecast: ProviderForecast
    cached_at: float
    expires_at: datetime


@dataclass(frozen=True)
class _ForecastWindow:
    hours: tuple[HourlyConditions, ...]
    days: tuple[DailyConditions, ...]
    daily_start: datetime


def _select_window(forecast: ProviderForecast, now: datetime) -> _ForecastWindow | None:
    local_now = now.astimezone(forecast.zone)
    day_offset = (local_now.date() - forecast.daily_start.date()).days
    if not 0 <= day_offset <= 1:
        return None
    days = forecast.daily[day_offset:day_offset + DAILY_COUNT]
    if len(days) != DAILY_COUNT:
        return None
    # Comparing instants preserves both occurrences of a repeated hour at a DST transition.
    boundary = local_now.replace(minute=0, second=0, microsecond=0).timestamp()
    hours = tuple(hour for hour in forecast.hourly if hour.time.timestamp() >= boundary)[:HOURLY_COUNT]
    if len(hours) != HOURLY_COUNT or hours[0].time.timestamp() >= boundary + 3600:
        return None
    return _ForecastWindow(hours, days, forecast.daily_start + timedelta(days=day_offset))


def _observe_completion(task: asyncio.Task) -> None:
    # A shared fetch can outlive a disconnected request. Consume its error even if no caller is left.
    if not task.cancelled():
        task.exception()


def _remember(cache: OrderedDict[Key, Value], key: Key, value: Value) -> None:
    cache[key] = value
    if len(cache) > CACHE_CAPACITY:
        cache.popitem(last=False)


class WeatherService:
    """Deduplicate and bound work within a single application process."""

    def __init__(self, client: httpx.AsyncClient, ttl_seconds: int, *,
                 per_minute: int = WEATHER_REQUESTS_PER_MINUTE, per_day: int = WEATHER_REQUESTS_PER_DAY) -> None:
        self._client = client
        self._ttl = ttl_seconds
        self._cache: OrderedDict[Coordinates, _CacheEntry] = OrderedDict()
        self._forecast_requests: dict[Coordinates, asyncio.Task[_CacheEntry]] = {}
        self._locations: OrderedDict[str, tuple[float, LocationSearch]] = OrderedDict()
        self._location_requests: dict[str, asyncio.Task[LocationSearch]] = {}
        self._limits = ProviderLimits("weather", per_minute, per_day)

    async def get_forecast(self, coordinates: Coordinates) -> WeatherForecast:
        now = datetime.now(timezone.utc)
        entry = self._cache.get(coordinates)
        if entry is not None:
            if monotonic() - entry.cached_at < self._ttl and now < entry.expires_at:
                window = _select_window(entry.forecast, now)
                if window is not None:
                    self._cache.move_to_end(coordinates)
                    return self._response(coordinates, entry, window, hit=True)
            del self._cache[coordinates]

        entry = await self._shared_request(coordinates, self._forecast_requests, lambda: self._load_forecast(coordinates))
        window = _select_window(entry.forecast, datetime.now(timezone.utc))
        if window is None:
            raise HTTPException(502)
        return self._response(coordinates, entry, window, hit=False)

    async def search_locations(self, query: str) -> LocationSearch:
        key = query.casefold()
        entry = self._locations.get(key)
        if entry is not None:
            expires, result = entry
            if monotonic() < expires:
                self._locations.move_to_end(key)
                return result
            del self._locations[key]

        async def load() -> LocationSearch:
            result = await fetch_locations(self._client, query)
            _remember(self._locations, key, (monotonic() + LOCATION_TTL_SECONDS, result))
            return result

        return await self._shared_request(key, self._location_requests, load)

    async def get_advisories(self, coordinates: Coordinates) -> WeatherAdvisories:
        forecast = await self.get_forecast(coordinates)
        return evaluate_advisories(forecast, datetime.now(timezone.utc))

    async def get_intelligence(
        self, coordinates: Coordinates, activity: Category, crop: str | None, stage: str | None,
    ) -> WeatherIntelligence:
        forecast = await self.get_forecast(coordinates)
        return evaluate_intelligence(forecast, datetime.now(timezone.utc), activity, crop, stage)

    async def _shared_request(
        self, key: Key, requests: dict[Key, asyncio.Task[Value]], load: Callable[[], Awaitable[Value]],
    ) -> Value:
        task = requests.get(key)
        if task is None:
            now = monotonic()
            self._limits.check_cooldown(now)
            self._limits.check_capacity(now, len(self._forecast_requests) + len(self._location_requests), MAX_IN_FLIGHT)
            task = asyncio.create_task(self._run_request(key, requests, load))
            requests[key] = task
            task.add_done_callback(_observe_completion)
        return await asyncio.shield(task)

    async def _run_request(
        self, key: Key, requests: dict[Key, asyncio.Task[Value]], load: Callable[[], Awaitable[Value]],
    ) -> Value:
        try:
            self._limits.reserve(monotonic())
            try:
                return await load()
            except HTTPException as error:
                delay = (error.headers or {}).get("Retry-After")
                if error.status_code == 429 or (error.status_code == 503 and delay):
                    raise self._limits.provider_cooldown(monotonic(), error.status_code, int(delay or "60")) from None
                raise
        finally:
            requests.pop(key, None)

    async def _load_forecast(self, coordinates: Coordinates) -> _CacheEntry:
        forecast = await fetch_forecast(self._client, coordinates)
        window = _select_window(forecast, forecast.retrieved_at)
        if window is None:
            raise HTTPException(502)
        next_date = window.daily_start.date() + timedelta(days=1)
        next_midnight = datetime.combine(next_date, time.min, forecast.zone).astimezone(timezone.utc)
        expires_at = min(forecast.retrieved_at + timedelta(seconds=self._ttl), next_midnight)
        entry = _CacheEntry(forecast, monotonic(), expires_at)
        _remember(self._cache, coordinates, entry)
        return entry

    def _response(
        self, coordinates: Coordinates, entry: _CacheEntry, window: _ForecastWindow, *, hit: bool,
    ) -> WeatherForecast:
        forecast = entry.forecast
        return WeatherForecast(
            requested_coordinates=coordinates,
            grid_coordinates=forecast.grid_coordinates,
            timezone=forecast.zone.key,
            daily_utc_offset_seconds=int(forecast.daily_start.utcoffset().total_seconds()),
            provider=ForecastSource(),
            retrieved_at=forecast.retrieved_at,
            model_updated_at=None,
            validity=ForecastValidity(
                hourly_start=window.hours[0].time,
                hourly_end=window.hours[-1].time,
                daily_start=window.daily_start,
                daily_end=window.daily_start + timedelta(days=DAILY_COUNT),
            ),
            cache=CacheFreshness(
                hit=hit,
                age_seconds=int(monotonic() - entry.cached_at),
                ttl_seconds=self._ttl,
                expires_at=entry.expires_at,
            ),
            current=forecast.current,
            hourly=window.hours,
            daily=window.days,
        )

    async def close(self) -> None:
        tasks = (*self._forecast_requests.values(), *self._location_requests.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
