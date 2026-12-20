import asyncio
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.core.config import ConfigurationError, load_settings
from app.factory import create_app
from app.modules.weather import provider, service
from app.modules.weather.advisories import evaluate_advisories
from app.modules.weather.advisory_schemas import Category
from app.modules.weather.intelligence import evaluate_intelligence
from app.modules.weather.schemas import Coordinates, WeatherForecast

PATH = "/api/v1/weather/forecast"
ADVISORIES = "/api/v1/weather/advisories"
REQUEST = {"latitude": 28.6139, "longitude": 77.209}
PRIVATE_MARKER = "weather-test-detail-that-must-not-leak"


@dataclass
class WeatherClock:
    now: datetime = datetime(2026, 7, 16, 12, 28, tzinfo=timezone.utc)
    elapsed: float = 5000

    def advance(self, seconds: float) -> None:
        self.now += timedelta(seconds=seconds)
        self.elapsed += seconds


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> WeatherClock:
    current = WeatherClock()

    class FrozenDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return current.now.astimezone(tz)

    monkeypatch.setattr(provider, "datetime", FrozenDatetime)
    monkeypatch.setattr(service, "datetime", FrozenDatetime)
    monkeypatch.setattr(service, "monotonic", lambda: current.elapsed)
    return current


def fixture_forecast(now: datetime, zone_name: str = "Asia/Kolkata") -> dict:
    """Synthetic Open-Meteo wire response, with varying hourly values to catch index errors."""
    local = now.astimezone(ZoneInfo(zone_name))
    fixed = timezone(local.utcoffset())
    first_hour = int(local.replace(minute=0, second=0, microsecond=0).timestamp())
    first_day = int(datetime.combine(local.date(), datetime.min.time(), fixed).timestamp())
    hours = [first_hour + i * 3600 for i in range(49)]
    days = [first_day + i * 86400 for i in range(7)]
    base_units = {
        "time": "unixtime", "temperature_2m": "°C", "relative_humidity_2m": "%",
        "precipitation": "mm", "weather_code": "wmo code", "wind_speed_10m": "km/h",
        "wind_direction_10m": "°", "wind_gusts_10m": "km/h",
    }
    return {
        "latitude": 28.58, "longitude": 77.19,
        "timezone": zone_name, "utc_offset_seconds": int(local.utcoffset().total_seconds()),
        "current_units": {**base_units, "interval": "seconds", "apparent_temperature": "°C", "is_day": ""},
        "current": {
            "time": int(now.timestamp()) // 900 * 900, "interval": 900, "temperature_2m": 28.5,
            "apparent_temperature": 30.5, "relative_humidity_2m": 78, "precipitation": 0.2,
            "weather_code": 61, "wind_speed_10m": 14.5, "wind_direction_10m": 233,
            "wind_gusts_10m": 25.1, "is_day": 1,
        },
        "hourly_units": {
            **base_units, "apparent_temperature": "°C", "precipitation_probability": "%", "soil_temperature_0cm": "°C",
            "soil_moisture_0_to_1cm": "m³/m³", "et0_fao_evapotranspiration": "mm",
        },
        "hourly": {
            "time": hours, "temperature_2m": [20 + i / 10 for i in range(49)],
            "apparent_temperature": [21.7] * 49, "relative_humidity_2m": [74] * 49, "precipitation": [0.5] * 49,
            "precipitation_probability": [65] * 49, "weather_code": [61] * 49,
            "wind_speed_10m": [12.4] * 49, "wind_direction_10m": [235] * 49,
            "wind_gusts_10m": [21.5] * 49, "soil_temperature_0cm": [25.1] * 49,
            "soil_moisture_0_to_1cm": [0.31] * 49, "et0_fao_evapotranspiration": [0.12] * 49,
        },
        "daily_units": {
            "time": "unixtime", "temperature_2m_min": "°C", "temperature_2m_max": "°C",
            "precipitation_sum": "mm", "precipitation_probability_max": "%", "weather_code": "wmo code",
            "wind_speed_10m_max": "km/h", "wind_gusts_10m_max": "km/h", "wind_direction_10m_dominant": "°",
            "sunrise": "unixtime", "sunset": "unixtime", "et0_fao_evapotranspiration": "mm",
        },
        "daily": {
            "time": days, "temperature_2m_min": [23.2] * 7, "temperature_2m_max": [32.1] * 7,
            "precipitation_sum": [3.4] * 7, "precipitation_probability_max": [85] * 7, "weather_code": [61] * 7,
            "wind_speed_10m_max": [20.1] * 7, "wind_gusts_10m_max": [37.1] * 7,
            "wind_direction_10m_dominant": [236] * 7, "sunrise": [day + 5 * 3600 for day in days],
            "sunset": [day + 19 * 3600 for day in days], "et0_fao_evapotranspiration": [2.8] * 7,
        },
    }


@pytest.fixture
def weather_client(monkeypatch: pytest.MonkeyPatch, application: FastAPI, clock: WeatherClock):
    def make(handler: Callable[[httpx.Request], httpx.Response] | None = None, app: FastAPI = application):
        if handler is None:
            def handler(_request: httpx.Request) -> httpx.Response:
                return httpx.Response(200, json=fixture_forecast(clock.now))

        monkeypatch.setattr(
            "app.factory.create_weather_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)),
        )
        return TestClient(app)

    return make


def assert_error(response: httpx.Response, status: int, code: str) -> None:
    assert response.status_code == status
    error = response.json()["error"]
    assert error["code"] == code
    assert error["request_id"] == response.headers["X-Request-ID"]
    assert len(error["request_id"]) == 32
    assert PRIVATE_MARKER not in response.text
    assert "https://api.open-meteo.com" not in response.text


def test_consolidated_metric_forecast(weather_client, clock: WeatherClock):
    payload = fixture_forecast(clock.now)
    calls = []

    def upstream(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return httpx.Response(200, json=payload)

    with weather_client(upstream) as client:
        response = client.get(PATH, params=REQUEST)
    assert response.status_code == 200
    assert len(calls) == 1
    request = calls[0]
    assert request.method == "GET"
    assert (request.url.scheme, request.url.host, request.url.path) == ("https", "api.open-meteo.com", "/v1/forecast")
    parameters = dict(request.url.params)
    for block in ("current", "hourly", "daily"):
        assert sorted(parameters.pop(block).split(",")) == sorted(payload[block].keys() - {"time", "interval"})
    assert parameters == {
        "latitude": "28.6139", "longitude": "77.209", "forecast_hours": "49", "forecast_days": "8",
        "timezone": "auto", "timeformat": "unixtime", "temperature_unit": "celsius",
        "wind_speed_unit": "kmh", "precipitation_unit": "mm",
    }
    data = response.json()
    assert data["requested_coordinates"] == REQUEST
    assert data["grid_coordinates"] == {"latitude": 28.58, "longitude": 77.19}
    assert data["timezone"] == "Asia/Kolkata"
    assert data["daily_utc_offset_seconds"] == 19_800
    assert data["provider"]["name"] == "Open-Meteo"
    assert data["provider"]["license_url"] == "https://creativecommons.org/licenses/by/4.0/"
    assert data["retrieved_at"] == "2026-07-16T12:28:00Z"
    assert data["model_updated_at"] is None
    assert data["cache"] == {"hit": False, "age_seconds": 0, "ttl_seconds": 600, "expires_at": "2026-07-16T12:38:00Z"}
    assert data["current"] == {
        "time": "2026-07-16T17:45:00+05:30", "interval_seconds": 900, "temperature_c": 28.5,
        "apparent_temperature_c": 30.5, "relative_humidity_percent": 78.0, "precipitation_mm": 0.2,
        "weather_code": 61, "wind_speed_kmh": 14.5, "wind_direction_degrees": 233.0, "wind_gusts_kmh": 25.1,
        "is_day": True,
    }
    assert len(data["hourly"]) == 48
    assert data["hourly"][0] == {
        "time": "2026-07-16T17:00:00+05:30", "temperature_c": 20.0, "relative_humidity_percent": 74.0,
        "apparent_temperature_c": 21.7, "precipitation_mm": 0.5, "precipitation_probability_percent": 65.0, "weather_code": 61,
        "wind_speed_kmh": 12.4, "wind_direction_degrees": 235.0, "wind_gusts_kmh": 21.5,
        "soil_temperature_0cm_c": 25.1, "soil_moisture_0_to_1cm_m3_m3": 0.31, "reference_et0_mm": 0.12,
    }
    assert data["hourly"][-1]["time"] == "2026-07-18T16:00:00+05:30"
    assert [day["date"] for day in data["daily"]] == [f"2026-07-{day}" for day in range(16, 23)]
    assert data["daily"][0] == {
        "date": "2026-07-16", "temperature_min_c": 23.2, "temperature_max_c": 32.1,
        "precipitation_total_mm": 3.4, "precipitation_probability_max_percent": 85.0,
        "wind_speed_max_kmh": 20.1, "wind_gusts_max_kmh": 37.1, "wind_direction_dominant_degrees": 236.0,
        "weather_code": 61, "sunrise": "2026-07-16T05:00:00+05:30", "sunset": "2026-07-16T19:00:00+05:30",
        "reference_et0_mm": 2.8,
    }
    assert data["validity"] == {
        "hourly_start": "2026-07-16T17:00:00+05:30", "hourly_end": "2026-07-18T16:00:00+05:30",
        "daily_start": "2026-07-16T00:00:00+05:30", "daily_end": "2026-07-23T00:00:00+05:30",
    }


def test_forecast_openapi_uses_shared_errors_and_coordinate_query_parameters(client: TestClient):
    operation = client.get("/openapi.json").json()["paths"][PATH]["get"]
    assert {parameter["name"]: (parameter["in"], parameter["required"]) for parameter in operation["parameters"]} == {
        "latitude": ("query", True), "longitude": ("query", True),
    }
    responses = operation["responses"]
    assert responses["200"]["content"]["application/json"]["schema"]["$ref"].endswith("/WeatherForecast")
    for status in ("422", "429", "500", "502", "503", "504"):
        assert responses[status]["content"]["application/json"]["schema"]["$ref"].endswith("/ErrorResponse")


@pytest.mark.parametrize("query", [
    {}, {"latitude": 1}, {"longitude": 1}, {**REQUEST, "latitude": 90.01}, {**REQUEST, "longitude": -180.01},
    {**REQUEST, "latitude": "NaN"}, {**REQUEST, "longitude": "inf"}, {**REQUEST, "longitude": PRIVATE_MARKER},
])
def test_invalid_coordinates_never_call_provider(weather_client, query: dict):
    def upstream(_request: httpx.Request) -> httpx.Response:
        pytest.fail("Invalid coordinates reached the provider.")

    with weather_client(upstream) as client:
        response = client.get(PATH, params=query)
    assert_error(response, 422, "VALIDATION_ERROR")
    assert response.json()["error"]["field_errors"][0]["source"] == "query"


def test_reports_missing_variables_and_solar_events_as_null(weather_client, clock: WeatherClock):
    payload = fixture_forecast(clock.now)
    del payload["latitude"], payload["longitude"]
    payload["current"]["is_day"] = None
    payload["hourly"]["precipitation"][0] = None
    del payload["hourly"]["apparent_temperature"], payload["hourly_units"]["apparent_temperature"]
    payload["hourly"]["soil_moisture_0_to_1cm"][0] = None
    del payload["hourly"]["soil_temperature_0cm"], payload["hourly_units"]["soil_temperature_0cm"]
    del payload["hourly"]["et0_fao_evapotranspiration"], payload["hourly_units"]["et0_fao_evapotranspiration"]
    payload["daily"]["et0_fao_evapotranspiration"] = None
    payload["daily"]["sunset"][0] = (1 << 63) - 1
    with weather_client(lambda _: httpx.Response(200, json=payload)) as client:
        response = client.get(PATH, params=REQUEST)
    assert response.status_code == 200
    data = response.json()
    assert data["grid_coordinates"] is None
    assert data["current"]["is_day"] is None
    assert data["hourly"][0]["precipitation_mm"] is None
    assert all(row["apparent_temperature_c"] is None for row in data["hourly"])
    assert data["hourly"][0]["soil_moisture_0_to_1cm_m3_m3"] is None
    assert data["hourly"][1]["soil_moisture_0_to_1cm_m3_m3"] == 0.31
    assert all(row["soil_temperature_0cm_c"] is None and row["reference_et0_mm"] is None for row in data["hourly"])
    assert all(row["reference_et0_mm"] is None for row in data["daily"])
    assert data["daily"][0]["sunset"] is None


def test_repeated_hour_has_distinct_offsets_and_daily_boundaries(weather_client, clock: WeatherClock):
    clock.now = datetime(2026, 11, 1, 5, 23, tzinfo=timezone.utc)
    payload = fixture_forecast(clock.now, "America/New_York")
    with weather_client(lambda _: httpx.Response(200, json=payload)) as client:
        data = client.get(PATH, params=REQUEST).json()
    assert [row["time"] for row in data["hourly"][:3]] == [
        "2026-11-01T01:00:00-04:00", "2026-11-01T01:00:00-05:00", "2026-11-01T02:00:00-05:00",
    ]
    assert data["daily"][0]["date"] == "2026-11-01"
    assert data["validity"]["daily_start"] == "2026-11-01T00:00:00-04:00"
    assert data["daily_utc_offset_seconds"] == -14_400


def test_cache_uses_exact_coordinates_slides_hourly_window_and_expires(weather_client, clock: WeatherClock):
    calls = []

    def upstream(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.params["latitude"])
        return httpx.Response(200, json=fixture_forecast(clock.now))

    with weather_client(upstream) as client:
        first = client.get(PATH, params=REQUEST).json()
        clock.advance(120)  # 17:58 -> 18:00 in India; the cached lookahead covers the new hour.
        hit = client.get(PATH, params={**REQUEST, "latitude": "28.61390"}).json()
        assert hit["cache"] == {**first["cache"], "hit": True, "age_seconds": 120}
        assert hit["retrieved_at"] == first["retrieved_at"]
        assert hit["hourly"][0]["time"] == "2026-07-16T18:00:00+05:30"
        assert hit["hourly"][0]["temperature_c"] == 20.1
        assert hit["hourly"][-1]["time"] == "2026-07-18T17:00:00+05:30"
        assert client.get(PATH, params={**REQUEST, "latitude": 28.61391}).json()["cache"]["hit"] is False
        clock.advance(480)
        updated = client.get(PATH, params=REQUEST).json()
        assert updated["cache"]["hit"] is False
        assert updated["retrieved_at"] != first["retrieved_at"]
    assert calls == ["28.6139", "28.61391", "28.6139"]


def test_cache_rolls_over_at_local_midnight(weather_client, clock: WeatherClock):
    clock.now = datetime(2026, 7, 16, 18, 27, tzinfo=timezone.utc)
    with weather_client() as client:
        first = client.get(PATH, params=REQUEST).json()
        clock.advance(180)
        next_day = client.get(PATH, params=REQUEST).json()
    assert first["cache"]["expires_at"] == "2026-07-16T18:30:00Z"
    assert first["daily"][0]["date"] == "2026-07-16"
    assert next_day["cache"]["hit"] is False
    assert next_day["daily"][0]["date"] == "2026-07-17"
    assert next_day["hourly"][0]["time"] == "2026-07-17T00:00:00+05:30"


def test_provider_can_start_before_the_local_day_and_hour(weather_client, clock: WeatherClock):
    clock.now = datetime(2026, 7, 16, 18, 37, tzinfo=timezone.utc)
    payload = fixture_forecast(clock.now - timedelta(hours=1))
    payload["current"]["time"] += 3600
    # The eighth upstream day lets the endpoint discard yesterday and still return seven calendar days.
    for name, column in payload["daily"].items():
        column.append(column[-1] + 86400 if name in ("time", "sunrise", "sunset") else column[-1])
    with weather_client(lambda _: httpx.Response(200, json=payload)) as client:
        response = client.get(PATH, params=REQUEST)
    assert response.status_code == 200
    data = response.json()
    assert len(data["hourly"]) == 48
    assert data["hourly"][0]["time"] == "2026-07-17T00:00:00+05:30"
    assert [day["date"] for day in data["daily"]] == [f"2026-07-{day}" for day in range(17, 24)]
    assert data["validity"]["daily_end"] == "2026-07-24T00:00:00+05:30"


def test_cache_ttl_can_be_configured(weather_client, monkeypatch: pytest.MonkeyPatch, clock: WeatherClock):
    monkeypatch.setenv("FUTURECROP_WEATHER_CACHE_TTL_SECONDS", "30")
    app = create_app(load_settings(env_file=None))
    with weather_client(app=app) as client:
        assert client.get(PATH, params=REQUEST).json()["cache"]["ttl_seconds"] == 30
        clock.advance(30)
        assert client.get(PATH, params=REQUEST).json()["cache"]["hit"] is False


@pytest.mark.parametrize("ttl", ["0", "3601"])
def test_out_of_range_cache_ttl_is_rejected(monkeypatch: pytest.MonkeyPatch, ttl: str):
    monkeypatch.setenv("FUTURECROP_WEATHER_CACHE_TTL_SECONDS", ttl)
    with pytest.raises(ConfigurationError, match="FUTURECROP_WEATHER_CACHE_TTL_SECONDS"):
        load_settings(env_file=None)


@pytest.mark.parametrize("status", [302, 400, 500, 503])
def test_upstream_http_errors_use_safe_envelope(weather_client, status: int):
    with weather_client(lambda _: httpx.Response(status, text=PRIVATE_MARKER)) as client:
        response = client.get(PATH, params=REQUEST)
    assert_error(response, 502, "BAD_GATEWAY")


@pytest.mark.parametrize(("failure", "status", "code"), [
    (httpx.ConnectError, 502, "BAD_GATEWAY"), (httpx.ReadTimeout, 504, "GATEWAY_TIMEOUT"),
])
def test_transport_errors_use_safe_envelope(weather_client, failure, status: int, code: str):
    def upstream(request: httpx.Request) -> httpx.Response:
        raise failure(PRIVATE_MARKER, request=request)

    with weather_client(upstream) as client:
        response = client.get(PATH, params=REQUEST)
    assert_error(response, status, code)


@pytest.mark.parametrize("delay", [45, 24128])
def test_provider_quota_cooldown_preserves_good_cached_forecasts(weather_client, clock: WeatherClock, delay):
    calls = 0

    def upstream(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 2:
            return httpx.Response(429, text=PRIVATE_MARKER, headers={"Retry-After": str(delay)})
        return httpx.Response(200, json=fixture_forecast(clock.now))

    with weather_client(upstream) as client:
        other = {**REQUEST, "latitude": 29}
        assert client.get(PATH, params=REQUEST).is_success
        limited = client.get(PATH, params=other)
        assert_error(limited, 429, "RATE_LIMITED")
        assert limited.headers["Retry-After"] == str(delay)
        assert limited.headers["X-Provider-Error"] == "provider-rate-limit"
        clock.advance(20)
        limited_again = client.get(PATH, params=other)
        assert_error(limited_again, 429, "RATE_LIMITED")
        assert limited_again.headers["Retry-After"] == str(delay - 20)
        assert client.get(PATH, params=REQUEST).json()["cache"]["hit"] is True
        assert calls == 2
        clock.advance(delay - 20)
        assert client.get(PATH, params=other).is_success
    assert calls == 3


@pytest.mark.parametrize("window", ["86400", PRIVATE_MARKER, None])
def test_provider_quota_diagnostic_only_logs_recognized_windows(caplog, window):
    headers = {"Retry-After": "24128"}
    if window is not None:
        headers["X-RateLimit-Window"] = window

    async def request():
        async with httpx.AsyncClient(transport=httpx.MockTransport(
            lambda _: httpx.Response(429, headers=headers, text=PRIVATE_MARKER)
        )) as client:
            with pytest.raises(HTTPException) as error:
                await provider.request_provider_json(client, provider.FORECAST_URL, REQUEST)
            assert error.value.headers == {"Retry-After": "24128"}

    asyncio.run(request())
    assert PRIVATE_MARKER not in caplog.text
    assert ("event=upstream_quota_window window_seconds=86400" in caplog.text) == (window == "86400")


@pytest.mark.parametrize(("header", "delay"), [(PRIVATE_MARKER, 60), ("Thu, 16 Jul 2026 12:29:00 GMT", 60)])
def test_retry_after_is_normalized_before_forwarding(weather_client, clock: WeatherClock, header: str, delay: int):
    clock.now = datetime(2026, 7, 16, 12, 28, tzinfo=timezone.utc)
    with weather_client(lambda _: httpx.Response(429, headers={"Retry-After": header})) as client:
        response = client.get(PATH, params=REQUEST)
    assert_error(response, 429, "RATE_LIMITED")
    assert response.headers["Retry-After"] == str(delay)


@pytest.mark.parametrize("retry_after", [None, PRIVATE_MARKER])
def test_quota_reset_header_preserves_full_cooldown_when_retry_after_is_missing_or_invalid(weather_client, clock, retry_after):
    delay = 23 * 3600
    headers = {"X-RateLimit-Reset": str(int(clock.now.timestamp()) + delay)}
    if retry_after is not None:
        headers["Retry-After"] = retry_after
    calls = []

    def upstream(request):
        calls.append(request)
        if len(calls) == 1:
            return httpx.Response(429, headers=headers, text=PRIVATE_MARKER)
        return httpx.Response(200, json=fixture_forecast(clock.now))

    with weather_client(upstream) as client:
        response = client.get(PATH, params=REQUEST)
        assert_error(response, 429, "RATE_LIMITED")
        assert response.headers["X-Provider-Error"] == "provider-rate-limit"
        assert response.headers["Retry-After"] == str(delay)
        clock.advance(60)
        blocked = client.get(ADVISORIES, params=REQUEST)
        assert blocked.headers["Retry-After"] == str(delay - 60)
        blocked_search = client.get("/api/v1/weather/locations", params={"q": "Patna"})
        assert blocked_search.headers["X-Provider-Error"] == "provider-rate-limit"
        assert len(calls) == 1
        clock.advance(delay - 60)
        assert client.get(PATH, params=REQUEST).is_success
    assert len(calls) == 2


@pytest.mark.parametrize(("retry_after", "reset_offset", "expected"), [
    ("45", 3_600, 45), (None, -1, 60), (None, 86_401, 60), (None, 86_400, 86_400),
])
def test_weather_reset_header_validation(clock, retry_after, reset_offset, expected):
    reset = str(int(clock.now.timestamp()) + reset_offset)
    assert provider._retry_delay(retry_after, reset) == expected


@pytest.mark.parametrize(("block", "field", "invalid"), [
    ("hourly", "temperature_2m", [19]), ("daily", "sunset", [None]),
    ("hourly_units", "temperature_2m", "°F"), ("hourly_units", "soil_moisture_0_to_1cm", "%"),
    ("daily_units", "wind_speed_10m_max", "mph"), ("current_units", "interval", "minutes"),
    ("current", "time", True), ("current", "is_day", 2), ("current", "relative_humidity_2m", 101),
])
def test_inconsistent_values_or_units_are_rejected(weather_client, clock: WeatherClock, block: str, field: str, invalid):
    payload = fixture_forecast(clock.now)
    payload[block][field] = invalid
    with weather_client(lambda _: httpx.Response(200, json=payload)) as client:
        response = client.get(PATH, params=REQUEST)
    assert_error(response, 502, "BAD_GATEWAY")


@pytest.mark.parametrize("variant", [
    "invalid_json", "non_json", "oversize", "timezone", "offset", "gap", "old_days", "old_current",
])
def test_malformed_forecasts_are_rejected_without_caching(weather_client, clock: WeatherClock, variant: str):
    payload = fixture_forecast(clock.now)
    if variant == "timezone":
        payload["timezone"] = "Unknown/Weather"
    elif variant == "offset":
        payload["utc_offset_seconds"] = 0
    elif variant == "gap":
        payload["hourly"]["time"][5] += 3600
    elif variant == "old_days":
        payload["daily"] = fixture_forecast(clock.now - timedelta(days=1))["daily"]
    elif variant == "old_current":
        payload["current"]["time"] -= 7200

    calls = 0

    def upstream(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 2:
            return httpx.Response(200, json=fixture_forecast(clock.now))
        if variant == "invalid_json":
            return httpx.Response(200, text=PRIVATE_MARKER, headers={"Content-Type": "application/json"})
        if variant == "non_json":
            return httpx.Response(200, text=PRIVATE_MARKER)
        if variant == "oversize":
            return httpx.Response(200, content=b" " * (provider.MAX_RESPONSE_BYTES + 1), headers={"Content-Type": "application/json"})
        return httpx.Response(200, json=payload)

    with weather_client(upstream) as client:
        assert_error(client.get(PATH, params=REQUEST), 502, "BAD_GATEWAY")
        assert client.get(PATH, params=REQUEST).is_success
    assert calls == 2


def test_concurrent_requests_share_fetch_even_when_first_waiter_cancels(clock: WeatherClock):
    async def scenario() -> None:
        starts = asyncio.Event()
        release = asyncio.Event()
        calls = 0

        async def upstream(_request: httpx.Request) -> httpx.Response:
            nonlocal calls
            calls += 1
            starts.set()
            await release.wait()
            return httpx.Response(200, json=fixture_forecast(clock.now))

        async with httpx.AsyncClient(transport=httpx.MockTransport(upstream)) as client:
            forecasts = service.WeatherService(client, 600)
            coordinates = Coordinates(**REQUEST)
            first = asyncio.create_task(forecasts.get_forecast(coordinates))
            await starts.wait()
            second = asyncio.create_task(forecasts.get_forecast(coordinates))
            first.cancel()
            with pytest.raises(asyncio.CancelledError):
                await first
            release.set()
            assert (await second).hourly[0].temperature_c == 20.0
            assert (await forecasts.get_forecast(coordinates)).cache.hit is True
            await forecasts.close()
        assert calls == 1

    asyncio.run(scenario())


def test_cache_evicts_least_recently_used(weather_client, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(service, "CACHE_CAPACITY", 2)
    with weather_client() as client:
        for latitude, hit in [(1, False), (2, False), (1, True), (3, False), (1, True), (2, False)]:
            result = client.get(PATH, params={**REQUEST, "latitude": latitude})
            assert result.json()["cache"]["hit"] is hit


def test_in_flight_limit_and_shutdown_are_bounded(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(service, "MAX_IN_FLIGHT", 1)

    async def scenario() -> None:
        starts = asyncio.Event()

        async def upstream(_request: httpx.Request) -> httpx.Response:
            starts.set()
            await asyncio.Future()
            pytest.fail("The waiting request should be cancelled by shutdown.")

        async with httpx.AsyncClient(transport=httpx.MockTransport(upstream)) as client:
            forecasts = service.WeatherService(client, 600)
            first = asyncio.create_task(forecasts.get_forecast(Coordinates(**REQUEST)))
            await starts.wait()
            with pytest.raises(HTTPException) as rejected:
                await forecasts.get_forecast(Coordinates(latitude=0, longitude=0))
            assert rejected.value.status_code == 503
            await forecasts.close()
            with pytest.raises(asyncio.CancelledError):
                await first

    asyncio.run(scenario())


def test_advisories_use_the_forecast_snapshot_and_public_coordinate_contract(weather_client, clock):
    payload = fixture_forecast(clock.now)
    calls = []

    def upstream(request):
        calls.append(request.url.path)
        return httpx.Response(200, json=payload)

    with weather_client(upstream) as api:
        assert_error(api.get(ADVISORIES, params={**REQUEST, "latitude": "NaN"}), 422, "VALIDATION_ERROR")
        assert not calls
        forecast = api.get(PATH, params=REQUEST).json()
        response = api.get(ADVISORIES, params=REQUEST)
        schema = api.get("/openapi.json").json()["paths"][ADVISORIES]["get"]

    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    assert calls == ["/v1/forecast"]
    assert {param["name"] for param in schema["parameters"]} == {"latitude", "longitude"}
    assert set(schema["responses"]) == {"200", "422", "429", "500", "502", "503", "504"}
    data = response.json()
    assert data["retrieved_at"] == forecast["retrieved_at"]
    assert data["cache"]["hit"]
    items = {item["category"]: item for item in data["advisories"]}
    assert list(items) == ["irrigation", "sowing", "harvesting", "pesticide_spraying", "fertilizer"]
    assert [item["status"] for item in items.values()] == ["caution", "caution", "unfavorable", "unfavorable", "caution"]
    for category, item in items.items():
        assert item["rule_version"] == 1 and item["rule_id"] == f"weather.{category}"
        assert all(source["url"].startswith("https://") for source in item["sources"])
        assert item["explanation"] and item["limitations"]
        assert datetime.fromisoformat(item["period"]["start"]) >= clock.now
        evidence = {row["metric"]: row["value"] for row in item["evidence"]}
        for threshold in item["matched_screening_thresholds"]:
            actual = evidence[threshold["metric"]]
            target = threshold["value"]
            assert {"gt": actual > target, "gte": actual >= target, "lte": actual <= target}[threshold["comparison"]]
    assert items["irrigation"]["period"] == {
        "start": "2026-07-16T18:00:00+05:30", "end": "2026-07-17T18:00:00+05:30",
    }
    assert {entry["metric"]: entry["value"] for entry in items["irrigation"]["evidence"]}["rain_total"] == 12
    assert items["irrigation"]["translations"]["recommendation"][0]["key"]
    assert items["irrigation"]["translations"]["limitations.0"][0]["key"] == "check_root_zone_moisture_crop_stage_drainage"
    assert items["irrigation"]["sources"][0]["translations"]["title"][0]["key"]


def test_advisory_provider_error_is_sanitized(weather_client):
    with weather_client(lambda _: httpx.Response(502, text=PRIVATE_MARKER)) as api:
        assert_error(api.get(ADVISORIES, params=REQUEST), 502, "BAD_GATEWAY")


@pytest.fixture
def screening_forecast(weather_client, clock):
    with weather_client() as api:
        forecast = WeatherForecast.model_validate(api.get(PATH, params=REQUEST).json())

    def make(**hourly):
        return forecast.model_copy(update={"hourly": tuple(hour.model_copy(update={
            "precipitation_mm": 0, "precipitation_probability_percent": 10, "temperature_c": 23,
            "soil_temperature_0cm_c": 22, "soil_moisture_0_to_1cm_m3_m3": 0.28, "reference_et0_mm": 0.1,
            "relative_humidity_percent": 60, "wind_speed_kmh": 8, "wind_gusts_kmh": 12,
            **hourly,
        }) for hour in forecast.hourly)})

    return make


@pytest.mark.parametrize("index,field,below,boundary,result", [
    (0, "reference_et0_mm", 0.16, 4 / 24, "caution"),
    (1, "precipitation_mm", 0.62, 0.625, "unfavorable"),
    (1, "soil_temperature_0cm_c", 34.9, 35, "caution"),
    (2, "relative_humidity_percent", 84.9, 85, "caution"),
    (2, "wind_speed_kmh", 24.9, 35, "unfavorable"),
    (3, "wind_gusts_kmh", 19.9, 20, "unfavorable"),
    (4, "precipitation_mm", 0.19, 0.625, "unfavorable"),
])
def test_activity_thresholds_are_inclusive(screening_forecast, clock, index, field, below, boundary, result):
    at = evaluate_advisories(screening_forecast(**{field: boundary}), clock.now).advisories[index]
    prior = evaluate_advisories(screening_forecast(**{field: below}), clock.now).advisories[index]
    assert at.status == result and at.matched_screening_thresholds
    assert prior.status == ("caution" if index == 3 else "potentially_favorable")
    assert not prior.matched_screening_thresholds


def test_conflicting_conditions_and_missing_weather_are_not_reported_as_clear(screening_forecast, clock):
    forecast = screening_forecast(precipitation_mm=0, precipitation_probability_percent=70, wind_gusts_kmh=22,
                                  soil_temperature_0cm_c=None, soil_moisture_0_to_1cm_m3_m3=None)
    irrigation, sowing, harvest, spraying, fertilizer = evaluate_advisories(forecast, clock.now).advisories
    assert irrigation.status == "caution"
    assert irrigation.missing_weather == ("soil_moisture_min",)
    assert sowing.status == "insufficient_data"
    assert set(sowing.missing_weather) == {"soil_temperature_min", "soil_temperature_max"}
    assert harvest.status == "caution"
    assert spraying.status == "unfavorable"
    assert spraying.matched_screening_thresholds[0].metric == "gust_max"
    assert fertilizer.status == "caution"
    assert fertilizer.missing_weather == ("soil_moisture_min",)


def test_dry_windows_exclude_elapsed_and_wet_hours_and_can_cross_midnight(screening_forecast, clock):
    # 23:20 IST. The preceding interval and the partial current interval are outside the screen.
    now = clock.now.replace(hour=17, minute=50)
    data = screening_forecast()
    hours = tuple(hour.model_copy(update={"precipitation_mm": 50 if i <= 8 else 0})
                  for i, hour in enumerate(data.hourly))
    result = evaluate_advisories(data.model_copy(update={
        "hourly": hours, "cache": data.cache.model_copy(update={"expires_at": now + timedelta(minutes=5)}),
    }), now)
    harvesting = result.advisories[2]
    assert harvesting.status == "potentially_favorable"
    assert harvesting.period.start.isoformat() == "2026-07-17T01:00:00+05:30"
    assert harvesting.period.end.isoformat() == "2026-07-17T04:00:00+05:30"
    assert result.advisories[0].period.start.isoformat() == "2026-07-17T00:00:00+05:30"


def test_expired_and_gapped_forecasts_do_not_offer_windows(screening_forecast, clock):
    data = screening_forecast()
    stale = evaluate_advisories(data, data.cache.expires_at)
    assert all(item.status == "insufficient_data" and item.period is None for item in stale.advisories)
    gapped = evaluate_advisories(data.model_copy(update={"hourly": data.hourly[:12] + data.hourly[13:]}), clock.now)
    assert gapped.advisories[0].period is None
    assert gapped.advisories[2].period is not None
    translation = gapped.advisories[0].translations["explanation"][0]
    assert translation.key == "no_upcoming_period"
    assert translation.params == {"hours": 24}
    assert "24-hour" in gapped.advisories[0].explanation


def test_spraying_passes_only_as_a_check_against_label(screening_forecast, clock):
    data = screening_forecast()
    spraying = evaluate_advisories(data, clock.now).advisories[3]
    assert spraying.status == "caution"
    assert "product label" in spraying.recommendation
    assert all("safe" not in text.lower() for text in (spraying.recommendation, spraying.explanation))


INTELLIGENCE = "/api/v1/weather/intelligence"


def test_intelligence_reuses_the_public_forecast_cache_and_validates_selection(weather_client, clock):
    requests = []

    def upstream(request):
        requests.append(request.url.path)
        return httpx.Response(200, json=fixture_forecast(clock.now))

    with weather_client(upstream) as api:
        for bad in ({"latitude": "NaN"}, {"crop": "Private crop label"}, {"activity": "unknown"}):
            assert_error(api.get(INTELLIGENCE, params={**REQUEST, **bad}), 422, "VALIDATION_ERROR")
        assert requests == []
        forecast = api.get(PATH, params=REQUEST).json()
        response = api.get(INTELLIGENCE, params={**REQUEST, "crop": "wheat", "stage": "grain-filling", "activity": "sowing"})
        generic = api.get(INTELLIGENCE, params={**REQUEST, "crop": "unlisted"})
    assert response.status_code == generic.status_code == 200
    assert requests == ["/v1/forecast"]
    report = response.json()
    assert report["cache"]["hit"] and report["retrieved_at"] == forecast["retrieved_at"]
    assert response.headers["Cache-Control"] == "no-store"
    assert report["crop_guidance"]["rule_id"] == "weather.crop.wheat.grain-filling"
    assert report["crop_guidance"]["translations"]["title"]
    assert report["crop_guidance"]["translations"]["limitations.0"]
    assert report["planner"]["activity"] == "sowing"
    assert generic.json()["crop_guidance"]["status"] == "general_weather"


def test_intelligence_uses_safe_provider_errors(weather_client):
    with weather_client(lambda _: httpx.Response(502, text=PRIVATE_MARKER)) as api:
        assert_error(api.get(INTELLIGENCE, params=REQUEST), 502, "BAD_GATEWAY")


def test_windows_rank_later_dry_hours_over_wet_hours_and_never_include_elapsed_time(screening_forecast, clock):
    data = screening_forecast()
    hours = tuple(hour.model_copy(update={"precipitation_mm": 1 if index < 6 else 0,
                                          "relative_humidity_percent": None if index == 10 else 75})
                  for index, hour in enumerate(data.hourly))
    result = evaluate_intelligence(data.model_copy(update={"hourly": hours}), clock.now, Category.HARVESTING, None, None)
    windows = result.planner.windows
    assert result.forecast_hours == 46
    assert result.planner.incomplete_windows > 0
    assert windows[0].status == "potentially_favorable"
    assert windows[0].period.start.isoformat() == "2026-07-16T22:00:00+05:30"
    assert windows[0].period.end.isoformat() == "2026-07-17T01:00:00+05:30"
    assert [window.rank for window in windows] == list(range(1, len(windows) + 1))
    assert all(window.duration_hours == 3 and window.period.start >= clock.now for window in windows)
    assert all(window.rule_id == "weather.harvesting" for window in windows)


@pytest.mark.parametrize("crop,stage,status", [
    ("rice", "flowering", "stage_guidance"), ("rice", "maturity", "stage_guidance"),
    ("wheat", "grain-filling", "stage_guidance"), ("maize", "tasseling-silking", "stage_guidance"),
    ("mustard", "flowering", "stage_guidance"), ("potato", "tuber-bulking", "stage_guidance"),
    ("cotton", "square-boll-formation", "stage_guidance"), ("sugarcane", "cane-formation", "stage_guidance"),
    ("wheat", "tuber-bulking", "general_weather"), ("wheat", None, "general_weather"),
    ("unknown", "flowering", "general_weather"),
])
def test_crop_specific_guidance_only_runs_for_reviewed_crop_stage_pairs(screening_forecast, clock, crop, stage, status):
    result = evaluate_intelligence(screening_forecast(precipitation_mm=0.5, temperature_c=36), clock.now,
                                   Category.IRRIGATION, crop, stage)
    assert result.crop_guidance.status == status
    assert result.crop_guidance.sources and result.crop_guidance.period is not None
    if status == "stage_guidance":
        assert result.crop_guidance.rule_id == f"weather.crop.{crop}.{stage}"
    else:
        assert result.crop_guidance.rule_id == "weather.crop.general"


def test_disease_screen_distinguishes_scouting_conditions_and_missing_inputs(screening_forecast, clock):
    def assess(stage="tuber-initiation", **conditions):
        report = evaluate_intelligence(screening_forecast(**conditions), clock.now, Category.HARVESTING, "potato", stage)
        return report.disease_indicators[0]

    conducive = assess(temperature_c=20, relative_humidity_percent=88, precipitation_mm=0.2)
    assert conducive.status == "conditions_conducive"
    assert conducive.disease == "late_blight" and conducive.sources
    assert any(reading.unit == "h" and reading.value == 6 for reading in conducive.evidence)
    assert any("Leaf wetness is unmeasured" in item for item in conducive.limitations)
    assert assess(temperature_c=20, relative_humidity_percent=88, precipitation_mm=0).status == "screen_not_met"
    for incomplete in (assess(temperature_c=None), assess(relative_humidity_percent=None), assess(stage=None)):
        assert incomplete.status == "insufficient_data"
        assert incomplete.missing_inputs


@pytest.mark.parametrize("field,below,crossed,hazard", [
    ("precipitation_mm", 2.687, 64.5 / 24, "heavy_precipitation"),
    ("wind_speed_kmh", 29.9, 30, "strong_wind"), ("wind_gusts_kmh", 39.9, 40, "strong_wind"),
    ("weather_code", 94, 95, "thunderstorms"), ("temperature_c", 39.9, 40, "high_temperature"),
    ("temperature_c", 4.1, 4, "low_temperature"),
])
def test_hazard_boundaries_and_overlapping_forecast_intervals(screening_forecast, clock, field, below, crossed, hazard):
    before = evaluate_intelligence(screening_forecast(**{field: below}), clock.now, Category.HARVESTING, None, None)
    assert not any(alert.hazard == hazard for alert in before.hazards)
    report = evaluate_intelligence(screening_forecast(**{field: crossed}), clock.now, Category.HARVESTING, None, None)
    flagged = [alert for alert in report.hazards if alert.hazard == hazard]
    assert len(flagged) == 1
    assert flagged[0].evidence and flagged[0].sources
    assert flagged[0].period.start >= clock.now


def test_incomplete_and_expired_forecasts_do_not_produce_clear_results(screening_forecast, clock):
    data = screening_forecast(precipitation_mm=None, weather_code=None)
    partial = evaluate_intelligence(data, clock.now, Category.HARVESTING, "potato", "tuber-bulking")
    assert partial.crop_guidance.status == partial.disease_indicators[0].status == "insufficient_data"
    assert "heavy_precipitation" in partial.incomplete_hazards and "thunderstorms" in partial.incomplete_hazards
    assert all(window.status == "insufficient_data" for window in partial.planner.windows)
    expired = evaluate_intelligence(data, data.cache.expires_at, Category.HARVESTING, "potato", "tuber-bulking")
    assert expired.forecast_hours == 0 and not expired.planner.windows and not expired.hazards


def test_weather_budget_counts_only_new_upstream_attempts_and_exposes_cooldown(weather_client, clock):
    from app.core.config import Settings
    calls = []

    def respond(request):
        calls.append(request)
        return httpx.Response(200, json=fixture_forecast(clock.now))

    app = create_app(Settings(_env_file=None, weather_requests_per_minute=1, weather_requests_per_day=2))
    origin = {"Origin": "http://localhost:5173"}
    with weather_client(respond, app) as client:
        assert client.get(PATH, params=REQUEST).is_success
        assert client.get(ADVISORIES, params=REQUEST).is_success
        other = {**REQUEST, "latitude": 29}
        blocked = client.get(PATH, params=other, headers=origin)
        assert_error(blocked, 429, "RATE_LIMITED")
        assert blocked.headers["X-Provider-Error"] == "application-rate-limit"
        assert blocked.headers["Retry-After"] == "60"
        assert {"retry-after", "x-provider-error"} <= {name.strip().lower() for name in blocked.headers["Access-Control-Expose-Headers"].split(",")}
        clock.advance(60)
        assert client.get(PATH, params=other).is_success
        daily = client.get(PATH, params={**REQUEST, "latitude": 30})
        assert daily.headers["Retry-After"] == "86340"
        assert daily.headers["X-Provider-Error"] == "application-rate-limit"
        assert client.get(PATH, params=REQUEST).is_success
    assert len(calls) == 2


def test_weather_provider_overload_blocks_new_attempts_until_retry_after(weather_client, clock):
    calls = []

    def respond(request):
        calls.append(request)
        return httpx.Response(503, headers={"Retry-After": "20"}) if len(calls) == 1 else httpx.Response(200, json=fixture_forecast(clock.now))

    with weather_client(respond) as client:
        first = client.get(PATH, params=REQUEST)
        assert_error(first, 503, "SERVICE_UNAVAILABLE")
        assert first.headers["X-Provider-Error"] == "provider-overloaded"
        blocked = client.get(ADVISORIES, params=REQUEST)
        assert blocked.headers["Retry-After"] == "20"
        assert len(calls) == 1
        clock.advance(20)
        assert client.get(PATH, params=REQUEST).is_success
    assert len(calls) == 2
