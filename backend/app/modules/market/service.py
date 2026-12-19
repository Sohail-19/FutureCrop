"""Fetch observations without writes, with process-local freshness and safe stale fallback."""

import asyncio
from collections import OrderedDict
from dataclasses import dataclass
from datetime import date, datetime, timezone
from time import monotonic

import httpx
from fastapi import HTTPException

from ...core.provider_limits import MARKET_REQUESTS_PER_DAY, MARKET_REQUESTS_PER_MINUTE, PROVIDER_ERROR_HEADER, ProviderLimits
from .normalization import canonical
from .observations import INDIA, DataError, RowLocation, normalize_record
from .provider import ProviderHTTPError, api_filters, page_records, read_body, valid_key

from .repository import MarketRepository, pagination
from .schemas import (
    DailyFreshness, DailyPrice, FilterOptions, FiltersQuery, LatestPrices, LatestQuery, MarketDataStatus,
    PriceValues, SeriesIdentity,
)
from .sources import DAILY_ATTRIBUTION, DAILY_SOURCE

CACHE_CAPACITY = 64
MAX_IN_FLIGHT = 6
STALE_GRACE_SECONDS = 3600
_TIMEOUT_SECONDS = 4
_TEMPORARY_STATUS = {408, 500, 502, 503, 504}


@dataclass(frozen=True)
class _Page:
    prices: tuple[tuple[SeriesIdentity, PriceValues], ...]
    provider_total: int
    consumed: int
    stamp: datetime
    cached_at: float

    @property
    def latest(self) -> date | None:
        return max((price.observation_date for _, price in self.prices), default=None)


def _observe_completion(task: asyncio.Task) -> None:
    if not task.cancelled():
        task.exception()


class MarketService:
    def __init__(self, client: httpx.AsyncClient, key: str, ttl_seconds: int, repository: MarketRepository, *,
                 per_minute: int = MARKET_REQUESTS_PER_MINUTE, per_day: int = MARKET_REQUESTS_PER_DAY):
        self.repository = repository
        self._client = client
        self._key = key
        self._ttl = ttl_seconds
        self._cache = OrderedDict()
        self._requests: dict[tuple, asyncio.Task[_Page]] = {}
        self._limits = ProviderLimits("market", per_minute, per_day)
        self._provider_state = "configured" if valid_key(key) else "unconfigured"
        self._latest_observation: date | None = None

    def status(self, include_snapshot: bool) -> MarketDataStatus:
        state = self._provider_state
        if self._limits.cooldown_until > monotonic():
            state = "rate_limited" if self._limits.cooldown_status == 429 else "unavailable"
        elif state == "rate_limited":
            state = "configured"
        return MarketDataStatus(
            provider=state, latest_provider_observation_date=self._latest_observation,
            snapshot_state=self.repository.state,
            snapshot=self.repository.metadata if include_snapshot else None,
        )

    async def latest(self, query: LatestQuery) -> LatestPrices:
        entry, cached = await self._page(query)
        sort_keys = {
            "newest": lambda item: (-item[1].observation_date.toordinal(), item[0].series_id),
            "oldest": lambda item: (item[1].observation_date, item[0].series_id),
            "market": lambda item: (item[0].market.casefold(), item[0].commodity.casefold(), item[0].series_id),
            "commodity": lambda item: (item[0].commodity.casefold(), item[0].market.casefold(), item[0].series_id),
        }
        today = datetime.now(INDIA).date()
        records = [DailyPrice(**price.model_dump(), series=series,
                              days_since_observed=(today - price.observation_date).days)
                   for series, price in sorted(entry.prices, key=sort_keys[query.sort])]
        return LatestPrices(records=records, source=DAILY_ATTRIBUTION, freshness=self._freshness(entry, cached),
                            pagination=pagination(query.offset, query.limit, len(records), entry.provider_total,
                                                  consumed=entry.consumed),
                            invalid_or_out_of_scope=entry.consumed - len(records))

    async def daily_filters(self, query: FiltersQuery) -> FilterOptions:
        entry, cached = await self._page(query)
        choices = {item.series_id: item for item, _ in entry.prices}
        options = sorted(choices.values(), key=lambda x: (
            x.state, x.district, x.market, x.commodity, x.variety or "", x.grade or "", x.series_id,
        ))
        return FilterOptions(scope="daily_provider", options=options, freshness=self._freshness(entry, cached),
                             pagination=pagination(query.offset, query.limit, len(options), entry.provider_total,
                                                   consumed=entry.consumed))

    def _freshness(self, entry: _Page, cached: str) -> DailyFreshness:
        return DailyFreshness(retrieved_at=entry.stamp, cache=cached, ttl_seconds=self._ttl,
                              age_seconds=int(monotonic() - entry.cached_at), latest_observation_date=entry.latest)

    async def _page(self, query: LatestQuery | FiltersQuery) -> tuple[_Page, str]:
        if self._provider_state == "unconfigured":
            raise HTTPException(503)
        filters = query.filters()
        if any(self._key in value for value in filters.values()):
            raise HTTPException(422)
        key = (tuple(filters.items()), query.offset, query.limit)
        entry = self._cache.get(key)
        if entry is not None and monotonic() - entry.cached_at < self._ttl:
            self._cache.move_to_end(key)
            return entry, "hit"
        try:
            task = self._requests.get(key)
            if task is None:
                now = monotonic()
                self._limits.check_cooldown(now)
                self._limits.check_capacity(now, len(self._requests), MAX_IN_FLIGHT)
                task = asyncio.create_task(self._load(key, filters, query.offset, query.limit))
                self._requests[key] = task
                task.add_done_callback(_observe_completion)
            return await asyncio.shield(task), "miss"
        except HTTPException:
            if entry is not None and entry.prices and monotonic() - entry.cached_at < self._ttl + STALE_GRACE_SECONDS:
                if key in self._cache:
                    self._cache.move_to_end(key)
                return entry, "stale_fallback"
            raise

    async def _load(self, key: tuple, filters: dict[str, str], offset: int, limit: int) -> _Page:
        try:
            body = await self._read({"format": "json", "offset": offset, "limit": limit, **api_filters(filters)})
            raw, total = page_records(body, offset, limit, key=self._key, allow_past_end=True)
            if not raw and offset < total:
                raise DataError("Provider unexpectedly returned an incomplete page.")
            stamp = datetime.now(timezone.utc)
            prices = []
            for number, row in enumerate(raw, 1):
                entry = normalize_record(row, RowLocation("ogd_daily", stamp, "live", number), currency="INR",
                                         last=stamp.astimezone(INDIA).date(), filters=filters)
                if (observation := entry.observation) is None:
                    continue
                dims = canonical(DAILY_SOURCE, entry)
                series_id, market_id, commodity_id, _, _, currency, unit, definition, verified, _ = dims[-2]
                minimum, modal, maximum, _, _ = dims[-1]
                series = SeriesIdentity(series_id=series_id.hex(), market_id=market_id.hex(),
                                        commodity_id=commodity_id.hex(), provider_market_id=observation.market_id,
                                        provider_commodity_id=entry.provider_commodity_id, state=observation.state,
                                        district=observation.district, market=observation.market,
                                        commodity=observation.commodity, variety=observation.variety, grade=observation.grade,
                                        price_definition=definition, currency=currency, price_unit=unit,
                                        price_unit_verified=verified)
                prices.append((series, PriceValues(observation_date=observation.observation_date, min_price=minimum,
                                                   modal_price=modal, max_price=maximum)))
            if raw and not prices:
                raise DataError("Provider page has no usable observations.")
            page = _Page(tuple(prices), total, len(raw), stamp, monotonic())
            self._cache[key] = page
            self._cache.move_to_end(key)
            if len(self._cache) > CACHE_CAPACITY:
                self._cache.popitem(last=False)
            self._provider_state = "responding"
            if page.latest and (self._latest_observation is None or page.latest > self._latest_observation):
                self._latest_observation = page.latest
            return page
        except DataError:
            self._provider_state = "unavailable"
            raise HTTPException(502) from None
        except HTTPException as error:
            reason = (error.headers or {}).get(PROVIDER_ERROR_HEADER)
            if reason != "application-rate-limit":
                self._provider_state = "rate_limited" if error.status_code == 429 else "unavailable"
            raise
        finally:
            self._requests.pop(key, None)

    async def _read(self, params: dict[str, str | int]) -> bytes:
        for attempt in range(2):
            self._limits.reserve(monotonic())
            try:
                async with asyncio.timeout(_TIMEOUT_SECONDS):
                    return await read_body(self._client, params, self._key)
            except ProviderHTTPError as error:
                if error.status == 429:
                    delay = max(1, error.retry_after if error.retry_after is not None else 60)
                    raise self._limits.provider_cooldown(monotonic(), 429, delay) from None
                if error.status not in _TEMPORARY_STATUS or error.retry_after or attempt:
                    if error.status in {408, 504}:
                        raise HTTPException(504) from None
                    if error.status == 503 and error.retry_after:
                        raise self._limits.provider_cooldown(monotonic(), 503, error.retry_after) from None
                    raise HTTPException(502) from None
            except (TimeoutError, httpx.TimeoutException):
                if attempt:
                    raise HTTPException(504) from None
            except (httpx.TransportError, httpx.DecodingError):
                if attempt:
                    raise HTTPException(502) from None
            await asyncio.sleep(0.2)
        raise HTTPException(502)

    async def close(self) -> None:
        pending = tuple(self._requests.values())
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
