from copy import deepcopy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient
from firebase_admin import auth, firestore_async

from app.core.config import Settings
from app.factory import create_app

PROFILE = "/api/v1/profile"
FARM = "/api/v1/farm"
OWNER = {"Authorization": "Bearer fixture.owner.token"}
OTHER = {"Authorization": "Bearer fixture.other.token"}
FARMER = {"full_name": "Fixture Farmer", "preferred_language": "hi", "years_farming": 0}
FARM_DRAFT = {
    "farm_name": "Fixture Plot", "area": 2, "area_unit": "acre", "coordinates": {"latitude": 0, "longitude": 85.1},
    "state": "Bihar", "district": "Patna", "locality": "Fixture locality", "soil_type": "alluvial",
    "soil_measurements": {"nitrogen_mg_kg": 0, "ph": 7}, "irrigation_method": "drip",
    "current_crops": ["Rice", "Pulses"], "growing_season": "kharif",
}
SENTINEL = "synthetic sensitive profile detail"


class MemoryFirestore:
    """Offline Firestore boundary with server-assigned document metadata."""

    def __init__(self):
        self.docs = {}
        self.calls = []
        self.failure = None

    def collection(self, name):
        return MemoryReference(self, name)


class MemoryReference:
    def __init__(self, database, path):
        self.database = database
        self.path = path

    def collection(self, name):
        return MemoryReference(self.database, self.path + "/" + name)

    def document(self, name):
        assert name and "/" not in name
        return MemoryReference(self.database, self.path + "/" + name)

    def _call(self, operation, retry, timeout):
        assert retry is None and timeout == 5
        self.database.calls.append((operation, self.path))
        if self.database.failure == operation:
            raise RuntimeError(SENTINEL)

    async def get(self, *, retry, timeout):
        self._call("get", retry, timeout)
        values, created, updated = self.database.docs.get(self.path, (None, None, None))
        return SimpleNamespace(exists=values is not None, to_dict=lambda: deepcopy(values),
                               create_time=created, update_time=updated)

    async def set(self, values, *, retry, timeout):
        self._call("set", retry, timeout)
        now = datetime(2026, 1, 1, tzinfo=timezone.utc) + timedelta(seconds=len(self.database.calls))
        _, created, _ = self.database.docs.get(self.path, (None, now, None))
        self.database.docs[self.path] = deepcopy(values), created, now

    async def delete(self, *, retry, timeout):
        self._call("delete", retry, timeout)
        self.database.docs.pop(self.path, None)


@pytest.fixture
def fake_firestore(monkeypatch):
    def verify(token, *, app, check_revoked):
        assert app.project_id == "fixture-profile-project"
        assert check_revoked
        uid = {"fixture.owner.token": "owner-fixture", "fixture.other.token": "other-fixture",
               "fixture.invalid.token": "owner-fixture/farms/primary"}[token]
        return {"uid": uid, "email": "identity@example.test", "email_verified": True}

    monkeypatch.delenv("FIREBASE_AUTH_EMULATOR_HOST", raising=False)
    monkeypatch.delenv("FIRESTORE_EMULATOR_HOST", raising=False)
    monkeypatch.setattr(auth, "verify_id_token", verify)
    database = MemoryFirestore()
    connect = Mock(return_value=database)
    monkeypatch.setattr(firestore_async, "client", connect)
    return database, connect


@pytest.fixture
def profiles_client(fake_firestore):
    settings = Settings(_env_file=None, firebase_project_id="fixture-profile-project", firestore_enabled=True)
    with TestClient(create_app(settings)) as client:
        yield client


@pytest.mark.parametrize(("method", "path", "body"), [
    ("GET", PROFILE, None), ("PUT", PROFILE, FARMER), ("GET", FARM, None), ("PUT", FARM, FARM_DRAFT), ("DELETE", FARM, None),
])
def test_all_profile_routes_require_verified_identity(profiles_client, fake_firestore, method, path, body):
    response = profiles_client.request(method, path, json=body)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    fake_firestore[1].assert_not_called()


def test_farmer_upsert_retains_creation_metadata_and_returns_only_profile_fields(profiles_client, fake_firestore):
    database, connect = fake_firestore
    missing = profiles_client.get(PROFILE, headers=OWNER)
    assert missing.status_code == 200 and missing.json() is None
    assert missing.headers["cache-control"] == "no-store"
    first = profiles_client.put(PROFILE, headers=OWNER, json=FARMER)
    assert first.status_code == 200 and first.headers["cache-control"] == "no-store"
    initial = first.json()
    assert initial["full_name"] == FARMER["full_name"] and initial["years_farming"] == 0
    assert initial["phone"] is None and initial["state"] is None
    assert set(initial) == {"full_name", "preferred_language", "state", "district", "phone", "years_farming", "created_at", "updated_at"}
    second = profiles_client.put(PROFILE, headers=OWNER, json={**FARMER, "full_name": "  Updated name  ", "district": "Patna"}).json()
    assert second["created_at"] == initial["created_at"] and second["updated_at"] > initial["updated_at"]
    assert second["full_name"] == "Updated name" and second["district"] == "Patna"
    assert profiles_client.get(PROFILE, headers=OWNER).json() == second
    assert database.calls == [("get", "users/owner-fixture"), *[("set", "users/owner-fixture"), ("get", "users/owner-fixture")] * 2,
                              ("get", "users/owner-fixture")]
    assert all(call.kwargs["database_id"] == "(default)" for call in connect.call_args_list)


def test_single_farm_upsert_delete_and_unit_normalization(profiles_client, fake_firestore):
    assert profiles_client.get(FARM, headers=OWNER).json() is None
    saved = profiles_client.put(FARM, headers=OWNER, json=FARM_DRAFT)
    assert saved.status_code == 200
    data = saved.json()
    assert data["area"] == 2 and data["area_unit"] == "acre" and data["area_hectares"] == pytest.approx(0.80937128448)
    assert data["soil_measurements"] == {"nitrogen_mg_kg": 0, "phosphorus_mg_kg": None, "potassium_mg_kg": None, "ph": 7}
    assert data["coordinates"] == {"latitude": 0, "longitude": 85.1}
    update = profiles_client.put(FARM, headers=OWNER, json={**FARM_DRAFT, "area": 400, "area_unit": "m2", "coordinates": None}).json()
    assert update["area_hectares"] == 0.04 and update["coordinates"] is None
    assert update["created_at"] == data["created_at"] and update["updated_at"] > data["updated_at"]
    assert list(fake_firestore[0].docs) == ["users/owner-fixture/farms/primary"]
    for _ in range(2):
        removed = profiles_client.delete(FARM, headers=OWNER)
        assert removed.status_code == 200 and removed.json() == {"deleted": True}
        assert removed.headers["cache-control"] == "no-store"
    assert profiles_client.get(FARM, headers=OWNER).json() is None


def test_queries_cannot_override_owner_for_reads_writes_or_deletes(profiles_client):
    profiles_client.put(PROFILE, headers=OWNER, json=FARMER)
    profiles_client.put(FARM, headers=OWNER, json=FARM_DRAFT)
    target = {"uid": "owner-fixture", "owner_uid": "owner-fixture", "farm_id": "primary"}
    assert profiles_client.get(PROFILE, params=target, headers=OTHER).json() is None
    assert profiles_client.get(FARM, params=target, headers=OTHER).json() is None
    profiles_client.put(PROFILE, params=target, headers=OTHER, json={**FARMER, "full_name": "Different farmer"})
    profiles_client.put(FARM, params=target, headers=OTHER, json={**FARM_DRAFT, "farm_name": "Different farm"})
    assert profiles_client.delete(FARM, params=target, headers=OTHER).status_code == 200
    assert profiles_client.get(PROFILE, headers=OWNER).json()["full_name"] == FARMER["full_name"]
    assert profiles_client.get(FARM, headers=OWNER).json()["farm_name"] == FARM_DRAFT["farm_name"]
    assert profiles_client.get(PROFILE, headers=OTHER).json()["full_name"] == "Different farmer"
    assert profiles_client.get(FARM, headers=OTHER).json() is None


@pytest.mark.parametrize(("path", "body"), [
    (PROFILE, {**FARMER, "uid": SENTINEL}),
    (PROFILE, {**FARMER, "email": SENTINEL}),
    (PROFILE, {**FARMER, "preferred_language": "unsupported"}),
    (PROFILE, {**FARMER, "full_name": " "}),
    (PROFILE, {**FARMER, "years_farming": "3"}),
    (FARM, {**FARM_DRAFT, "owner_uid": SENTINEL}),
    (FARM, {**FARM_DRAFT, "created_at": SENTINEL}),
    (FARM, {**FARM_DRAFT, "area_hectares": 900}),
    (FARM, {**FARM_DRAFT, "coordinates": {"latitude": -91, "longitude": 1}}),
    (FARM, {**FARM_DRAFT, "coordinates": {"latitude": 1, "longitude": 181}}),
    (FARM, {**FARM_DRAFT, "coordinates": {"latitude": 1, "longitude": 1, "owner": SENTINEL}}),
    (FARM, {**FARM_DRAFT, "area": 0}),
    (FARM, {**FARM_DRAFT, "area": True}),
    (FARM, {**FARM_DRAFT, "area_unit": "unsupported"}),
    (FARM, {**FARM_DRAFT, "soil_measurements": {"ph": 14.1}}),
    (FARM, {**FARM_DRAFT, "soil_measurements": {"nitrogen_mg_kg": -1}}),
    (FARM, {**FARM_DRAFT, "current_crops": ["Rice"] * 13}),
    (FARM, {**FARM_DRAFT, "growing_season": "unsupported"}),
])
def test_rejects_invalid_or_extra_profile_fields_safely(profiles_client, fake_firestore, path, body):
    response = profiles_client.put(path, json=body, headers=OWNER)
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "VALIDATION_ERROR"
    assert error["request_id"] == response.headers["x-request-id"]
    assert SENTINEL not in response.text
    assert fake_firestore[0].calls == []


def test_invalid_owner_document_id_is_denied(profiles_client, fake_firestore):
    assert profiles_client.get(FARM, headers={"Authorization": "Bearer fixture.invalid.token"}).status_code == 403
    fake_firestore[1].assert_not_called()


@pytest.mark.parametrize(("operation", "method", "path", "body"), [
    ("get", "GET", PROFILE, None), ("set", "PUT", FARM, FARM_DRAFT), ("delete", "DELETE", FARM, None),
])
def test_storage_failure_is_generic_and_leaves_public_routes_available(profiles_client, fake_firestore, caplog, operation, method, path, body):
    fake_firestore[0].failure = operation
    response = profiles_client.request(method, path, headers=OWNER, json=body)
    assert response.status_code == 503
    assert response.json()["error"]["request_id"] == response.headers["x-request-id"]
    assert SENTINEL not in response.text and SENTINEL not in caplog.text
    assert "owner-fixture" not in caplog.text and "85.1" not in caplog.text
    assert response.headers["x-request-id"] in caplog.text
    assert profiles_client.get("/api/v1/auth/me", headers=OWNER).status_code == 200
    assert profiles_client.get("/health/ready").status_code == 200
    assert profiles_client.get("/api/v1/weather/status").status_code == 200


def test_profiles_disabled_until_configured(fake_firestore):
    with TestClient(create_app(Settings(_env_file=None, firebase_project_id="fixture-profile-project"))) as client:
        assert client.get(PROFILE, headers=OWNER).status_code == 503
        assert client.get("/api/v1/auth/me", headers=OWNER).status_code == 200
        assert client.get("/api/v1/weather/status").status_code == 200
    fake_firestore[1].assert_not_called()


def test_emulator_environment_disables_firestore_only(profiles_client, fake_firestore, monkeypatch):
    monkeypatch.setenv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080")
    assert profiles_client.get(FARM, headers=OWNER).status_code == 503
    assert profiles_client.get("/api/v1/auth/me", headers=OWNER).status_code == 200
    fake_firestore[1].assert_not_called()


@pytest.mark.parametrize("method", ["PUT", "DELETE"])
def test_profile_preflight_allows_only_configured_origins(profiles_client, method):
    headers = {"Access-Control-Request-Method": method, "Access-Control-Request-Headers": "Authorization, Content-Type"}
    valid = profiles_client.options(FARM, headers={**headers, "Origin": "http://localhost:5173"})
    invalid = profiles_client.options(FARM, headers={**headers, "Origin": "https://unrelated.test"})
    assert valid.status_code == 200 and valid.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "access-control-allow-credentials" not in valid.headers
    assert invalid.status_code == 400 and "access-control-allow-origin" not in invalid.headers
