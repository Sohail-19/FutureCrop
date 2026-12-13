import shutil
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

EXPECTED_MODULES = {
    "crop": ("Crop Intelligence", 10, "partial"),
    "weather": ("AgriWeather Intelligence", 23, "available"),
    "market": ("Market Intelligence", 8, "planned"),
    "schemes": ("Government Schemes Advisor", 12, "planned"),
    "assistant": ("AI Farming Assistant", 11, "planned"),
}


def test_module_discovery(client: TestClient) -> None:
    response = client.get("/api/v1/modules")

    assert response.status_code == 200
    payload = response.json()
    modules = payload["modules"]
    assert len(modules) == len(EXPECTED_MODULES)
    assert {module["id"] for module in modules} == EXPECTED_MODULES.keys()

    for module in modules:
        name, count, status = EXPECTED_MODULES[module["id"]]
        assert module == {
            "id": module["id"],
            "name": name,
            "status": status,
            "planned_features": count,
        }

    assert payload["total_planned_features"] == 64
    assert payload["total_planned_features"] == sum(module["planned_features"] for module in modules)


@pytest.mark.parametrize("module_id", EXPECTED_MODULES)
def test_module_status_matches_discovery(client: TestClient, module_id: str) -> None:
    discovered = client.get("/api/v1/modules").json()["modules"]
    expected = next(module for module in discovered if module["id"] == module_id)

    response = client.get(f"/api/v1/{module_id}/status")

    assert response.status_code == 200
    assert response.json() == expected


def test_versioned_routes_and_models_in_openapi(client: TestClient) -> None:
    response = client.get("/openapi.json")

    assert response.status_code == 200
    specification = response.json()
    paths = specification["paths"]
    schemas = specification["components"]["schemas"]
    expected_routes = {
        "/api/v1/modules": ("Modules", "ModuleDiscoveryResponse"),
        **{
            f"/api/v1/{module_id}/status": (name, "ModuleMetadata")
            for module_id, (name, _, _) in EXPECTED_MODULES.items()
        },
    }

    for path, (tag, response_model) in expected_routes.items():
        operation = paths[path]["get"]
        schema = operation["responses"]["200"]["content"]["application/json"]["schema"]
        assert operation["tags"] == [tag]
        assert schema["$ref"] == f"#/components/schemas/{response_model}"
        assert operation["responses"]["500"]["content"]["application/json"]["schema"] == {
            "$ref": "#/components/schemas/ErrorResponse",
        }
        assert "422" not in operation["responses"]

    for path in ("/", "/health/live", "/health/ready"):
        assert paths[path]["get"]["tags"] == ["System"]

    metadata = schemas["ModuleMetadata"]["properties"]
    assert set(schemas["ModuleId"]["enum"]) == EXPECTED_MODULES.keys()
    assert set(metadata["status"]["enum"]) == {"planned", "partial", "available"}
    assert metadata["planned_features"]["exclusiveMinimum"] == 0
    item = schemas["ModuleDiscoveryResponse"]["properties"]["modules"]["items"]
    assert item["$ref"] == "#/components/schemas/ModuleMetadata"


@pytest.mark.parametrize("path", ["/api/v1/unknown/status", "/api/v1/crop/unknown"])
def test_unknown_module_route(client: TestClient, path: str) -> None:
    response = client.get(path)
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"
    assert response.json()["error"]["request_id"] == response.headers["x-request-id"]


def test_startup_from_isolated_application_source(tmp_path: Path) -> None:
    source = Path(__file__).resolve().parents[1] / "app"
    shutil.copytree(source, tmp_path / "app", ignore=shutil.ignore_patterns("__pycache__"))

    script = """
import sys

def reject_network(event, _args):
    if event in {"socket.connect", "socket.getaddrinfo", "socket.gethostbyname"}:
        raise AssertionError(f"Unexpected network operation: {event}")

sys.addaudithook(reject_network)

from fastapi.testclient import TestClient
from app.main import app

with TestClient(app) as client:
    assert client.get("/health/ready").json() == {"status": "ready"}
    assert client.get("/api/v1/modules").status_code == 200

    isolated = {"backendCrop", "backendWeather", "backendPrice", "offline", "sklearn", "joblib", "shap", "numba"}
    assert not isolated.intersection(name.split(".")[0] for name in sys.modules)
"""
    process = subprocess.run(
        [sys.executable, "-B", "-c", script],
        cwd=tmp_path,
        env={},
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    assert process.returncode == 0, process.stderr
