import asyncio
import logging
import re
from collections.abc import Iterator

import httpx
import httpx2
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from pydantic import BaseModel
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import Settings
from app.factory import create_app

FIXTURE_VALUE = "harmless-private-fixture-value"
LOCAL_ORIGIN = "http://localhost:5173"
OTHER_ORIGIN = "https://other.example.com"


def assert_request_id(response: httpx.Response | httpx2.Response) -> str:
    request_id = response.headers["x-request-id"]
    assert re.fullmatch(r"[0-9a-f]{32}", request_id)
    return request_id


def assert_error(response: httpx2.Response, status: int, code: str) -> dict:
    assert response.status_code == status
    request_id = assert_request_id(response)
    payload = response.json()
    assert payload.keys() == {"error"}
    error = payload["error"]
    assert error.keys() <= {"code", "message", "request_id", "field_errors"}
    assert error["code"] == code
    assert error["message"]
    assert error["request_id"] == request_id
    assert FIXTURE_VALUE not in response.text
    assert FIXTURE_VALUE not in str(response.headers)
    return error


@pytest.fixture
def failure_client() -> Iterator[TestClient]:
    # Exercise the error boundary with development debug enabled and without any real inputs.
    app = create_app(Settings(debug=True, _env_file=None))

    class Body(BaseModel):
        counts: dict[str, int]

    class Result(BaseModel):
        count: int

    @app.get("/fixtures/http/{status}")
    async def http_error(status: int) -> None:
        raise HTTPException(status, detail={"value": FIXTURE_VALUE})

    @app.get("/fixtures/headers/{status}")
    async def error_headers(status: int) -> None:
        raise StarletteHTTPException(status, detail=FIXTURE_VALUE, headers={
            "wWw-Authenticate": 'Bearer realm="FutureCrop"',
            "Retry-After": "15",
            "Content-Type": "text/html",
            "Set-Cookie": FIXTURE_VALUE,
            "X-Fixture": FIXTURE_VALUE,
        })

    @app.post("/fixtures/validation")
    async def validate(body: Body, count: int) -> None:
        return None

    @app.get("/fixtures/unexpected")
    async def unexpected() -> None:
        raise RuntimeError(FIXTURE_VALUE)

    @app.get("/fixtures/response", response_model=Result)
    async def invalid_response() -> dict[str, str]:
        return {"count": FIXTURE_VALUE}

    with TestClient(app, raise_server_exceptions=False) as fixture_client:
        yield fixture_client


@pytest.mark.parametrize(("status", "code"), [
    (400, "BAD_REQUEST"), (401, "UNAUTHORIZED"), (403, "FORBIDDEN"), (404, "NOT_FOUND"),
    (405, "METHOD_NOT_ALLOWED"), (409, "CONFLICT"), (422, "VALIDATION_ERROR"), (429, "RATE_LIMITED"),
    (500, "INTERNAL_ERROR"), (502, "BAD_GATEWAY"), (503, "SERVICE_UNAVAILABLE"), (504, "GATEWAY_TIMEOUT"),
    (418, "HTTP_ERROR"),
])
def test_http_status_mapping(failure_client: TestClient, status: int, code: str) -> None:
    error = assert_error(failure_client.get(f"/fixtures/http/{status}"), status, code)
    if status == 418:
        assert error["message"] == "The request could not be completed."


def test_method_not_allowed_preserves_allow(client: TestClient) -> None:
    response = client.post("/api/v1/modules")
    assert_error(response, 405, "METHOD_NOT_ALLOWED")
    assert response.headers["allow"] == "GET"


@pytest.mark.parametrize(("status", "code", "header", "value"), [
    (401, "UNAUTHORIZED", "www-authenticate", 'Bearer realm="FutureCrop"'),
    (429, "RATE_LIMITED", "retry-after", "15"),
    (503, "SERVICE_UNAVAILABLE", "retry-after", "15"),
])
def test_semantic_exception_headers(
    failure_client: TestClient, status: int, code: str, header: str, value: str,
) -> None:
    response = failure_client.get(f"/fixtures/headers/{status}")
    assert_error(response, status, code)
    assert response.headers[header] == value
    assert response.headers["content-type"] == "application/json"
    assert "set-cookie" not in response.headers
    assert "x-fixture" not in response.headers


@pytest.mark.parametrize("status", [204, 205, 304])
def test_bodyless_http_status(failure_client: TestClient, status: int) -> None:
    response = failure_client.get(f"/fixtures/http/{status}")
    assert response.status_code == status
    assert response.content == b""
    assert "content-type" not in response.headers
    assert_request_id(response)


def test_head_error_has_no_body(client: TestClient) -> None:
    response = client.head("/not-a-route")
    assert response.status_code == 404
    assert response.content == b""
    assert "content-type" not in response.headers
    assert "content-length" not in response.headers
    assert_request_id(response)


def test_validation_response_uses_only_safe_sources_and_codes(failure_client: TestClient) -> None:
    response = failure_client.post("/fixtures/validation", json={
        "counts": {FIXTURE_VALUE: FIXTURE_VALUE, "second": FIXTURE_VALUE},
    })
    error = assert_error(response, 422, "VALIDATION_ERROR")
    assert {tuple(issue.items()) for issue in error["field_errors"]} == {
        (("source", "query"), ("code", "REQUIRED")),
        (("source", "body"), ("code", "INVALID")),
    }
    assert len(error["field_errors"]) == 2


@pytest.mark.parametrize("path", ["/fixtures/unexpected", "/fixtures/response"])
def test_internal_failures_are_safe_and_logged(
    caplog: pytest.LogCaptureFixture, failure_client: TestClient, path: str,
) -> None:
    logger = logging.getLogger("futurecrop.api")
    logger.addHandler(caplog.handler)
    try:
        response = failure_client.get(path, params={"secret": FIXTURE_VALUE}, headers={
            "Origin": LOCAL_ORIGIN,
            "Authorization": f"Bearer {FIXTURE_VALUE}",
        })
    finally:
        logger.removeHandler(caplog.handler)
    error = assert_error(response, 500, "INTERNAL_ERROR")
    assert error["message"] == "An unexpected error occurred."
    assert response.headers["access-control-allow-origin"] == LOCAL_ORIGIN
    assert response.headers["access-control-expose-headers"] == "X-Request-ID, Retry-After, X-Provider-Error"
    assert "access-control-allow-credentials" not in response.headers
    records = [record for record in caplog.records if record.name == "futurecrop.api"]
    assert records
    for record in records:
        assert record.getMessage() == f"Unexpected API failure. request_id={error['request_id']} response_started=False"
        assert record.exc_info is None


@pytest.mark.parametrize("origin", [LOCAL_ORIGIN, OTHER_ORIGIN])
@pytest.mark.parametrize("path", ["/not-a-route", "/fixtures/unexpected"])
def test_allowed_and_disallowed_origin_on_errors(failure_client: TestClient, origin: str, path: str) -> None:
    response = failure_client.get(path, headers={"Origin": origin})
    if path == "/not-a-route":
        assert_error(response, 404, "NOT_FOUND")
    else:
        assert_error(response, 500, "INTERNAL_ERROR")
    assert response.headers.get("access-control-allow-origin") == (origin if origin == LOCAL_ORIGIN else None)


def test_client_supplied_id_is_ignored(client: TestClient) -> None:
    client_id = "e" * 32
    success = client.get("/health/live", headers={"X-Request-ID": client_id})
    assert success.status_code == 200
    assert assert_request_id(success) != client_id
    missing = client.get("/not-a-route", headers={"X-Request-ID": client_id})
    error = assert_error(missing, 404, "NOT_FOUND")
    assert error["request_id"] not in {client_id, success.headers["x-request-id"]}


def test_concurrent_requests_have_unique_server_ids(application: FastAPI) -> None:
    async def check() -> None:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=application), base_url="http://api.test") as client:
            responses = await asyncio.gather(*(client.get("/health/live") for _ in range(16)))
        assert all(response.status_code == 200 for response in responses)
        assert len({assert_request_id(response) for response in responses}) == len(responses)

    asyncio.run(check())
