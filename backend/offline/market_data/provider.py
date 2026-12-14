"""Bounded offline collection of Data.gov.in pages using the shared provider protocol."""

import asyncio
import hashlib
import json
from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import datetime, timezone

import httpx

from app.modules.market.observations import DataError
from app.modules.market.provider import MAX_PAGE_SIZE, ProviderHTTPError, api_filters, create_ogd_client, page_records, read_body, valid_key

MAX_PAGES = 50
MAX_TOTAL_SECONDS = 180
MAX_ATTEMPTS = 3
MAX_THROTTLE_DELAY = 10
_RETRYABLE = {408, 429, 500, 502, 503, 504}


async def _fetch(client: httpx.AsyncClient, params: dict[str, str | int], key: str,
                 pause: Callable[[float], Awaitable] = asyncio.sleep) -> bytes:
    for attempt in range(MAX_ATTEMPTS):
        try:
            async with asyncio.timeout(20):
                return await read_body(client, params, key)
        except ProviderHTTPError as error:
            if error.status not in _RETRYABLE or attempt == MAX_ATTEMPTS - 1:
                raise
            wait = 2 ** attempt if error.retry_after is None else error.retry_after
            if wait > MAX_THROTTLE_DELAY:
                raise DataError("Provider asked for a longer retry delay. Run acquisition later.") from None
        except (TimeoutError, httpx.TransportError, httpx.DecodingError):
            if attempt == MAX_ATTEMPTS - 1:
                raise DataError("Daily-price provider connection failed or timed out.") from None
            wait = 2 ** attempt
        await pause(wait)
    raise DataError("Daily-price request failed.")


async def daily_pages(
    key: str, filters: dict[str, str], *, page_size: int, max_pages: int, sample: bool,
    transport: httpx.AsyncBaseTransport | None = None, pause: Callable[[float], Awaitable] = asyncio.sleep,
) -> AsyncIterator[tuple[bytes, list[dict], datetime, int]]:
    if not valid_key(key):
        raise DataError("Set a valid owner-controlled FUTURECROP_OGD_API_KEY before acquisition.")
    if not (1 <= page_size <= MAX_PAGE_SIZE and 1 <= max_pages <= MAX_PAGES):
        raise DataError("Daily acquisition pagination limits are out of range.")
    query = api_filters(filters)
    if any(key in value for value in query.values()):
        raise DataError("Mandi filters must not contain provider credentials.")
    offset = 0
    expected_total = None
    seen_pages: set[bytes] = set()
    try:
        async with asyncio.timeout(MAX_TOTAL_SECONDS):
            async with create_ogd_client(key, transport=transport) as client:
                for _ in range(1 if sample else max_pages):
                    body = await _fetch(client, {"format": "json", "offset": offset, "limit": page_size, **query},
                                        key, pause)
                    rows, total = page_records(body, offset, page_size, key=key)
                    if expected_total is not None and total != expected_total:
                        raise DataError("The provider total changed during pagination. Run the acquisition again.")
                    expected_total = total
                    if not rows and offset < total:
                        raise DataError("Provider pagination ended before the reported total.")
                    signature = hashlib.sha256(json.dumps(rows, sort_keys=True).encode()).digest()
                    if signature in seen_pages:
                        raise DataError("The provider repeated an entire page during pagination.")
                    seen_pages.add(signature)
                    yield body, rows, datetime.now(timezone.utc), total
                    offset += len(rows)
                    if sample or offset == total:
                        return
                raise DataError("Page limit reached before the full result. Narrow the filters or request an explicit sample.")
    except TimeoutError:
        raise DataError("Daily acquisition exceeded its overall time limit.") from None
