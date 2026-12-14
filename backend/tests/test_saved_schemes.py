from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from firebase_admin import auth, firestore_async
from google.api_core.exceptions import AlreadyExists

from app.core.config import Settings
from app.factory import create_app
from app.modules.schemes.service import SchemeCatalog

BASE = "/api/v1/schemes/saved"
OWNER = {"Authorization": "Bearer fixture.owner.token"}
OTHER = {"Authorization": "Bearer fixture.other.token"}
MISSING = "unlisted-fixture-scheme"
INTERNAL_DETAIL = "fixture credential-like upstream details"
STARTED = datetime(2026, 1, 1, tzinfo=timezone.utc)


class MemoryBookmarks:
    """Offline Firestore boundary used only by tests and local controlled verification."""

    def __init__(self):
        self.documents = {}
        self.operations = []
        self.failure = None

    def collection(self, part):
        return MemoryReference(self, part)


class MemoryReference:
    def __init__(self, store, path):
        self.store = store
        self.path = path

    def collection(self, part):
        return MemoryReference(self.store, self.path + "/" + part)

    def document(self, part):
        assert part and "/" not in part
        return MemoryReference(self.store, self.path + "/" + part)

    def _call(self, name, retry, timeout):
        assert retry is None and timeout == 5
        self.store.operations.append((name, self.path))
        if self.store.failure == name:
            raise RuntimeError(INTERNAL_DETAIL)

    def _snapshot(self, path):
        data = self.store.documents.get(path)
        return SimpleNamespace(id=path.rsplit("/", 1)[1], exists=data is not None, get=lambda key: data[key])

    async def create(self, data, *, retry, timeout):
        self._call("create", retry, timeout)
        assert data == {"saved_at": firestore_async.SERVER_TIMESTAMP}
        if self.path in self.store.documents:
            raise AlreadyExists("already saved")
        timestamp = STARTED + timedelta(seconds=len(self.store.operations))
        self.store.documents[self.path] = {"saved_at": timestamp}
        return SimpleNamespace(update_time=timestamp)

    async def get(self, *, retry, timeout):
        self._call("get", retry, timeout)
        return self._snapshot(self.path)

    async def delete(self, *, retry, timeout):
        self._call("delete", retry, timeout)
        self.store.documents.pop(self.path, None)

    def order_by(self, field):
        assert field == "__name__"
        return self

    def limit(self, count):
        assert 2 <= count <= 26
        self.page_size = count
        self.cursor = ""
        return self

    def start_after(self, fields):
        self.cursor = fields["__name__"].path
        assert self.cursor.startswith(self.path + "/")
        return self

    async def stream(self, *, retry, timeout):
        self._call("stream", retry, timeout)
        paths = [path for path in sorted(self.store.documents) if path.startswith(self.path + "/") and path > self.cursor]
        for path in paths[:self.page_size]:
            yield self._snapshot(path)


@pytest.fixture
def store_client(monkeypatch):
    database = MemoryBookmarks()

    def verify(token, *, app, check_revoked):
        assert check_revoked and app.project_id == "fixture-schemes-project"
        users = {"fixture.owner.token": "owner-a", "fixture.other.token": "owner-b",
                 "fixture.slash.token": "injected/owner"}
        if token not in users:
            raise auth.InvalidIdTokenError("invalid test credential")
        return {"uid": users[token], "email_verified": True}

    def firestore(*, app, database_id):
        assert app.project_id == "fixture-schemes-project" and database_id == "(default)"
        return database

    monkeypatch.delenv("FIREBASE_AUTH_EMULATOR_HOST", raising=False)
    monkeypatch.delenv("FIRESTORE_EMULATOR_HOST", raising=False)
    monkeypatch.setattr(auth, "verify_id_token", verify)
    monkeypatch.setattr(firestore_async, "client", firestore)
    settings = Settings(_env_file=None, firebase_project_id="fixture-schemes-project", firestore_enabled=True)
    with TestClient(create_app(settings)) as client:
        yield client, database


@pytest.mark.parametrize(("method", "path"), [("GET", BASE), ("PUT", BASE + "/pm-kisan"), ("DELETE", BASE + "/pm-kisan")])
def test_bookmarks_require_authentication(store_client, method, path) -> None:
    client, database = store_client
    for headers in ({}, {"Authorization": "Bearer fixture.bad.token"}):
        denied = client.request(method, path, headers=headers)
        assert denied.status_code == 401 and denied.headers["www-authenticate"] == "Bearer"
    assert database.operations == []


@pytest.mark.parametrize(("scheme_id", "window"), [
    ("pm-kisan", "unverified"), ("bihar-mango-development", "closed"),
])
def test_bookmark_lifecycle_preserves_timestamp_and_writes_only_bookmark_fields(store_client, scheme_id, window) -> None:
    client, database = store_client
    item_path = f"{BASE}/{scheme_id}"
    document_path = f"users/owner-a/saved_schemes/{scheme_id}"
    assert client.get(BASE, headers=OWNER).json() == {"items": [], "next_after": None}
    actual = client.put(item_path, headers=OWNER, json={"uid": "owner-b", "answer": "not persisted"})
    duplicate = client.put(item_path, headers=OWNER)
    assert actual.status_code == 200 and actual.headers["cache-control"] == "no-store"
    record = actual.json()
    assert record == duplicate.json()
    assert record["catalog_state"] == "current" and record["scheme"]["freshness"]["application_status"] == window
    assert record["scheme"]["last_verified"]
    assert set(database.documents) == {document_path}
    assert set(database.documents[document_path]) == {"saved_at"}
    assert client.get(BASE, headers=OWNER).json()["items"] == [record]
    for _ in range(2):
        assert client.delete(item_path, headers=OWNER).json() == {"deleted": True}
    assert client.get(BASE, headers=OWNER).json()["items"] == []
    assert [operation for operation, _ in database.operations].count("create") == 2


def test_uid_isolation_pagination_and_malformed_ids(store_client) -> None:
    client, database = store_client
    for item in ("pm-kisan", "kisan-credit-card"):
        assert client.put(BASE + "/" + item, headers=OWNER).status_code == 200
    other = client.get(BASE, headers=OTHER, params={"uid": "owner-a"})
    assert other.json()["items"] == []
    assert client.delete(BASE + "/pm-kisan", headers=OTHER, params={"uid": "owner-a"}).status_code == 200
    owner_page = client.get(BASE, headers=OWNER, params={"limit": 1}).json()
    assert [item["scheme_id"] for item in owner_page["items"]] == ["kisan-credit-card"]
    assert owner_page["next_after"] == "kisan-credit-card"
    second_page = client.get(BASE, headers=OWNER, params={"limit": 1, "after": owner_page["next_after"]}).json()
    assert [item["scheme_id"] for item in second_page["items"]] == ["pm-kisan"]
    assert second_page["next_after"] is None
    assert client.get(BASE, headers=OWNER, params={"limit": 26}).status_code == 422
    assert client.get(BASE, headers=OWNER, params={"after": "__reserved__"}).status_code == 422
    assert client.put(BASE + "/INVALID", headers=OWNER).status_code == 422
    assert client.get(BASE, headers={"Authorization": "Bearer fixture.slash.token"}).status_code == 403
    assert len(database.documents) == 2


def test_removed_and_unavailable_catalog_entries_are_removable(store_client, tmp_path) -> None:
    client, database = store_client
    assert client.put(BASE + "/" + MISSING, headers=OWNER).status_code == 404
    assert database.operations == []
    database.documents["users/owner-a/saved_schemes/" + MISSING] = {"saved_at": STARTED}
    removed = client.get(BASE, headers=OWNER).json()["items"][0]
    assert removed["catalog_state"] == "removed" and removed["scheme"] is None
    client.app.state.scheme_catalog = SchemeCatalog.load(tmp_path / "missing.json")
    unavailable = client.get(BASE, headers=OWNER).json()["items"][0]
    assert unavailable["catalog_state"] == "catalog_unavailable" and unavailable["scheme"] is None
    assert client.put(BASE + "/pm-kisan", headers=OWNER).status_code == 503
    assert client.delete(BASE + "/" + MISSING, headers=OWNER).status_code == 200
    assert database.documents == {}


@pytest.mark.parametrize(("failure", "method", "path"), [
    ("stream", "GET", BASE), ("create", "PUT", BASE + "/pm-kisan"), ("delete", "DELETE", BASE + "/pm-kisan"),
])
def test_storage_errors_are_sanitized_and_public_routes_still_work(store_client, caplog, failure, method, path) -> None:
    client, database = store_client
    database.failure = failure
    response = client.request(method, path, headers=OWNER)
    assert response.status_code == 503
    assert response.json()["error"]["request_id"] == response.headers["x-request-id"]
    assert INTERNAL_DETAIL not in response.text and INTERNAL_DETAIL not in caplog.text and "owner-a" not in caplog.text
    assert client.get("/api/v1/schemes/catalog").status_code == 200
    assert client.post("/api/v1/schemes/eligibility", json={"scheme_id": "pm-kisan", "facts": {}}).status_code == 200


def test_firebase_unavailable_does_not_guard_public_catalog(client) -> None:
    assert client.get(BASE, headers=OWNER).status_code == 503
    assert client.get("/api/v1/schemes/catalog").status_code == 200


@pytest.mark.parametrize(("path", "method"), [(BASE, "GET"), (BASE + "/pm-kisan", "PUT"), (BASE + "/pm-kisan", "DELETE")])
def test_saved_cors_permits_only_matching_configured_methods(store_client, path, method) -> None:
    client, _ = store_client
    preflight = {"Origin": "http://localhost:5173", "Access-Control-Request-Method": method,
                 "Access-Control-Request-Headers": "Authorization"}
    allowed = client.options(path, headers=preflight)
    assert allowed.status_code == 200 and allowed.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "access-control-allow-credentials" not in allowed.headers
    assert client.options(path, headers={**preflight, "Origin": "https://unrelated.test"}).status_code == 400
    assert client.options(path, headers={**preflight, "Access-Control-Request-Method": "POST"}).status_code == 400
    if path == BASE:
        assert client.options(path, headers={**preflight, "Access-Control-Request-Method": "PUT"}).status_code == 400
