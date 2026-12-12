from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient
from firebase_admin import auth

from app.core.config import Settings
from app.factory import create_app

PATH = "/api/v1/auth/me"
PROJECT = "synthetic-auth-project"
TOKEN = "synthetic.jwt.signature"
HEADERS = {"Authorization": "Bearer " + TOKEN}
SENTINEL = "synthetic private details"


@pytest.fixture
def verifier(monkeypatch):
    mock = Mock(return_value={"uid": "owner-fixture", "email": "owner@example.test", "email_verified": True})
    monkeypatch.setattr(auth, "verify_id_token", mock)
    monkeypatch.delenv("FIREBASE_AUTH_EMULATOR_HOST", raising=False)
    return mock


@pytest.fixture
def auth_client(verifier):
    with TestClient(create_app(Settings(_env_file=None, firebase_project_id=PROJECT))) as client:
        yield client


def assert_error(response, status, code):
    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    assert response.json()["error"]["request_id"] == response.headers["x-request-id"]
    assert TOKEN not in response.text and SENTINEL not in response.text
    if status == 401:
        assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize("headers", [
    {},
    {"Authorization": "Basic Zml4dHVyZQ=="},
    {"Authorization": "Bearer"},
    {"Authorization": "Bearer malformed token"},
    {"Authorization": "Bearer " + "a" * 8193 + ".b.c"},
    [("Authorization", "Bearer " + TOKEN), ("Authorization", "Bearer " + TOKEN)],
])
def test_rejects_missing_and_malformed_credentials(auth_client, verifier, headers):
    assert_error(auth_client.get(PATH, headers=headers), 401, "UNAUTHORIZED")
    verifier.assert_not_called()


def test_identity_uses_verified_claims_and_project_configuration(auth_client, verifier):
    verifier.return_value.update({"admin": True, "role": "owner", "name": "Unused"})
    response = auth_client.get(PATH, params={"uid": "other-user", "role": "admin"}, headers=HEADERS)
    assert response.status_code == 200
    assert response.json() == {"uid": "owner-fixture", "email": "owner@example.test", "email_verified": True}
    assert response.headers["cache-control"] == "no-store"
    args, kwargs = verifier.call_args
    assert args == (TOKEN,)
    assert kwargs["check_revoked"] is True
    assert kwargs["app"].project_id == PROJECT
    assert kwargs["app"].options.get("httpTimeout") == 5


def test_identity_supports_absent_email_claims(auth_client, verifier):
    verifier.return_value = {"uid": "owner-fixture"}
    assert auth_client.get(PATH, headers=HEADERS).json() == {
        "uid": "owner-fixture", "email": None, "email_verified": False,
    }


@pytest.mark.parametrize("failure", [
    pytest.param(auth.InvalidIdTokenError(SENTINEL), id="invalid-signature"),
    pytest.param(auth.ExpiredIdTokenError(SENTINEL, None), id="expired"),
    pytest.param(auth.RevokedIdTokenError(SENTINEL), id="revoked"),
    pytest.param(auth.UserDisabledError(SENTINEL), id="disabled"),
    pytest.param(auth.UserNotFoundError(SENTINEL), id="deleted-user"),
    pytest.param(auth.InvalidIdTokenError("Incorrect audience: " + SENTINEL), id="wrong-project"),
])
def test_rejected_token_has_generic_error(auth_client, verifier, failure):
    verifier.side_effect = failure
    assert_error(auth_client.get(PATH, headers=HEADERS), 401, "UNAUTHORIZED")


@pytest.mark.parametrize("failure", [
    auth.CertificateFetchError(SENTINEL, None),
    RuntimeError(SENTINEL),
])
def test_provider_failure_is_sanitized(auth_client, verifier, failure, caplog):
    verifier.side_effect = failure
    response = auth_client.get(PATH, headers=HEADERS)
    assert_error(response, 503, "SERVICE_UNAVAILABLE")
    logs = caplog.text
    assert SENTINEL not in logs and TOKEN not in logs
    assert f"request_id={response.headers['x-request-id']}" in logs


@pytest.mark.parametrize("project", [None, "", "not a project"])
def test_unconfigured_auth_leaves_public_routes_available(verifier, project):
    with TestClient(create_app(Settings(_env_file=None, firebase_project_id=project))) as client:
        assert_error(client.get(PATH, headers=HEADERS), 503, "SERVICE_UNAVAILABLE")
        assert client.get("/health/ready").status_code == 200
        assert client.get("/api/v1/weather/status").status_code == 200
        # An input validation result demonstrates that weather can reach its public handler.
        assert client.get("/api/v1/weather/forecast").status_code == 422
        verifier.assert_not_called()


def test_production_requires_https_and_declines_emulator_configuration(verifier, monkeypatch):
    settings = Settings(_env_file=None, environment="production", cors_origins=("https://futurecrop.test",),
                        firebase_project_id=PROJECT)
    with TestClient(create_app(settings)) as client:
        assert_error(client.get(PATH, headers={**HEADERS, "X-Forwarded-Proto": "https"}), 403, "FORBIDDEN")
    verifier.assert_not_called()
    with TestClient(create_app(settings), base_url="https://testserver") as client:
        assert client.get(PATH, headers=HEADERS).status_code == 200
    verifier.assert_called_once()
    verifier.reset_mock()
    monkeypatch.setenv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099")
    with TestClient(create_app(settings), base_url="https://testserver") as client:
        assert_error(client.get(PATH, headers=HEADERS), 503, "SERVICE_UNAVAILABLE")
        assert client.get("/health/ready").status_code == 200
    verifier.assert_not_called()


def test_cors_and_openapi_describe_the_bearer_route(auth_client):
    origin = "http://127.0.0.1:5173"
    preflight = auth_client.options(PATH, headers={
        "Origin": origin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "Authorization",
    })
    assert preflight.status_code == 200 and preflight.headers["access-control-allow-origin"] == origin
    response = auth_client.get(PATH, headers={"Origin": origin})
    assert_error(response, 401, "UNAUTHORIZED")
    assert response.headers["access-control-allow-origin"] == origin
    schemas = auth_client.get("/openapi.json").json()
    assert schemas["paths"][PATH]["get"]["security"] == [{"FirebaseIDToken": []}]
    assert schemas["components"]["securitySchemes"]["FirebaseIDToken"]["bearerFormat"] == "JWT"
