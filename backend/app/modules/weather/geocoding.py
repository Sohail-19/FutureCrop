import re
import unicodedata
from math import isfinite
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from fastapi import HTTPException

from .provider import request_provider_json
from .schemas import LocationSearch, WeatherLocation

GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"
_DEVANAGARI = re.compile(r"[\u0900-\u097f]")
_OPTIONAL_FIELDS = ("admin1", "admin2", "admin3", "admin4", "country", "timezone")


def normalize_query(raw_query: str) -> str:
    query = unicodedata.normalize("NFC", " ".join(raw_query.split()))
    if not 2 <= len(query) <= 100 or not any(char.isalnum() for char in query) or any(ord(char) < 32 for char in query):
        raise HTTPException(422)
    return query


async def fetch_locations(client: httpx.AsyncClient, query: str) -> LocationSearch:
    payload = await request_provider_json(client, GEOCODING_URL, {
        "name": query, "countryCode": "IN", "count": 10, "format": "json",
        "language": "hi" if _DEVANAGARI.search(query) else "en",
    })
    try:
        if not isinstance(payload, dict) or payload.get("error", False) is not False:
            raise ValueError("Invalid geocoding result.")
        if "results" not in payload:
            elapsed = payload.get("generationtime_ms")
            if type(elapsed) not in (int, float) or not isfinite(elapsed) or elapsed < 0:
                raise ValueError("Invalid empty geocoding result.")
        results = payload.get("results", [])
        if not isinstance(results, list) or len(results) > 10:
            raise ValueError("Invalid geocoding result list.")
        locations: dict[int, WeatherLocation] = {}
        for item in results:
            if not isinstance(item, dict):
                raise ValueError("Invalid geocoding result entry.")
            # The country filter is also enforced on the response boundary.
            if item["country_code"] != "IN":
                continue
            fields = {key: item[key] for key in ("id", "name", "latitude", "longitude", "country_code")}
            for key in _OPTIONAL_FIELDS:
                value = item.get(key)
                fields[key] = (value.strip() or None) if isinstance(value, str) else value
            location = WeatherLocation.model_validate(fields)
            if location.timezone is not None:
                ZoneInfo(location.timezone)
            locations.setdefault(location.id, location)
        return LocationSearch(results=tuple(locations.values()))
    except (KeyError, TypeError, ValueError, OverflowError, ZoneInfoNotFoundError):
        raise HTTPException(502) from None
