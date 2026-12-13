"""Supported Data.gov.in daily-price API. Acquisition is explicitly run offline from FastAPI."""

import asyncio
import hashlib
import json
import logging
import re
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import contextmanager
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import quote, quote_plus

import httpx

from .records import FILTER_FIELDS, DataError

OGD_RESOURCE = "9ef84268-d588-465a-a308-a864a43d0070"
OGD_ENDPOINT = "https://api.data.gov.in/resource/" + OGD_RESOURCE
OGD_SOURCE = "https://data.gov.in/resource/current-daily-price-various-commodities-various-markets-mandi"
OGD_CONTRACT = "https://www.data.gov.in/backend/dataapi/v1/swagger/" + OGD_RESOURCE
GODL = "https://data.gov.in/sites/default/files/NDSAP_OpenDataLicense.pdf"
MAX_PAGE_BYTES = 1024 * 1024
MAX_PAGES = 50
MAX_PAGE_SIZE = 1000
MAX_TOTAL_SECONDS = 180
MAX_ATTEMPTS = 3
MAX_THROTTLE_DELAY = 10
_RETRYABLE = {408, 429, 500, 502, 503, 504}


def api_filters(filters: dict[str, str]) -> dict[str, str]:
    if filters.keys() - set(FILTER_FIELDS) or any(
        not value.strip() or len(value) > 120 or any(ord(char) < 32 for char in value)
        for value in filters.values()
    ):
        raise DataError("Invalid mandi filter.")
    return {f"filters[{field}.keyword]" if field == "state" else f"filters[{field}]": value.strip()
            for field, value in filters.items()}


def _integer(value) -> int:
    if type(value) is int and 0 <= value <= 2_147_483_647:
        return value
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,10}", value):
        integer = int(value)
        if integer <= 2_147_483_647:
            return integer
    raise DataError("Unexpected pagination metadata.")


def page_records(body: bytes, offset: int, limit: int, *, key: str | None = None) -> tuple[list[dict], int]:
    try:
        obj = json.loads(body)
        if not isinstance(obj, dict) or obj.get("status") != "ok":
            raise DataError("Unexpected provider response.")
        if key and key in json.dumps(obj, ensure_ascii=False):
            raise DataError("Provider response echoed credentials.")
        records = obj["records"]
        count, total = _integer(obj["count"]), _integer(obj["total"])
        if (_integer(obj["offset"]) != offset or _integer(obj["limit"]) != limit
                or not isinstance(records, list) or len(records) != count or count > limit
                or total < offset + count or not all(isinstance(record, dict) for record in records)):
            raise DataError("Unexpected pagination metadata or observation list.")
        return records, total
    except (ValueError, KeyError, UnicodeError, RecursionError):
        raise DataError("Invalid provider JSON.") from None


def _wait_seconds(retry_after: str | None, attempt: int) -> float:
    if retry_after:
        try:
            if retry_after.isdecimal():
                seconds = int(retry_after)
            else:
                retry_time = parsedate_to_datetime(retry_after)
                seconds = max(0, (retry_time - datetime.now(timezone.utc)).total_seconds())
            if seconds > MAX_THROTTLE_DELAY:
                raise DataError("Provider asked for a longer retry delay. Run acquisition later.")
            return seconds
        except (ValueError, TypeError, OverflowError):
            pass
    return float(2 ** attempt)


@contextmanager
def _quiet_http_logging():
    # OGD requires the credential in the query. Prevent the HTTP clients from logging that URL.
    loggers = [logging.getLogger(name) for name in (
        "httpx", "httpcore", "httpcore.connection", "httpcore.http11", "httpcore.http2", "httpcore.http_proxy",
    )]
    levels = [logger.level for logger in loggers]
    try:
        for logger in loggers:
            logger.setLevel(logging.CRITICAL + 1)
        yield
    finally:
        for logger, level in zip(loggers, levels, strict=True):
            logger.setLevel(level)


async def _fetch(client: httpx.AsyncClient, params: dict[str, str | int], key: str,
                 pause: Callable[[float], Awaitable] = asyncio.sleep) -> bytes:
    for attempt in range(MAX_ATTEMPTS):
        wait = 0.0
        try:
            async with asyncio.timeout(20):
                async with client.stream("GET", OGD_ENDPOINT, params={**params, "api-key": key}) as response:
                    status = response.status_code
                    if status == 200:
                        content_type = response.headers.get("content-type", "").split(";")[0].lower()
                        if content_type != "application/json":
                            raise DataError("Expected a JSON provider response.")
                        data = bytearray()
                        async for chunk in response.aiter_bytes(chunk_size=65_536):
                            data.extend(chunk)
                            if len(data) > MAX_PAGE_BYTES:
                                raise DataError("Provider page exceeds the byte limit.")
                        if any(token.encode("utf-8") in data
                               for token in {key, quote(key, safe=""), quote_plus(key, safe="")}):
                            raise DataError("Provider response echoed credentials.")
                        return bytes(data)
                    if status not in _RETRYABLE or attempt == MAX_ATTEMPTS - 1:
                        raise DataError(f"Daily-price provider returned HTTP {status}.")
                    wait = _wait_seconds(response.headers.get("retry-after"), attempt)
        except (TimeoutError, httpx.TransportError, httpx.DecodingError):
            if attempt == MAX_ATTEMPTS - 1:
                raise DataError("Daily-price provider connection failed or timed out.") from None
            wait = _wait_seconds(None, attempt)
        await pause(wait)
    raise DataError("Daily-price request failed.")


async def daily_pages(
    key: str, filters: dict[str, str], *, page_size: int, max_pages: int, sample: bool,
    transport: httpx.AsyncBaseTransport | None = None, pause: Callable[[float], Awaitable] = asyncio.sleep,
) -> AsyncIterator[tuple[bytes, list[dict], datetime, int]]:
    if not re.fullmatch(r"[A-Za-z0-9._~-]{12,256}", key or ""):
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
        with _quiet_http_logging():
            async with asyncio.timeout(MAX_TOTAL_SECONDS):
                async with httpx.AsyncClient(
                    timeout=httpx.Timeout(10, connect=5, pool=5), follow_redirects=False, trust_env=False,
                    headers={"Accept": "application/json", "User-Agent": "FutureCrop market acquisition"},
                    transport=transport,
                ) as client:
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
