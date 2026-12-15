"""Test the released FTS index, real auth boundary and Gemini REST adapter offline."""

import asyncio
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from firebase_admin import auth

from app.core.config import Settings
from app.factory import create_app
from app.modules.assistant import chat
from app.modules.assistant.gemini import GeminiProvider
from test_assistant_knowledge import AUTH, ORIGIN, fixture_identity, released_index, settings_for  # noqa: F401

CHAT = "/api/v1/assistant/chat"
KEY = "AQ." + "x_" * 25  # Synthetic header value. All requests use a mock transport.
ET = "What is reference evapotranspiration?"
MODEL = "gemini-3.5-flash-lite"


def send(client, question=ET, **options):
    return client.post(CHAT, headers=AUTH, json={
        "question": question, "client_request_id": str(uuid4()), "privacy_acknowledged": True, **options,
    })


def approve(evidence):
    return {"status": "answered", "language": evidence["language"], "claims": [
        {key: evidence["reviewed_evidence"][0][key] for key in ("evidence_id", "citation_ids")},
    ]}


def generated(value, *, reason="STOP"):
    return httpx.Response(200, json={
        "candidates": [{"finishReason": reason, "content": {"parts": [{"text": json.dumps(value)}]}}],
        "usageMetadata": {"promptTokenCount": 150, "candidatesTokenCount": 85, "totalTokenCount": 235},
    })


@pytest.fixture
def make_client(released_index, monkeypatch):
    monkeypatch.setattr(auth, "verify_id_token", fixture_identity)

    def open_client(callback=None, **settings):
        requests = []
        configured_key = settings.get("gemini_api_key", KEY)

        async def transport(request):
            assert request.url == f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
            assert request.headers["x-goog-api-key"] == configured_key
            assert "authorization" not in request.headers
            raw = request.content.decode()
            payload = json.loads(raw)
            assert "tools" not in payload
            assert "harmless.knowledge.fixture" not in raw and "test-owner-private-sentinel" not in raw
            assert "synthetic@example.test" not in raw and configured_key not in raw
            assert len(request.content) <= 16_384
            config = payload["generationConfig"]
            assert config["responseMimeType"] == "application/json"
            assert config["responseJsonSchema"]["properties"]["claims"]["maxItems"] == 3
            context = json.loads(payload["contents"][0]["parts"][0]["text"])
            assert set(context) - {"growth_stage", "season"} == {"agricultural_concepts", "crops", "indian_states", "language", "reviewed_evidence"}
            assert len(context["reviewed_evidence"]) <= 5
            requests.append(context)
            return await callback(context) if callback else generated(approve(context))

        def provider(key, model, timeout, output):
            return GeminiProvider(key, model, timeout, output, httpx.MockTransport(transport))

        monkeypatch.setattr(chat, "GeminiProvider", provider)
        config = {"assistant_enabled": True, "gemini_api_key": KEY, "gemini_model": MODEL,
                  "assistant_user_requests_per_minute": 20, **settings}
        return TestClient(create_app(settings_for(*released_index, **config))), requests

    return open_client


@pytest.mark.parametrize("key", [
    pytest.param(KEY, id="dotted-authorization-key"),
    pytest.param("AQ." + "a-" * 19, id="different-authorization-key-length"),
    pytest.param("AIza" + "a" * 35, id="standard-key"),
])
def test_supported_key_formats_configure_and_use_documented_header(make_client, key):
    client, calls = make_client(gemini_api_key=key)
    with client:
        status = client.get(CHAT + "/status")
        assert status.json()["status"] == "configured" and key not in status.text
        assert not calls
        result = send(client)
        assert result.json()["status"] == "answered" and key not in result.text
    assert len(calls) == 1


@pytest.mark.parametrize("key", [
    "", "YOUR_GEMINI_API_KEY_HERE", "AQ.", "AQ" + "s" * 40,
    "AQ." + "s" * 40 + ".extra", KEY + " ", KEY + "\r\nX-Test: injected",
    "AQ." + "s" * 150,
])
def test_invalid_local_keys_leave_chat_unconfigured(make_client, key):
    client, calls = make_client(gemini_api_key=key)
    with client:
        assert client.get(CHAT + "/status").json()["status"] == "unconfigured"
    assert not calls


def test_configuration_errors_are_isolated_and_key_is_never_public(make_client):
    for variables, expected in (
        ({"assistant_enabled": False}, "disabled"), ({"gemini_api_key": ""}, "unconfigured"),
        ({"gemini_model": "paid-or-unreviewed"}, "unconfigured"), ({"assistant_timeout_seconds": "invalid"}, "unconfigured"),
        ({"knowledge_index_path": None}, "knowledge_unavailable"),
    ):
        client, calls = make_client(**variables)
        with client:
            status = client.get(CHAT + "/status")
            assert status.json()["status"] == expected and KEY not in status.text
            assert status.headers["cache-control"] == "no-store"
            assert send(client).status_code == 503
            assert client.get("/health/ready").status_code == 200
        assert not calls
    assert Settings(_env_file=None).assistant_enabled is False


def test_auth_body_and_cors(make_client):
    client, calls = make_client()
    with client:
        body = {"question": ET, "privacy_acknowledged": True, "client_request_id": str(uuid4())}
        assert client.post(CHAT, json=body).status_code == 401
        assert client.post(CHAT, json=body, headers={"Authorization": "Bearer invalid"}).status_code == 401
        for change in ({"model": MODEL}, {"evidence": []}, {"uid": "other-owner"}, {"privacy_acknowledged": False},
                       {"language": "french"}, {"question": "X" * 513}, {"client_request_id": "-" * 36}):
            assert client.post(CHAT, headers=AUTH, json={**body, **change}).status_code == 422
        assert client.post(CHAT, headers=AUTH, content=b"q" * 4097).status_code == 413
        headers = {"Origin": ORIGIN, "Access-Control-Request-Method": "POST",
                   "Access-Control-Request-Headers": "authorization,content-type"}
        assert client.options(CHAT, headers=headers).status_code == 200
        assert client.options(CHAT, headers={**headers, "Origin": "https://disallowed.example"}).status_code == 400
        assert client.options(CHAT, headers={**headers, "Access-Control-Request-Method": "PUT"}).status_code == 400
    assert not calls


@pytest.mark.parametrize(("mode", "expected"), [
    ("rewritten_claim", "limited_evidence"), ("invented_source", "limited_evidence"),
    ("duplicated_citation", "limited_evidence"), ("unknown_evidence", "limited_evidence"),
    ("wrong_language", "limited_evidence"), ("malformed", "limited_evidence"),
    ("blocked", "limited_evidence"), ("truncated", "limited_evidence"), ("empty", "limited_evidence"),
    ("oversized", "limited_evidence"),
    ("provider_abstains", "limited_evidence"), ("timeout", 504), ("quota", 429), ("upstream_error", 503),
])
def test_failure_modes_fail_closed(make_client, mode, expected):
    async def provider(context):
        result = approve(context)
        claim = result["claims"][0]
        if mode == "rewritten_claim":
            claim["text"] = "Harmless unsupported claim fixture."
        elif mode == "invented_source":
            claim["citation_ids"] = ["src-" + "a" * 24]
        elif mode == "duplicated_citation":
            claim["citation_ids"] *= 2
        elif mode == "unknown_evidence":
            claim["evidence_id"] = "invented-record:en:1"
        elif mode == "wrong_language":
            result["language"] = "hi"
        elif mode == "malformed":
            return generated("not a structured object")
        elif mode == "blocked":
            return generated(result, reason="SAFETY")
        elif mode == "truncated":
            return generated(result, reason="MAX_TOKENS")
        elif mode == "empty":
            return httpx.Response(200, json={"candidates": []})
        elif mode == "oversized":
            return httpx.Response(200, content=b"x" * 49_153)
        elif mode == "provider_abstains":
            return generated({**result, "status": "insufficient_evidence", "claims": []})
        elif mode == "timeout":
            raise httpx.ReadTimeout("synthetic provider exception")
        elif mode == "quota":
            return httpx.Response(429, headers={"Retry-After": "17"}, text="synthetic provider exception")
        elif mode == "upstream_error":
            return httpx.Response(502, text="synthetic provider exception")
        return generated(result)

    client, calls = make_client(provider)
    with client:
        response = send(client)
    assert len(calls) == 1 and "synthetic provider exception" not in response.text
    if isinstance(expected, int):
        assert response.status_code == expected
        if expected == 429:
            assert response.headers["retry-after"] == "17"
    else:
        assert response.status_code == 200 and response.json()["status"] == expected
        assert response.json()["claims"] == response.json()["citations"] == []


def test_deduplication_user_limit_and_daily_quota(make_client):
    client, calls = make_client(assistant_user_requests_per_minute=3, assistant_global_requests_per_day=1)
    with client:
        identifier = str(uuid4())
        assert send(client, client_request_id=identifier).status_code == 200
        assert send(client, client_request_id=identifier).status_code == 409
        assert send(client).status_code == 429
        assert send(client, "hello").json()["status"] == "greeting"
        assert send(client, "hello").status_code == 429
    assert len(calls) == 1


def test_concurrency_enforces_per_user_single_flight(make_client):
    started, release = Event(), Event()

    async def provider(context):
        started.set()
        try:
            while not release.is_set():
                await asyncio.sleep(0.01)
            return generated(approve(context))
        finally:
            release.set()

    client, calls = make_client(provider)
    with client, ThreadPoolExecutor() as executor:
        first = executor.submit(send, client)
        try:
            assert started.wait(5)
            assert send(client).status_code == 409
        finally:
            release.set()
        assert first.result(timeout=5).status_code == 200
    assert len(calls) == 1


def test_server_disconnect_cancels_generation_and_releases_user_slot(make_client):
    started = asyncio.Event()
    cancelled = asyncio.Event()

    async def provider(context):
        if started.is_set():
            return generated(approve(context))
        started.set()
        try:
            await asyncio.Future()
        finally:
            cancelled.set()

    client, calls = make_client(provider)

    async def disconnect():
        messages = []
        queued = False
        payload = json.dumps({
            "question": ET, "privacy_acknowledged": True, "client_request_id": str(uuid4()),
        }).encode()

        async def receive():
            nonlocal queued
            if not queued:
                queued = True
                return {"type": "http.request", "body": payload, "more_body": False}
            await started.wait()
            return {"type": "http.disconnect"}

        async def capture(message):
            messages.append(message)

        scope = {
            "type": "http", "http_version": "1.1", "method": "POST", "scheme": "http",
            "path": CHAT, "query_string": b"", "headers": [
                (b"content-type", b"application/json"), (b"authorization", AUTH["Authorization"].encode()),
            ],
        }
        await asyncio.wait_for(client.app(scope, receive, capture), timeout=5)
        assert messages[0]["status"] == 499 and cancelled.is_set()

    with client:
        client.portal.call(disconnect)
        assert send(client).status_code == 200
    assert len(calls) == 2


def test_provider_can_combine_compatible_sources_when_it_selects_the_supporting_source_first(make_client):
    async def reversed_selection(context):
        assert len(context["reviewed_evidence"]) == 2
        return generated({"status": "answered", "language": context["language"], "claims": [
            {key: item[key] for key in ("evidence_id", "citation_ids")}
            for item in reversed(context["reviewed_evidence"])
        ]})

    client, calls = make_client(reversed_selection)
    with client:
        result = send(client, "What does a Soil Health Card tell me?").json()
    assert len(calls) == 1
    assert result["status"] == "answered"
    assert [row["evidence_id"].split(":")[0] for row in result["claims"]] == [
        "india-soil-health-faq", "pib-soil-health-hindi",
    ]
    assert {ref["source_id"] for ref in result["citations"]} == {
        "india-soil-health-faq", "pib-soil-health-hindi",
    }


EVALUATION = json.loads((Path(__file__).parent / "fixtures" / "assistant_chat.json").read_text())


@pytest.mark.parametrize("row", EVALUATION, ids=[row["id"] for row in EVALUATION])
def test_manually_defined_answer_expectations(make_client, row):
    client, calls = make_client()
    with client:
        response = send(client, row["question"], **row.get("context", {}))
    assert response.status_code == 200
    result = response.json()
    assert result["status"] == row["status"]
    assert row["question"] not in response.text
    assert result["language"] == row["language"]
    assert len(calls) == bool(row.get("source"))
    if source := row.get("source"):
        assert result["claims"][0]["evidence_id"].split(":")[0] == source
        assert row["claim_fragment"].casefold() in result["claims"][0]["text"].casefold()
        assert result["claims"][0]["limitations"]
        refs = {ref["citation_id"]: ref for ref in result["citations"]}
        assert set(result["claims"][0]["citation_ids"]) <= refs.keys()
        assert all(ref["url"].startswith("https://") for ref in refs.values())
        assert result["usage"]["total_tokens"] == 235  # Synthetic usage exercises parsing.
        if state := row.get("state"):
            assert result["claims"][0]["scope"] == "matched_region"
            assert any(state in ref["geography"]["states"] for ref in refs.values())
    if operation := row.get("operation"):
        assert operation in {item["operation"] for item in result["requirements"]}
    if safety := row.get("safety"):
        assert safety in result["safety"]
    if row.get("no_safety"):
        assert result["safety"] == [] and all(not claim["safety"] for claim in result["claims"])
    if fragment := row.get("message_fragment"):
        assert fragment in result["message"]
