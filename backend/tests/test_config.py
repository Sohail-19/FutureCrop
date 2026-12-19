import logging
import shutil
import subprocess
import sys
import traceback
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import ConfigurationError, load_settings
from app.factory import create_app


def test_development_defaults() -> None:
    settings = load_settings(env_file=None)

    assert settings.environment == "development"
    assert settings.debug is False
    assert settings.log_level == "INFO"
    assert settings.cors_origins == ("http://localhost:5173", "http://127.0.0.1:5173")


def test_env_overrides_apply_debug_and_logging(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FUTURECROP_ENVIRONMENT", "test")
    monkeypatch.setenv("FUTURECROP_DEBUG", "true")
    monkeypatch.setenv("FUTURECROP_LOG_LEVEL", "WARNING")
    monkeypatch.setenv("FUTURECROP_CORS_ORIGINS", '["https://frontend.example.com:443"]')
    settings = load_settings(env_file=None)
    application = create_app(settings)

    assert application.debug is True
    assert settings.environment == "test"
    assert settings.cors_origins == ("https://frontend.example.com",)
    with TestClient(application):
        assert logging.getLogger("futurecrop").level == logging.WARNING


def test_dotenv_loading_and_precedence(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text(
        "FUTURECROP_ENVIRONMENT=test\nFUTURECROP_LOG_LEVEL=WARNING\n"
        'FUTURECROP_CORS_ORIGINS=["https://frontend.example.com"]\n',
        encoding="utf-8",
    )

    settings = load_settings(env_file=env_file)
    assert settings.environment == "test"
    assert settings.log_level == "WARNING"
    assert settings.cors_origins == ("https://frontend.example.com",)

    monkeypatch.setenv("FUTURECROP_LOG_LEVEL", "ERROR")
    monkeypatch.setenv("FUTURECROP_CORS_ORIGINS", '["http://127.0.0.1:4173"]')
    settings = load_settings(env_file=env_file)
    assert settings.environment == "test"
    assert settings.log_level == "ERROR"
    assert settings.cors_origins == ("http://127.0.0.1:4173",)


def test_environment_override_wins_over_invalid_dotenv(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text("FUTURECROP_CORS_ORIGINS=invalid\n", encoding="utf-8")
    monkeypatch.setenv("FUTURECROP_CORS_ORIGINS", '["https://frontend.example.com"]')

    assert load_settings(env_file=env_file).cors_origins == ("https://frontend.example.com",)


def test_dotenv_path_does_not_depend_on_working_directory(tmp_path: Path) -> None:
    backend = tmp_path / "backend"
    source = Path(__file__).resolve().parents[1] / "app"
    shutil.copytree(source, backend / "app", ignore=shutil.ignore_patterns("__pycache__"))
    (backend / ".env").write_text("FUTURECROP_LOG_LEVEL=WARNING\n", encoding="utf-8")
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    (elsewhere / ".env").write_text("FUTURECROP_LOG_LEVEL=ERROR\n", encoding="utf-8")

    process = subprocess.run(
        [sys.executable, "-B", "-c",
         "from app.core.config import load_settings; assert load_settings().log_level == 'WARNING'"],
        cwd=elsewhere,
        env={"PYTHONPATH": str(backend)},
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )
    assert process.returncode == 0, process.stderr


@pytest.mark.parametrize("name", ["FUTURECROP_ENVIRONMENT", "FUTURECROP_LOG_LEVEL", "FUTURECROP_DEBUG"])
def test_invalid_value_is_redacted(name: str, monkeypatch: pytest.MonkeyPatch) -> None:
    invalid_value = "private-value-fixture"
    monkeypatch.setenv(name, invalid_value)

    with pytest.raises(ConfigurationError, match=name) as caught:
        load_settings(env_file=None)

    assert invalid_value not in "".join(traceback.format_exception(caught.value))


def test_invalid_origin_json_is_redacted(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FUTURECROP_CORS_ORIGINS", "private-value-fixture")

    with pytest.raises(ConfigurationError, match="JSON array") as caught:
        load_settings(env_file=None)

    assert "private-value-fixture" not in "".join(traceback.format_exception(caught.value))


@pytest.mark.parametrize(
    "origins",
    [
        '["*"]',
        '["https://*.example.com"]',
        '["example.com"]',
        '["https://example..com"]',
        '["https://example.com:65536"]',
        '["https://example.com/"]',
        '["https://example.com?"]',
        '["https://example.com#"]',
        '["https://fixture:private-value-fixture@example.com"]',
        '["https://[::1]invalid"]',
        '["https://127.1"]',
    ],
)
def test_invalid_origins_are_rejected(origins: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FUTURECROP_CORS_ORIGINS", origins)

    with pytest.raises(ConfigurationError, match="FUTURECROP_CORS_ORIGINS") as caught:
        load_settings(env_file=None)

    assert "private-value-fixture" not in "".join(traceback.format_exception(caught.value))


def test_production_rejects_debug(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FUTURECROP_ENVIRONMENT", "production")
    monkeypatch.setenv("FUTURECROP_DEBUG", "true")
    monkeypatch.setenv("FUTURECROP_CORS_ORIGINS", '["https://frontend.example.com"]')

    with pytest.raises(ConfigurationError, match="FUTURECROP_DEBUG=false"):
        load_settings(env_file=None)


@pytest.mark.parametrize(
    "origins",
    [
        None,
        "[]",
        '["http://frontend.example.com"]',
        '["https://localhost."]',
        '["https://127.0.0.2:5173"]',
        '["https://[::1]"]',
        '["https://[::ffff:127.0.0.1]"]',
    ],
)
def test_production_requires_nonlocal_https_origins(
    origins: str | None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FUTURECROP_ENVIRONMENT", "production")
    if origins is not None:
        monkeypatch.setenv("FUTURECROP_CORS_ORIGINS", origins)

    with pytest.raises(ConfigurationError, match="FUTURECROP_CORS_ORIGINS"):
        load_settings(env_file=None)


def test_production_accepts_explicit_https_origins(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FUTURECROP_ENVIRONMENT", "production")
    monkeypatch.setenv(
        "FUTURECROP_CORS_ORIGINS",
        '["https://FRONTEND.example.com:443", "https://frontend.example.com:8443"]',
    )

    settings = load_settings(env_file=None)

    assert settings.environment == "production"
    assert settings.debug is False
    assert settings.cors_origins == ("https://frontend.example.com", "https://frontend.example.com:8443")


@pytest.mark.parametrize("origin", ["http://localhost:5173", "http://127.0.0.1:5173"])
def test_allowed_origin_headers(client: TestClient, origin: str) -> None:
    response = client.get("/health/live", headers={"Origin": origin})

    assert response.json() == {"status": "alive"}
    assert response.headers["access-control-allow-origin"] == origin
    assert "Origin" in response.headers["vary"]
    assert "access-control-allow-credentials" not in response.headers
    assert response.headers["access-control-expose-headers"] == "X-Request-ID, Retry-After, X-Provider-Error"
    assert response.headers["x-request-id"]


def test_disallowed_origin_has_no_permissions(client: TestClient) -> None:
    response = client.get("/health/live", headers={"Origin": "https://other.example.com"})

    assert response.status_code == 200
    assert "access-control-allow-origin" not in response.headers
    assert "access-control-allow-credentials" not in response.headers


def test_allowed_get_preflight(client: TestClient) -> None:
    response = client.options("/api/v1/modules", headers={
        "Origin": "http://localhost:5173",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization, content-type",
    })

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert response.headers["access-control-allow-methods"] == "GET, PUT, DELETE"
    assert "access-control-allow-credentials" not in response.headers
    assert response.headers["content-type"].startswith("text/plain")
    assert response.headers["x-request-id"]


@pytest.mark.parametrize(
    ("origin", "method", "headers"),
    [
        ("https://other.example.com", "GET", "authorization"),
        ("http://localhost:5173", "POST", "content-type"),
        ("http://localhost:5173", "GET", "x-unapproved"),
    ],
)
def test_disallowed_preflight(client: TestClient, origin: str, method: str, headers: str) -> None:
    response = client.options("/api/v1/modules", headers={
        "Origin": origin,
        "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": headers,
    })

    assert response.status_code == 400
    assert response.headers["content-type"].startswith("text/plain")
    assert response.headers["x-request-id"]
    if origin != "http://localhost:5173":
        assert "access-control-allow-origin" not in response.headers
