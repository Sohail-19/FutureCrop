"""Runtime market API tests using synthetic provider and SQLite fixtures only."""

import asyncio
import hashlib
import logging
import sqlite3
from dataclasses import replace
from datetime import datetime, timezone

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.factory import create_app
from app.modules.market import service as market_service
from app.modules.market.observations import RowLocation, normalize_record
from app.modules.market.provider import OGD_ENDPOINT, create_ogd_client
from app.modules.market.repository import MarketRepository
from app.modules.market.schemas import LatestQuery
from app.modules.market.sources import DAILY_SOURCE
from offline.market_data.read_model import build_snapshot

KEY = "fixture-mandi-private-credential-123"
BASE = "/api/v1/market"
STAMP = datetime(2026, 1, 12, tzinfo=timezone.utc)
LOCAL = {"base_url": "http://127.0.0.1", "client": ("127.0.0.1", 48000)}
PRODUCTION = {"environment": "production", "cors_origins": ("https://futurecrop.example.test",)}


def row(**values):
    return {
        "state": "Orissa", "district": "Fixture District", "market": "Fixture Mandi",
        "commodity": "Paddy", "variety": "Fixture Variety", "grade": "FAQ", "arrival_date": "03/01/2026",
        "min_price": "8", "modal_price": "10", "max_price": "12", **values,
    }


def reply(request, rows, *, total=None):
    return httpx.Response(200, json={
        "status": "ok", "count": len(rows), "total": len(rows) if total is None else total,
        "offset": request.url.params["offset"], "limit": request.url.params["limit"], "records": rows,
    })


def mock_provider(monkeypatch, handler, **settings):
    def client(key):
        assert key == KEY
        return create_ogd_client(key, transport=httpx.MockTransport(handler))
    monkeypatch.setattr("app.factory.create_ogd_client", client)
    return TestClient(create_app(Settings(ogd_api_key=KEY, _env_file=None, **settings)), **LOCAL)


def assert_error(response, status, code):
    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    assert response.headers["X-Request-ID"] == response.json()["error"]["request_id"]


def test_daily_page_keeps_report_date_units_source_and_provider_pagination(monkeypatch):
    calls = []

    def respond(request):
        assert str(request.url.copy_with(query=None)) == OGD_ENDPOINT
        query = request.url.params
        assert query["api-key"] == KEY and query["filters[state.keyword]"] == "Orissa"
        assert query["filters[district]"] == "Fixture District" and query["filters[commodity]"] == "Paddy"
        assert query["filters[market]"] == "Fixture Mandi" and query["filters[variety]"] == "Fixture Variety"
        assert query["filters[grade]"] == "FAQ"
        calls.append(int(query["offset"]))
        if query["offset"] == "0":
            return reply(request, [row(price_unit="kg"), row(arrival_date="2099-01-01"),
                                   row(arrival_date="2026-01-01"), row(commodity="Rice")], total=5)
        return reply(request, [row(arrival_date="2026-01-02")], total=5)

    params = {field: row()[field] for field in ("state", "district", "market", "commodity", "variety", "grade")}
    with mock_provider(monkeypatch, respond) as client:
        first = client.get(BASE + "/prices/latest", params={**params, "limit": 4, "sort": "oldest"})
        assert first.status_code == 200 and first.headers["Cache-Control"] == "no-store"
        data = first.json()
        assert data["sort_scope"] == "provider_page" and data["invalid_or_out_of_scope"] == 2
        assert data["pagination"] == {"offset": 0, "limit": 4, "returned": 2, "total": 5, "next_offset": 4,
                                      "truncated": False}
        older, recent = data["records"]
        assert older["observation_date"] == "2026-01-01" and older["days_since_observed"] > 0
        assert recent["observation_date"] == "2026-01-03"
        assert data["freshness"]["retrieved_at"][:10] != older["observation_date"]
        assert older["series"]["currency"] == "INR" and older["series"]["price_unit"] is None
        assert older["modal_price"] == "10" and not older["series"]["price_unit_verified"]
        assert recent["modal_price"] == "1000" and recent["series"]["price_unit_verified"]
        assert recent["series"]["price_unit"] == "quintal"
        assert older["series"]["series_id"] != recent["series"]["series_id"]
        assert data["source"]["public_display"] == "attributed_raw"
        assert data["source"]["source_url"].startswith("https://data.gov.in/")
        assert KEY not in first.text
        options = client.get(BASE + "/filters", params={**params, "scope": "daily_provider", "limit": 4}).json()
        assert options["freshness"]["cache"] == "hit"
        assert options["pagination"]["next_offset"] == 4
        assert len(options["options"]) == 2
        second = client.get(BASE + "/prices/latest", params={**params, "limit": 4, "offset": 4}).json()
        assert second["pagination"]["next_offset"] is None and second["records"][0]["observation_date"] == "2026-01-02"
        status = client.get(BASE + "/data/status").json()
        assert status["provider"] == "responding" and status["latest_provider_observation_date"] == "2026-01-03"
    assert calls == [0, 4]


@pytest.mark.parametrize(("endpoint", "params"), [
    ("/prices/latest", {"limit": 101}), ("/prices/latest", {"offset": 10001}),
    ("/prices/latest", {"market": "X" * 121}), ("/prices/latest", {"commodity": "*"}),
    ("/prices/latest", {"unrecognized": "private test value"}), ("/prices/latest", {"sort": "price"}),
    ("/filters", {"scope": "daily_provider", "market_id": "a" * 64}),
    ("/prices/history", {"series_id": "not-an-id", "start_date": "2026-01-01", "end_date": "2026-01-03"}),
    ("/prices/history", {"start_date": "2026-01-01", "end_date": "2026-01-03"}),
    ("/prices/history", {"series_id": "a" * 64, "start_date": "2026-01-01", "end_date": "2020-01-01"}),
    ("/prices/history", {"series_id": "a" * 64, "start_date": "2026-01-01T00:00:00Z", "end_date": "2026-01-02"}),
    ("/prices/history", {"series_id": "a" * 64, "start_date": "2000-01-01", "end_date": "2026-01-01"}),
])
def test_market_validates_bounded_query_params(client, endpoint, params):
    error = client.get(BASE + endpoint, params=params)
    assert_error(error, 422, "VALIDATION_ERROR")
    assert "private test value" not in error.text


def test_market_unconfigured_preserves_startup_and_never_fetches(client):
    status = client.get(BASE + "/data/status").json()
    assert status["provider"] == status["snapshot_state"] == "unconfigured"
    assert status["forecasting"] == status["seasonal_analysis"] == "unavailable"
    assert status["snapshot"] is None
    for endpoint in ("/prices/latest", "/series", "/filters", "/filters?scope=daily_provider"):
        assert_error(client.get(BASE + endpoint), 503, "SERVICE_UNAVAILABLE")
    assert client.get("/health/ready").status_code == 200
    assert client.get(BASE + "/status").json()["status"] == "partial"


def test_market_all_invalid_upstream_rows_and_secret_echo_never_become_cached_empty(monkeypatch, caplog):
    calls = 0

    def respond(request):
        nonlocal calls
        calls += 1
        body = row(modal_price="-1") if calls == 1 else row(market=f"Sensitive {KEY}")
        return reply(request, [body])

    caplog.set_level(logging.DEBUG)
    with mock_provider(monkeypatch, respond) as client:
        for _ in range(2):
            error = client.get(BASE + "/prices/latest")
            assert_error(error, 502, "BAD_GATEWAY")
            assert KEY not in error.text
    assert calls == 2 and KEY not in caplog.text


def test_past_final_page_and_genuine_empty_results_are_distinct_from_upstream_failure(monkeypatch):
    def respond(request):
        return reply(request, [], total=1 if request.url.params["offset"] == "8" else 0)

    with mock_provider(monkeypatch, respond) as client:
        past = client.get(BASE + "/prices/latest", params={"offset": 8}).json()
        assert past["pagination"]["total"] == 1 and past["pagination"]["next_offset"] is None
        empty = client.get(BASE + "/prices/latest", params={"commodity": "Fixture Crop"})
        assert empty.status_code == 200 and empty.json()["records"] == []
        assert client.get(BASE + "/prices/latest", params={"commodity": "Fixture Crop"}).json()["freshness"]["cache"] == "hit"


def test_rate_limited_requests_reuse_recent_prices_without_renewing_their_age(monkeypatch):
    now = [1000]
    monkeypatch.setattr(market_service, "monotonic", lambda: now[0])
    calls = []

    def respond(request):
        calls.append(request)
        if len(calls) == 1:
            return reply(request, [row()])
        return httpx.Response(429, headers={"Retry-After": "90"}, text=f"provider response {KEY}")

    with mock_provider(monkeypatch, respond, market_cache_ttl_seconds=10) as client:
        start = client.get(BASE + "/prices/latest").json()
        now[0] += 12
        stale = client.get(BASE + "/prices/latest").json()
        assert stale["freshness"]["cache"] == "stale_fallback"
        assert stale["freshness"]["age_seconds"] == 12
        assert stale["freshness"]["retrieved_at"] == start["freshness"]["retrieved_at"]
        assert stale["records"] == start["records"]
        other = client.get(BASE + "/prices/latest", params={"commodity": "Rice"})
        assert_error(other, 429, "RATE_LIMITED")
        assert other.headers["Retry-After"] == "90" and KEY not in other.text
        assert other.headers["X-Provider-Error"] == "provider-rate-limit"
        assert client.get(BASE + "/data/status").json()["provider"] == "rate_limited"
        assert len(calls) == 2
        now[0] += market_service.STALE_GRACE_SECONDS
        assert_error(client.get(BASE + "/prices/latest"), 429, "RATE_LIMITED")
        assert len(calls) == 3


def test_runtime_retries_timeout_and_only_one_transient_failure(monkeypatch):
    monkeypatch.setattr(market_service, "_TIMEOUT_SECONDS", .02)
    calls = []

    async def respond(request):
        commodity = request.url.params.get("filters[commodity]")
        calls.append(commodity)
        if commodity:
            if calls.count(commodity) == 1:
                return httpx.Response(502)
            return reply(request, [row()])
        await asyncio.sleep(1)
        return reply(request, [row()])

    with mock_provider(monkeypatch, respond) as client:
        assert_error(client.get(BASE + "/prices/latest"), 504, "GATEWAY_TIMEOUT")
        result = client.get(BASE + "/prices/latest", params={"commodity": "Paddy"})
        assert result.status_code == 200 and len(result.json()["records"]) == 1
    assert calls == [None, None, "Paddy", "Paddy"]


def test_single_flight_survives_caller_cancel_and_cache_capacity_is_bounded(monkeypatch):
    monkeypatch.setattr(market_service, "CACHE_CAPACITY", 2)
    monkeypatch.setattr(market_service, "MAX_IN_FLIGHT", 1)

    async def exercise():
        started = asyncio.Event()
        ready = asyncio.Event()
        seen = []

        async def respond(request):
            offset = int(request.url.params["offset"])
            seen.append(offset)
            started.set()
            await ready.wait()
            return reply(request, [row()], total=10)

        async with create_ogd_client(KEY, transport=httpx.MockTransport(respond)) as client:
            store = MarketRepository(Settings(_env_file=None))
            service = market_service.MarketService(client, KEY, 100, store)
            first = asyncio.create_task(service.latest(LatestQuery()))
            await started.wait()
            second = asyncio.create_task(service.latest(LatestQuery()))
            with pytest.raises(HTTPException) as busy:
                await service.latest(LatestQuery(offset=1))
            assert busy.value.status_code == 503
            first.cancel()
            with pytest.raises(asyncio.CancelledError):
                await first
            ready.set()
            assert (await second).pagination.returned == 1
            assert seen == [0]
            assert (await service.latest(LatestQuery())).freshness.cache == "hit"
            await service.latest(LatestQuery(offset=1))
            await service.latest(LatestQuery(offset=2))
            assert (await service.latest(LatestQuery())).freshness.cache == "miss"
            assert seen == [0, 1, 2, 0]
            await service.close()

    asyncio.run(exercise())


def _make_snapshot(tmp_path, *, include_legacy=False, known=True):
    daily = replace(DAILY_SOURCE, manifest={"retrieved_at": STAMP.isoformat(), "fixture": True})
    legacy = replace(daily, kind="legacy_csv", price_definition="legacy_reported_min_modal_max_definition_unverified",
                     url=None, terms=None, local_processing="owner_authorized", public_display="hold", redistribution="hold")

    def records(kind, rows):
        return [normalize_record(value, RowLocation(kind, STAMP, "fixture.csv", index), currency="INR" if kind == "ogd_daily" else None)
                for index, value in enumerate(rows, 1)]

    unit = "quintal" if known else ""
    inputs = [(daily, records("ogd_daily", [
        row(arrival_date="2026-01-01", price_unit=unit), row(arrival_date="2026-01-03", price_unit=unit),
        row(arrival_date="2026-01-07", price_unit=unit),
        row(variety="Other", price_unit=unit), row(commodity="Rice", price_unit=unit),
    ]))]
    if include_legacy:
        inputs.append((legacy, records("legacy_csv", [row(arrival_date="2023-07-29", market="Legacy Local Fixture")])))
    return build_snapshot(inputs, tmp_path, built_at=STAMP)[0]


def test_snapshot_filters_exact_series_history_gaps_and_parameterized_sql(tmp_path):
    path = _make_snapshot(tmp_path, include_legacy=True)
    original = path.read_bytes()
    app = create_app(Settings(_env_file=None, market_snapshot_path=path))
    with TestClient(app, **LOCAL) as client:
        page = client.get(BASE + "/series", params={"state": "Odisha", "market": "Fixture Mandi", "commodity": "Paddy",
                                                  "variety": "Fixture Variety", "grade": "FAQ"}).json()
        summary, = page["records"]
        series = summary["series"]
        assert series["price_unit_verified"] and summary["quality"]["observations"] == 3
        assert summary["quality"]["longest_gap_days"] == 3 and not summary["quality"]["forecast_evaluation"]
        filters = client.get(BASE + "/filters", params={"market_id": series["market_id"], "commodity": "Paddy"})
        assert filters.status_code == 200 and len(filters.json()["options"]) == 2
        injected = client.get(BASE + "/series", params={"market": "x' OR 1=1 --"})
        assert injected.status_code == 200 and injected.json()["records"] == []
        window = {"start_date": "2025-12-30", "end_date": "2026-01-09", "limit": 2}
        response = client.get(BASE + "/prices/history", params={**window, "series_id": series["series_id"]})
        assert response.status_code == 200
        data = response.json()
        assert data["window"]["missing_calendar_days"] == 8 and data["window"]["longest_gap_days"] == 3
        assert data["window"]["observed_days"] == 3
        assert [record["observation_date"] for record in data["records"]] == ["2026-01-01", "2026-01-03"]
        assert data["pagination"]["next_offset"] == 2
        source, = data["sources"]
        assert data["records"][0]["source_ids"] == [source["identifier"]]
        ahead = client.get(BASE + "/prices/history", params={**window, "series_id": series["series_id"], "offset": 2})
        assert [record["observation_date"] for record in ahead.json()["records"]] == ["2026-01-07"]
        ambiguous = {**window, "market_id": series["market_id"], "commodity_id": series["commodity_id"]}
        assert_error(client.get(BASE + "/prices/history", params=ambiguous), 409, "CONFLICT")
        assert client.get(BASE + "/prices/history", params={**ambiguous, "variety": "Other"}).status_code == 200
        assert_error(client.get(BASE + "/prices/history", params={**window, "series_id": "1" * 64}), 404, "NOT_FOUND")
        outside = client.get(BASE + "/prices/history", params={**window, "series_id": series["series_id"],
                                                               "start_date": "2026-02-01", "end_date": "2026-02-03"}).json()
        assert outside["records"] == [] and outside["window"]["longest_gap_days"] == 3
        checks = client.get(BASE + "/data/status").json()
        assert checks["snapshot_state"] == "local_only" and checks["snapshot"]["observation_count"] == 6
        assert checks["snapshot"]["verified_unit_observations"] == 5
        assert checks["snapshot"]["forecasting_candidate_count"] == checks["snapshot"]["seasonal_series_count"] == 0
        with pytest.raises(HTTPException) as readonly, app.state.market.repository._connection() as db:
            db.execute("DELETE FROM market_prices")
        assert readonly.value.status_code == 503
    assert path.read_bytes() == original


def test_restricted_snapshot_rejects_nonlocal_and_forwarded_access(tmp_path):
    path = _make_snapshot(tmp_path, include_legacy=True)
    app = create_app(Settings(_env_file=None, market_snapshot_path=path))
    with TestClient(app, base_url="http://127.0.0.1", client=("192.0.2.19", 48000)) as client:
        assert_error(client.get(BASE + "/series"), 403, "FORBIDDEN")
        assert client.get(BASE + "/data/status").json()["snapshot"] is None
    with TestClient(app, **LOCAL) as client:
        assert_error(client.get(BASE + "/series", headers={"Forwarded": "for=192.0.2.19"}), 403, "FORBIDDEN")
        assert_error(client.get(BASE + "/series", headers={"Host": "futurecrop.example.test"}), 403, "FORBIDDEN")


@pytest.mark.parametrize(("include_legacy", "verified", "pin", "expected"), [
    (True, True, "correct", "production_blocked"),
    (False, False, "correct", "production_blocked"),
    (False, True, None, "production_blocked"),
    (False, True, "wrong", "production_blocked"),
    (False, True, "correct", "public"),
])
def test_production_requires_approved_sources_verified_units_and_artifact_pin(tmp_path, include_legacy, verified, pin, expected):
    path = _make_snapshot(tmp_path, include_legacy=include_legacy, known=verified)
    digest = hashlib.sha256(path.read_bytes()).hexdigest() if pin == "correct" else "0" * 64 if pin else None
    app = create_app(Settings(_env_file=None, market_snapshot_path=path, market_snapshot_sha256=digest, **PRODUCTION))
    with TestClient(app, **LOCAL) as client:
        status = client.get(BASE + "/data/status").json()
        assert status["snapshot_state"] == expected and "Legacy Local Fixture" not in str(status)
        if expected == "public":
            assert status["snapshot"]["sources"][0]["public_display"] == "approved_snapshot"
            assert client.get(BASE + "/series").status_code == 200
        else:
            assert status["snapshot"] is None
            for endpoint in ("/series", "/filters", "/prices/history"):
                params = {"series_id": "a" * 64, "start_date": "2026-01-01", "end_date": "2026-01-02"}
                response = client.get(BASE + endpoint, params=params if endpoint == "/prices/history" else {})
                assert_error(response, 503, "SERVICE_UNAVAILABLE")
                assert str(path) not in response.text
        assert client.get("/health/ready").status_code == 200


@pytest.mark.parametrize("issue", ["missing", "incompatible", "invalid-metadata"])
def test_unusable_snapshot_fails_safely_without_disabling_health(tmp_path, issue):
    path = tmp_path / "missing-sensitive-name.sqlite3"
    if issue != "missing":
        path = _make_snapshot(tmp_path / "db")
        with sqlite3.connect(path) as db:
            if issue == "incompatible":
                db.execute("PRAGMA user_version = 77")
            else:
                db.execute("UPDATE dataset_versions SET built_at = 'invalid-date'")
    app = create_app(Settings(_env_file=None, market_snapshot_path=path))
    with TestClient(app, **LOCAL) as client:
        info = client.get(BASE + "/data/status")
        assert info.json()["snapshot_state"] == "unavailable" and str(path) not in info.text
        assert_error(client.get(BASE + "/series"), 503, "SERVICE_UNAVAILABLE")
        assert client.get("/health/ready").status_code == 200


def test_market_budget_counts_every_retry_and_preserves_cache(monkeypatch):
    now = [1000]
    monkeypatch.setattr(market_service, "monotonic", lambda: now[0])
    calls = []

    def respond(request):
        calls.append(request)
        return httpx.Response(502) if len(calls) == 2 else reply(request, [row()])

    with mock_provider(monkeypatch, respond, market_requests_per_minute=2, market_requests_per_day=3) as client:
        assert client.get(BASE + "/prices/latest").is_success
        assert client.get(BASE + "/filters", params={"scope": "daily_provider"}).is_success
        assert len(calls) == 1
        blocked = client.get(BASE + "/prices/latest", params={"commodity": "Paddy"}, headers={"Origin": "http://localhost:5173"})
        assert_error(blocked, 429, "RATE_LIMITED")
        assert blocked.headers["X-Provider-Error"] == "application-rate-limit"
        assert blocked.headers["Retry-After"] == "60"
        assert "Retry-After" in blocked.headers["Access-Control-Expose-Headers"]
        assert len(calls) == 2  # No unbudgeted transient retry.
        assert client.get(BASE + "/data/status").json()["provider"] == "responding"
        now[0] += 60
        assert client.get(BASE + "/prices/latest", params={"commodity": "Paddy"}).is_success
        daily = client.get(BASE + "/prices/latest", params={"commodity": "Rice"})
        assert daily.headers["Retry-After"] == "86340"
        assert len(calls) == 3


def test_market_provider_503_retry_after_sets_shared_cooldown(monkeypatch):
    now = [1000]
    monkeypatch.setattr(market_service, "monotonic", lambda: now[0])
    calls = []

    def respond(request):
        calls.append(request)
        return httpx.Response(503, headers={"Retry-After": "45"}) if len(calls) == 1 else reply(request, [row()])

    with mock_provider(monkeypatch, respond) as client:
        first = client.get(BASE + "/prices/latest")
        assert_error(first, 503, "SERVICE_UNAVAILABLE")
        assert first.headers["X-Provider-Error"] == "provider-overloaded"
        now[0] += 15
        blocked = client.get(BASE + "/filters", params={"scope": "daily_provider"})
        assert blocked.headers["Retry-After"] == "30"
        assert blocked.headers["X-Provider-Error"] == "provider-overloaded"
        assert len(calls) == 1
        now[0] += 30
        assert client.get(BASE + "/prices/latest").is_success
    assert len(calls) == 2
