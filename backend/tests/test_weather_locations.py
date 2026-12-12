from collections.abc import Callable

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.modules.weather import service

LOCATIONS = "/api/v1/weather/locations"
FORECAST = "/api/v1/weather/forecast"

# Synthetic location records for deterministic provider client tests.
INDIAN_PLACE = {
    "id": 101, "name": "Example Town", "latitude": 25.55, "longitude": 85.4,
    "admin1": "Bihar", "admin2": "Example District", "admin3": " ",
    "country": "India", "country_code": "IN", "timezone": "Asia/Kolkata",
}
PRIVATE = "geocoding-provider-diagnostics-must-stay-private"


@pytest.fixture
def location_client(application: FastAPI, monkeypatch: pytest.MonkeyPatch):
    def make(handler: Callable[[httpx.Request], httpx.Response]) -> TestClient:
        monkeypatch.setattr(
            "app.factory.create_weather_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)),
        )
        return TestClient(application)

    return make


@pytest.mark.parametrize(("query", "normalized", "language"), [
    ("  Example   Town, Bihar ", "Example Town, Bihar", "en"), ("पटना", "पटना", "hi"), ("800001", "800001", "en"),
])
def test_locations_are_localized_normalized_and_attributed(location_client, query, normalized, language):
    requests = []

    def upstream(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, json={"results": [
            INDIAN_PLACE, {**INDIAN_PLACE, "id": 102, "admin1": "Uttar Pradesh", "admin2": "Another District"},
            {**INDIAN_PLACE, "id": 103, "country_code": "NP"}, INDIAN_PLACE,
        ]})

    with location_client(upstream) as client:
        response = client.get(LOCATIONS, params={"q": query})
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    request, = requests
    assert request.method == "GET"
    assert (request.url.scheme, request.url.host, request.url.path) == ("https", "geocoding-api.open-meteo.com", "/v1/search")
    assert dict(request.url.params) == {"name": normalized, "countryCode": "IN", "count": "10", "format": "json", "language": language}
    payload = response.json()
    assert payload["results"] == [
        {**INDIAN_PLACE, "admin3": None, "admin4": None},
        {**INDIAN_PLACE, "id": 102, "admin1": "Uttar Pradesh", "admin2": "Another District", "admin3": None, "admin4": None},
    ]
    assert payload["attribution"]["data_source"] == "GeoNames"
    assert payload["attribution"]["data_source_url"] == "https://www.geonames.org/"


@pytest.mark.parametrize("query", [None, "एक"[:1], "  ", "!@", "a\x00b", "a" * 101])
def test_invalid_search_does_not_contact_provider(location_client, query):
    def upstream(_request: httpx.Request) -> httpx.Response:
        pytest.fail("Invalid place query reached the provider.")

    with location_client(upstream) as client:
        response = client.get(LOCATIONS, params={"q": query} if query is not None else {})
    error = response.json()["error"]
    assert response.status_code == 422
    assert error["code"] == "VALIDATION_ERROR"
    assert error["request_id"] == response.headers["X-Request-ID"]


def test_empty_queries_use_bounded_case_insensitive_cache_and_expire(location_client, monkeypatch):
    elapsed = 100.0
    monkeypatch.setattr(service, "monotonic", lambda: elapsed)
    monkeypatch.setattr(service, "CACHE_CAPACITY", 2)
    calls = []

    def upstream(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.params["name"])
        return httpx.Response(200, json={"generationtime_ms": 0.19})

    with location_client(upstream) as client:
        for query in ["Example  Town", "example town", "Second town", "Third town", "Example Town"]:
            response = client.get(LOCATIONS, params={"q": query})
            assert response.status_code == 200
            assert response.json()["results"] == []
        elapsed += 600
        assert client.get(LOCATIONS, params={"q": "Example Town"}).json()["results"] == []
    assert calls == ["Example Town", "Second town", "Third town", "Example Town", "Example Town"]


@pytest.mark.parametrize("payload", [
    {"results": "invalid"}, {}, {"error": True, "reason": PRIVATE}, {"results": [{**INDIAN_PLACE, "latitude": 92}]},
    {"results": [{**INDIAN_PLACE, "longitude": "85.4"}]}, {"results": [{**INDIAN_PLACE, "timezone": "bad/zone"}]},
    {"results": [{**INDIAN_PLACE, "name": " "}]}, {"results": [INDIAN_PLACE] * 11},
])
def test_unusable_provider_response_is_not_cached(location_client, payload):
    calls = 0

    def upstream(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(200, json=payload if calls == 1 else {"results": []})

    with location_client(upstream) as client:
        response = client.get(LOCATIONS, params={"q": "Example Town"})
        assert response.status_code == 502
        assert response.json()["error"]["code"] == "BAD_GATEWAY"
        assert PRIVATE not in response.text
        assert client.get(LOCATIONS, params={"q": "Example Town"}).json()["results"] == []
    assert calls == 2


@pytest.mark.parametrize(("failure", "status", "code"), [
    (httpx.ReadTimeout, 504, "GATEWAY_TIMEOUT"), (httpx.ConnectError, 502, "BAD_GATEWAY"), (None, 502, "BAD_GATEWAY"),
])
def test_provider_failure_is_sanitized(location_client, failure, status, code):
    def upstream(request: httpx.Request) -> httpx.Response:
        if failure:
            raise failure(PRIVATE, request=request)
        return httpx.Response(503, text=PRIVATE)

    with location_client(upstream) as client:
        response = client.get(LOCATIONS, params={"q": "Example Town"})
    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    assert response.json()["error"]["request_id"] == response.headers["X-Request-ID"]
    assert PRIVATE not in response.text


def test_location_throttling_shares_cooldown_with_forecast(location_client):
    calls = []

    def upstream(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.host)
        return httpx.Response(429, text=PRIVATE, headers={"Retry-After": "30"})

    with location_client(upstream) as client:
        first = client.get(LOCATIONS, params={"q": "Example Town"})
        second = client.get(LOCATIONS, params={"q": "Second Town"})
        forecast = client.get(FORECAST, params={"latitude": 0, "longitude": 0})
    for response in (first, second, forecast):
        assert response.status_code == 429
        assert response.headers["Retry-After"] == "30"
        assert response.json()["error"]["code"] == "RATE_LIMITED"
        assert PRIVATE not in response.text
    assert calls == ["geocoding-api.open-meteo.com"]
