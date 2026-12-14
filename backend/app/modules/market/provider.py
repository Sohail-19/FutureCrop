"""Supported Data.gov.in daily-price API. Shared by offline acquisition and the runtime market service."""

import json
import re
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import quote, quote_plus

import httpx

from .observations import FILTER_FIELDS, DataError

OGD_RESOURCE = "9ef84268-d588-465a-a308-a864a43d0070"
OGD_ENDPOINT = "https://api.data.gov.in/resource/" + OGD_RESOURCE
OGD_SOURCE = "https://data.gov.in/resource/current-daily-price-various-commodities-various-markets-mandi"
OGD_CONTRACT = "https://www.data.gov.in/backend/dataapi/v1/swagger/" + OGD_RESOURCE
GODL = "https://data.gov.in/sites/default/files/NDSAP_OpenDataLicense.pdf"
MAX_PAGE_BYTES = 1024 * 1024
MAX_PAGE_SIZE = 1000


def valid_key(key: str) -> bool:
    return re.fullmatch(r"[A-Za-z0-9._~-]{12,256}", key) is not None


class ProviderHTTPError(DataError):
    def __init__(self, status: int, retry_after: int | None):
        self.status = status
        self.retry_after = retry_after
        super().__init__(f"Daily-price provider returned HTTP {status}.")


class _CredentialTransport(httpx.AsyncBaseTransport):
    """Add the query credential only inside the HTTPS transport, below HTTPX request logging."""

    def __init__(self, key: str, transport: httpx.AsyncBaseTransport | None):
        self._key = key
        self._transport = transport if transport is not None else httpx.AsyncHTTPTransport(trust_env=False)

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        if str(request.url.copy_with(query=None)) != OGD_ENDPOINT:
            raise DataError("Unsupported market provider origin.")
        authorized = httpx.Request(
            request.method, request.url.copy_add_param("api-key", self._key),
            headers=request.headers, stream=request.stream, extensions=request.extensions,
        )
        return await self._transport.handle_async_request(authorized)

    async def aclose(self) -> None:
        await self._transport.aclose()


def create_ogd_client(key: str, *, transport: httpx.AsyncBaseTransport | None = None) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        timeout=httpx.Timeout(5, connect=3), follow_redirects=False, trust_env=False,
        headers={"Accept": "application/json", "User-Agent": "FutureCrop market data"},
        transport=_CredentialTransport(key, transport),
    )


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


def page_records(
    body: bytes, offset: int, limit: int, *, key: str | None = None, allow_past_end: bool = False,
) -> tuple[list[dict], int]:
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
                or (total < offset + count and not (allow_past_end and count == 0))
                or not all(isinstance(record, dict) for record in records)):
            raise DataError("Unexpected pagination metadata or observation list.")
        return records, total
    except (ValueError, KeyError, UnicodeError, RecursionError):
        raise DataError("Invalid provider JSON.") from None


def _retry_after(retry_after: str | None) -> int | None:
    if retry_after:
        try:
            if re.fullmatch(r"[0-9]{1,12}", retry_after):
                return min(int(retry_after), 86400)
            retry_time = parsedate_to_datetime(retry_after)
            return min(86400, max(0, int((retry_time - datetime.now(timezone.utc)).total_seconds() + 0.999)))
        except (ValueError, TypeError, OverflowError):
            pass
    return None


async def read_body(client: httpx.AsyncClient, params: dict[str, str | int], key: str) -> bytes:
    async with client.stream("GET", OGD_ENDPOINT, params=params) as response:
        status = response.status_code
        if status != 200:
            raise ProviderHTTPError(status, _retry_after(response.headers.get("Retry-After")))
        if response.headers.get("content-type", "").split(";")[0].lower() != "application/json":
            raise DataError("Expected a JSON provider response.")
        data = bytearray()
        async for chunk in response.aiter_bytes(chunk_size=65_536):
            data.extend(chunk)
            if len(data) > MAX_PAGE_BYTES:
                raise DataError("Provider page exceeds the byte limit.")
        if any(token.encode("utf-8") in data for token in {key, quote(key, safe=""), quote_plus(key, safe="")}):
            raise DataError("Provider response echoed credentials.")
        return bytes(data)
