import asyncio
from collections import OrderedDict
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from math import ceil
from time import monotonic

import httpx
from fastapi import HTTPException

from .provider import DAILY_COUNT, HOURLY_COUNT, ProviderForecast, fetch_forecast
from .schemas import CacheFreshness, Coordinates, ForecastSource, ForecastValidity, HourlyConditions, WeatherForecast

CACHE_CAPACITY = 128
MAX_IN_FLIGHT = 12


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


def _select_hours(forecast: ProviderForecast, now: datetime) -> tuple[HourlyConditions, ...] | None:
    local_now = now.astimezone(forecast.zone)
    if forecast.daily_start.date() != local_now.date():
        return None
    # Comparing instants preserves both occurrences of a repeated hour at a DST transition.
    boundary = local_now.replace(minute=0, second=0, microsecond=0).timestamp()
    hours = tuple(hour for hour in forecast.hourly if hour.time.timestamp() >= boundary)[:HOURLY_COUNT]
    if len(hours) != HOURLY_COUNT or hours[0].time.timestamp() >= boundary + 3600:
        return None
    return hours


def _observe_completion(task: asyncio.Task[_CacheEntry]) -> None:
    # A shared fetch can outlive a disconnected request. Consume its error even if no caller is left.
    if not task.cancelled():
        task.exception()


class ForecastService:
    """Deduplicate and bound work within a single application process."""

    def __init__(self, client: httpx.AsyncClient, ttl_seconds: int) -> None:
        self._client = client
        self._ttl = ttl_seconds
        self._cache: OrderedDict[Coordinates, _CacheEntry] = OrderedDict()
        self._in_flight: dict[Coordinates, asyncio.Task[_CacheEntry]] = {}
        self._rate_limited_until = 0.0

    async def get_forecast(self, coordinates: Coordinates) -> WeatherForecast:
        now = datetime.now(timezone.utc)
        entry = self._cache.get(coordinates)
        if entry is not None:
            if monotonic() - entry.cached_at < self._ttl and now < entry.expires_at:
                hours = _select_hours(entry.forecast, now)
                if hours is not None:
                    self._cache.move_to_end(coordinates)
                    return self._response(coordinates, entry, hours, hit=True)
            del self._cache[coordinates]

        task = self._in_flight.get(coordinates)
        if task is None:
            remaining = ceil(self._rate_limited_until - monotonic())
            if remaining > 0:
                raise HTTPException(429, headers={"Retry-After": str(remaining)})
            if len(self._in_flight) >= MAX_IN_FLIGHT:
                raise HTTPException(503)
            task = asyncio.create_task(self._load(coordinates))
            self._in_flight[coordinates] = task
            task.add_done_callback(_observe_completion)

        entry = await asyncio.shield(task)
        hours = _select_hours(entry.forecast, datetime.now(timezone.utc))
        if hours is None:
            raise HTTPException(502)
        return self._response(coordinates, entry, hours, hit=False)

    async def _load(self, coordinates: Coordinates) -> _CacheEntry:
        try:
            forecast = await fetch_forecast(self._client, coordinates)
            if _select_hours(forecast, forecast.retrieved_at) is None:
                raise HTTPException(502)
            next_date = forecast.daily_start.date() + timedelta(days=1)
            next_midnight = datetime.combine(next_date, time.min, forecast.zone).astimezone(timezone.utc)
            expires_at = min(forecast.retrieved_at + timedelta(seconds=self._ttl), next_midnight)
            entry = _CacheEntry(forecast, monotonic(), expires_at)
            self._cache[coordinates] = entry
            if len(self._cache) > CACHE_CAPACITY:
                self._cache.popitem(last=False)
            return entry
        except HTTPException as error:
            if error.status_code == 429:
                delay = int((error.headers or {}).get("Retry-After", "60"))
                self._rate_limited_until = max(self._rate_limited_until, monotonic() + delay)
            raise
        finally:
            self._in_flight.pop(coordinates, None)

    def _response(
        self, coordinates: Coordinates, entry: _CacheEntry, hours: tuple[HourlyConditions, ...], *, hit: bool,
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
                hourly_start=hours[0].time,
                hourly_end=hours[-1].time,
                daily_start=forecast.daily_start,
                daily_end=forecast.daily_start + timedelta(days=DAILY_COUNT),
            ),
            cache=CacheFreshness(
                hit=hit,
                age_seconds=int(monotonic() - entry.cached_at),
                ttl_seconds=self._ttl,
                expires_at=entry.expires_at,
            ),
            current=forecast.current,
            hourly=hours,
            daily=forecast.daily,
        )

    async def close(self) -> None:
        tasks = tuple(self._in_flight.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
