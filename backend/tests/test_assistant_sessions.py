"""Exercise the authenticated routes, real storage adapter, and scoped provider payloads."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Event
from types import SimpleNamespace
from uuid import uuid4

import pytest
from firebase_admin import auth, firestore_async

from app.modules.assistant.context import AgriculturalContext, resolve
from app.modules.assistant.history import MAX_CONVERSATIONS, MAX_TURNS, utcnow
from test_assistant_chat import CHAT, make_client, send  # noqa: F401
from test_assistant_knowledge import AUTH, fixture_identity, released_index  # noqa: F401
from test_assistant_tools import weather_provider  # noqa: F401

BASE = "/api/v1/assistant/conversations"
SECOND = {"Authorization": "Bearer second.knowledge.fixture"}


class Snapshot:
    def __init__(self, document, fields):
        self.id = document.path[-1]
        record = document.db.rows.get(document.path)
        self.exists = record is not None
        self.create_time = document.db.created.get(document.path)
        self.document = document
        self.data = dict(record or {})
        if fields:
            self.data = {field: self.data[field] for field in fields if field in self.data}

    def to_dict(self):
        return dict(self.data)

    def get(self, key):
        return self.data[key]


class Document:
    def __init__(self, db, path):
        self.db, self.path = db, path

    def collection(self, name):
        return Collection(self.db, (*self.path, name))

    async def get(self, field_paths=None, **_kwargs):
        self.db.reads.append((self.path, field_paths))
        if self.db.down:
            raise OSError("synthetic storage exception")
        return Snapshot(self, field_paths)


class Collection:
    def __init__(self, db, path):
        self.db, self.path = db, path
        self.fields, self.cursor, self.count = None, None, None

    def document(self, name):
        return Document(self.db, (*self.path, name))

    def order_by(self, field, *, direction):
        assert field == "activity_at" and direction == "DESCENDING"
        return self

    def select(self, fields):
        self.fields = fields
        return self

    def start_after(self, snapshot):
        self.cursor = snapshot.document.path
        return self

    def limit(self, count):
        self.count = count
        return self

    async def get(self, **_kwargs):
        if self.db.down:
            raise OSError("synthetic storage exception")
        records = sorted((path for path in self.db.rows if path[:-1] == self.path),
                         key=lambda path: (self.db.rows[path]["activity_at"], path[-1]), reverse=True)
        if self.cursor:
            records = records[records.index(self.cursor) + 1:]
        return [Snapshot(Document(self.db, path), self.fields) for path in records[:self.count]]


class FakeFirestore:
    def __init__(self):
        self.rows, self.created, self.reads = {}, {}, []
        self.lock = asyncio.Lock()
        self.down = self.fail_append = False

    def collection(self, name):
        return Collection(self, (name,))

    def transaction(self, *, max_attempts):
        operations = []

        def add(kind):
            return lambda doc, data=None: operations.append((kind, doc, data))

        def commit():
            if self.fail_append and any(data and "transcript" in data and data["turn_count"] > 0
                                        for _, _, data in operations):
                self.fail_append = False
                raise OSError("synthetic append failure")
            for kind, doc, data in operations:
                if kind == "delete":
                    self.rows.pop(doc.path)
                    self.created.pop(doc.path)
                    continue
                target = self.rows.setdefault(doc.path, {})
                self.created.setdefault(doc.path, utcnow())
                for field, value in data.items():
                    if value is firestore_async.DELETE_FIELD:
                        target.pop(field, None)
                    else:
                        target[field] = utcnow() if value is firestore_async.SERVER_TIMESTAMP else value

        return SimpleNamespace(create=add("create"), set=add("set"), update=add("update"),
                               delete=add("delete"), commit=commit)

    def transactional(self, function):
        async def run(tx):
            async with self.lock:
                response = await function(tx)
                tx.commit()
                return response
        return run


@pytest.fixture
def isolated(make_client, monkeypatch):
    client, provider_calls = make_client(firestore_enabled=True)
    storage = FakeFirestore()
    monkeypatch.setattr(firestore_async, "client", lambda **kwargs: storage)
    monkeypatch.setattr(firestore_async, "async_transactional", storage.transactional)
    monkeypatch.setattr(auth, "verify_id_token", lambda token, **kw:
        {"uid": "second-test-owner", "email": None} if token == "second.knowledge.fixture" else fixture_identity(token, **kw))
    with client:
        yield client, storage, provider_calls


def created(client, headers=AUTH):
    response = client.post(BASE, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()["id"]


@pytest.mark.parametrize(("seed", "follow_up", "crop", "state", "topic"), [
    ("I grow wheat in Punjab.", "What soil is suitable for it?", "wheat", "IN-PB", "soil"),
    ("धान की खेती करता हूँ।", "इसकी सिंचाई कैसे करूँ?", "rice", None, "irrigation"),
    ("Aloo mein late blight ke lakshan kya hain?", "Iska pata kaise chalega?", "potato", None, "late_blight"),
    ("मक्का की सिंचाई फूल आने पर", "इसकी सिंचाई कितनी बार?", "maize", None, "irrigation"),
])
def test_followup_context(seed, follow_up, crop, state, topic):
    first = resolve(seed, None, None, AgriculturalContext(), None)
    second = resolve(follow_up, None, None, first.remembered, None)
    assert (second.applied.crop, second.applied.state, second.applied.topic) == (crop, state, topic)
    assert second.applied.provenance["crop"] == "conversation"
    if "फूल" in seed:
        assert second.applied.stage == "flowering"
        assert second.applied.provenance["stage"] == "conversation"


def test_switches_corrections_and_ambiguity():
    context = AgriculturalContext(crop="wheat", state="IN-PB", topic="irrigation", stage="flowering", season="rabi")
    corrected = resolve("Actually I am asking about maize, not wheat.", None, None, context, None)
    assert corrected.declaration and corrected.applied.crop == "maize"
    assert not corrected.applied.stage and not corrected.applied.topic
    topic = resolve("What is today's mandi price of potato in Agra?", None, None, context, None)
    assert topic.applied.crop == "potato" and topic.applied.topic == "market"
    assert topic.applied.state is None and topic.applied.stage is None
    assert resolve("What soil is suitable for it?", None, None, AgriculturalContext(), None).ambiguous
    assert resolve("What soil is suitable for wheat or rice here? What about it?", None, None, context, None).ambiguous


def test_current_soil_and_irrigation_override_saved_values():
    farm = AgriculturalContext(crop="wheat", state="IN-PB", soil_type="loamy", irrigation_method="surface")
    request = resolve("How should I plan drip irrigation for clay soil?", None, None, AgriculturalContext(), farm)
    assert request.applied.soil_type == "clayey"
    assert request.applied.irrigation_method == "drip"
    assert request.applied.provenance["soil_type"] == request.applied.provenance["irrigation_method"] == "current"
    assert request.applied.crop == "wheat" and request.applied.provenance["crop"] == "farm"
    assert request.remembered.crop is None and request.remembered.state is None


def test_saved_conversation_lifecycle_boundaries_and_snapshots(isolated):
    client, store, provider = isolated
    assert client.get(BASE).status_code == 401
    conversation = created(client)
    different = created(client)
    page = client.get(BASE, params={"limit": 1}, headers=AUTH).json()
    assert page["items"][0]["id"] == different and page["next_after"] == different
    assert client.get(BASE, params={"limit": 1, "after": different}, headers=AUTH).json()["items"][0]["id"] == conversation
    assert client.get(BASE, headers=SECOND).json()["items"] == []
    for method, data in (("get", {}), ("patch", {"json": {"title": "Changed"}}), ("delete", {})):
        assert getattr(client, method)(f"{BASE}/{conversation}", headers=SECOND, **data).status_code == 404
    assert client.post(CHAT, headers=SECOND, json={"question": "hello", "conversation_id": conversation,
                       "client_request_id": str(uuid4()), "privacy_acknowledged": True}).status_code == 404
    intro = send(client, "I grow wheat in Punjab.", conversation_id=conversation).json()
    assert intro["status"] == "context_updated" and not provider
    request_id = str(uuid4())
    question = "What soil is suitable for it?"
    reply = send(client, question, conversation_id=conversation, client_request_id=request_id).json()
    assert reply["status"] == "answered" and reply["persistence"] == "saved"
    assert reply["context"]["crop"] == "wheat" and reply["context"]["state"] == "IN-PB"
    assert reply["citations"][0]["source_id"] == "pau-wheat-soils"
    assert provider[0]["crops"] == ["wheat"] and provider[0]["indian_states"] == ["IN-PB"]
    again = send(client, question, conversation_id=conversation, client_request_id=request_id).json()
    assert again == reply and len(provider) == 1
    assert send(client, "Changed text", conversation_id=conversation, client_request_id=request_id).status_code == 409

    current = client.get(f"{BASE}/{conversation}", params={"limit": 1}, headers=AUTH).json()
    assert current["turns"][0]["answer"]["citations"] == reply["citations"]
    assert current["turns"][0]["review_citations"] == []
    older = client.get(f"{BASE}/{conversation}", params={"before": current["next_before"]}, headers=AUTH).json()
    assert older["turns"][0]["question"] == "I grow wheat in Punjab."
    assert client.patch(f"{BASE}/{conversation}", headers=AUTH, json={"title": "Private contact me@example.test"}).status_code == 422
    assert client.patch(f"{BASE}/{conversation}", headers=AUTH, json={"title": "Punjab wheat"}).json()["title"] == "Punjab wheat"
    assert client.delete(f"{BASE}/{conversation}", headers=AUTH).json() == {"deleted": True}
    assert not any(conversation in path for path in store.rows)
    assert client.get(f"{BASE}/{conversation}", headers=AUTH).status_code == 404


def test_storage_failure_returns_answer_and_retries_save_without_provider(isolated):
    client, store, provider = isolated
    conversation = created(client)
    request_id = str(uuid4())
    store.fail_append = True
    reply = send(client, conversation_id=conversation, client_request_id=request_id).json()
    assert reply["persistence"] == "not_saved" and reply["save_retryable"] is True
    assert len(provider) == 1
    assert client.get(f"{BASE}/{conversation}", headers=AUTH).json()["turns"] == []
    saved = send(client, conversation_id=conversation, client_request_id=request_id, save_only=True).json()
    assert saved["persistence"] == "saved" and len(provider) == 1
    assert len(client.get(f"{BASE}/{conversation}", headers=AUTH).json()["turns"]) == 1
    assert send(client, conversation_id=conversation, save_only=True).status_code == 409
    assert len(provider) == 1


def test_temporary_memory_and_private_messages_never_reach_storage(isolated):
    client, store, provider = isolated
    temporary = str(uuid4())
    store.down = True
    assert send(client, "I grow wheat in Punjab.", temporary_id=temporary).json()["status"] == "context_updated"
    assert send(client, "What soil is suitable for it?", temporary_id=temporary).json()["status"] == "answered"
    assert send(client, "What soil is suitable for it?", temporary_id=str(uuid4())).json()["status"] == "clarification"
    assert not store.rows and not store.reads and len(provider) == 1
    store.down = False
    conversation = created(client)
    private = send(client, "I grow wheat and my email is private.sentinel@example.test.", conversation_id=conversation).json()
    assert private["status"] == "privacy" and private["persistence"] == "not_saved"
    assert client.get(f"{BASE}/{conversation}", headers=AUTH).json()["turns"] == []
    assert all(b"private.sentinel" not in row.get("transcript", b"") for row in store.rows.values())


def test_farm_projection_is_opt_in_and_explicit_input_wins(isolated):
    client, store, provider = isolated
    path = ("users", "test-owner-private-sentinel", "farms", "primary")
    store.rows[path] = {"state": "Punjab", "current_crops": ["Wheat"], "soil_type": "loamy", "growing_season": "rabi",
                        "irrigation_method": "surface", "coordinates": {"latitude": 12.3456, "longitude": 34.5678},
                        "farm_name": "Private fixture name", "soil_measurements": {"ph": 7.3}}
    off = send(client, "What soil is suitable?", temporary_id=str(uuid4())).json()
    assert not store.reads and not off.get("context", {}).get("crop")
    on = send(client, "What soil is suitable?", temporary_id=str(uuid4()), use_farm_context=True).json()
    assert on["status"] == "answered"
    assert on["context"]["crop"] == "wheat" and on["context"]["provenance"]["soil_type"] == "farm"
    assert on["context"]["state"] == "IN-PB" and on["citations"][0]["source_id"] == "pau-wheat-soils"
    assert store.reads == [(path, ("current_crops", "state", "growing_season", "soil_type", "irrigation_method"))]
    assert provider[-1]["season"] == "rabi" and "Private" not in str(provider[-1])
    assert not {"soil_type", "soil_measurements", "irrigation_method", "coordinates"}.intersection(provider[-1])
    conflict = send(client, "धान की सिंचाई कैसे करनी चाहिए?", temporary_id=str(uuid4()), use_farm_context=True).json()
    assert conflict["context"]["crop"] == "rice" and conflict["context"]["state"] is None
    assert conflict["context"]["soil_type"] is None
    store.rows.clear()
    empty = send(client, "What soil is suitable?", temporary_id=str(uuid4()), use_farm_context=True).json()
    assert empty["context"]["farm"] == "no_relevant_fields"


def test_citation_review_preserves_snapshot(isolated):
    client, store, _ = isolated
    conversation = created(client)
    reply = send(client, conversation_id=conversation).json()
    knowledge = client.app.state.knowledge
    knowledge._sources.clear()
    loaded = client.get(f"{BASE}/{conversation}", headers=AUTH).json()["turns"][0]
    assert loaded["answer"]["citations"] == reply["citations"]
    assert loaded["review_citations"] == [ref["citation_id"] for ref in reply["citations"]]


def test_conversation_limit_and_expired_lease(isolated):
    client, store, _ = isolated
    conversation = created(client)
    document = next(v for path, v in store.rows.items() if path[-1] == conversation)
    document["lease"] = {"id": str(uuid4()), "fingerprint": "4" * 64, "until": utcnow() + timedelta(seconds=60)}
    assert send(client, "hello", conversation_id=conversation).status_code == 409
    document["lease"]["until"] = utcnow() - timedelta(seconds=1)
    assert send(client, "hello", conversation_id=conversation).json()["persistence"] == "saved"
    count = next(v for path, v in store.rows.items() if path[-2:] == ("assistant_private", "history"))
    count["count"] = MAX_CONVERSATIONS
    assert client.post(BASE, headers=AUTH).status_code == 409
    assert client.get(f"{BASE}/{conversation}", params={"before": MAX_TURNS + 1}, headers=AUTH).status_code == 422


def test_concurrent_saved_request_is_rejected_and_deletion_during_generation_cleans_up(isolated, monkeypatch):
    client, store, calls = isolated
    conversation = created(client)
    started, resume = Event(), Event()
    provider = client.app.state.assistant._provider
    generate = provider.generate

    async def wait_then_generate(request):
        started.set()
        while not resume.is_set():
            await asyncio.sleep(0.01)
        return await generate(request)

    monkeypatch.setattr(provider, "generate", wait_then_generate)
    with ThreadPoolExecutor() as worker:
        pending = worker.submit(send, client, conversation_id=conversation)
        try:
            assert started.wait(3)
            assert send(client, conversation_id=conversation).status_code == 409
            assert client.delete(f"{BASE}/{conversation}", headers=AUTH).status_code == 200
        finally:
            resume.set()
        reply = pending.result(timeout=5).json()
    assert len(calls) == 1 and reply["persistence"] == "not_saved"
    assert not any(conversation in path for path in store.rows)


def test_saved_storage_failure_before_generation_and_provider_failure_leave_no_messages(isolated, monkeypatch):
    from app.modules.assistant.gemini import ProviderFailure

    client, store, calls = isolated
    conversation = created(client)
    store.down = True
    failed = send(client, conversation_id=conversation)
    assert failed.status_code == 503 and failed.headers["x-assistant-error"] == "history-unavailable"
    assert not calls
    store.down = False

    async def timeout(_request):
        raise ProviderFailure("timeout")

    monkeypatch.setattr(client.app.state.assistant._provider, "generate", timeout)
    assert send(client, conversation_id=conversation).status_code == 504
    assert client.get(f"{BASE}/{conversation}", headers=AUTH).json()["turns"] == []
    document = next(values for path, values in store.rows.items() if path[-1] == conversation)
    assert "lease" not in document


def test_cors_history_accepts_only_the_expected_methods(isolated):
    client, _, _ = isolated
    origin = "http://localhost:5173"
    preflight = {"Origin": origin, "Access-Control-Request-Headers": "authorization,content-type"}
    path = BASE + "/" + str(uuid4())
    assert client.options(BASE, headers={**preflight, "Access-Control-Request-Method": "POST"}).status_code == 200
    assert client.options(path, headers={**preflight, "Access-Control-Request-Method": "PATCH"}).status_code == 200
    assert client.options(path, headers={**preflight, "Access-Control-Request-Method": "PUT"}).status_code == 400
    assert client.options(path, headers={**preflight, "Origin": "https://different.example",
                                       "Access-Control-Request-Method": "DELETE"}).status_code == 400


def test_request_only_module_context_never_enters_private_history(isolated):
    client, storage, provider_calls = isolated
    conversation = created(client)
    response = send(client, "Am I eligible for PM Kisan?", conversation_id=conversation, tools={
        "scheme_id": "pm-kisan", "eligibility": {"income_taxpayer": True},
    })
    assert response.status_code == 200
    answer = response.json()
    assert answer["persistence"] == "not_saved" and not answer["save_retryable"]
    assert answer["tool_results"][0]["operation"] == "schemes.assess_eligibility"
    assert client.get(f"{BASE}/{conversation}", headers=AUTH).json()["turns"] == []
    assert client.get(f"{BASE}/{conversation}", headers=SECOND).status_code == 404
    assert not provider_calls and all("income_taxpayer" not in str(row) for row in storage.rows.values())


def test_weather_assessment_reopens_as_the_same_dated_evidence(weather_provider, isolated):
    client, _, gemini = isolated
    conversation = created(client)
    response = send(client, "Is tomorrow suitable for irrigation in Patna, Bihar?", conversation_id=conversation)
    assert response.status_code == 200
    answer = response.json()
    assert answer["status"] == "module_answer" and answer["persistence"] == "saved"
    window, forecast = answer["tool_results"]
    assert window["operation"] == "weather.field_operation" and forecast["operation"] == "weather.forecast"
    assert window["timezone"] == "Asia/Kolkata" and window["observed_at"] == forecast["observed_at"]
    facts = {entry["label"]: entry["value"] for entry in window["facts"]}
    assert facts["Suitability"] and facts["Reason"] and facts["Window starts"] and facts["Window ends"]
    restored = client.get(f"{BASE}/{conversation}", headers=AUTH).json()["turns"][0]["answer"]
    assert restored["tool_results"] == answer["tool_results"]
    assert client.get(f"{BASE}/{conversation}", headers=SECOND).status_code == 404
    assert len(weather_provider) == 2 and not gemini


def test_isolated_firestore_outage_preserves_authenticated_temporary_chat(isolated):
    client, storage, provider_calls = isolated
    storage.down = True
    history = client.get(BASE, headers=AUTH)
    assert history.status_code == 503 and history.headers["x-assistant-error"] == "history-unavailable"
    response = send(client, "What does a Soil Health Card tell me?", temporary_id=str(uuid4()), use_farm_context=True)
    assert response.status_code == 200
    assert response.json()["persistence"] == "temporary"
    assert response.json()["claims"] and response.json()["citations"]
    assert provider_calls and not storage.rows
