import pytest
from fastapi.testclient import TestClient


def test_application_info(client: TestClient) -> None:
    response = client.get("/")

    assert response.status_code == 200
    assert response.json() == {"name": "FutureCrop API", "status": "running"}


def test_liveness(client: TestClient) -> None:
    response = client.get("/health/live")

    assert response.status_code == 200
    assert response.json() == {"status": "alive"}


def test_readiness(client: TestClient) -> None:
    response = client.get("/health/ready")

    assert response.status_code == 200
    assert response.json() == {"status": "ready"}
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize(
    ("path", "marker"),
    [("/docs", "Swagger UI"), ("/redoc", "<redoc")],
)
def test_api_documentation(client: TestClient, path: str, marker: str) -> None:
    response = client.get(path)

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    assert marker in response.text
    assert "/openapi.json" in response.text


def test_openapi_response_schemas(client: TestClient) -> None:
    response = client.get("/openapi.json")

    assert response.status_code == 200
    specification = response.json()
    assert specification["info"]["title"] == "FutureCrop API"

    schemas = specification["components"]["schemas"]
    assert schemas["ApplicationInfo"]["properties"]["name"]["type"] == "string"

    for path, model, status in (
        ("/", "ApplicationInfo", "running"),
        ("/health/live", "LivenessResponse", "alive"),
        ("/health/ready", "ReadinessResponse", "ready"),
    ):
        operation = specification["paths"][path]["get"]
        schema = operation["responses"]["200"]["content"]["application/json"]["schema"]
        assert schema["$ref"] == f"#/components/schemas/{model}"
        assert schemas[model]["properties"]["status"]["const"] == status
        assert "status" in schemas[model]["required"]
        assert operation["responses"]["500"]["content"]["application/json"]["schema"] == {
            "$ref": "#/components/schemas/ErrorResponse",
        }
        assert "422" not in operation["responses"]


def test_unknown_endpoint(client: TestClient) -> None:
    response = client.get("/not-a-route")

    assert response.status_code == 404
    assert response.json() == {"error": {
        "code": "NOT_FOUND",
        "message": "The requested resource was not found.",
        "request_id": response.headers["x-request-id"],
    }}


def test_production_access_logs_are_disabled_and_restored():
    import logging
    from app.core.config import Settings
    from app.factory import create_app
    logger = logging.getLogger("uvicorn.access")
    previous = logger.disabled
    config = Settings(_env_file=None, environment="production", cors_origins=("https://futurecrop.test",))
    with TestClient(create_app(config), base_url="https://futurecrop.test") as client:
        assert logger.disabled
        response = client.get("/api/v1/unknown")
        assert response.status_code == 404
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["x-content-type-options"] == "nosniff"
    assert logger.disabled == previous
