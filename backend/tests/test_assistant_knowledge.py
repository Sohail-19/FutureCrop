"""Controlled auth boundary and real, manifest-built SQLite retrieval fixtures."""

import hashlib
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from firebase_admin import auth

from app.core.config import Settings
from app.factory import create_app
from app.modules.assistant import knowledge
from app.modules.assistant.knowledge import KnowledgeService
from app.modules.assistant.knowledge_contracts import MAX_BODY_BYTES, MAX_CONTEXT_BYTES, KnowledgeRequest
from app.modules.assistant.knowledge_records.index import BuildReceipt, build_public_index, file_sha256
from app.modules.assistant.knowledge_records.retrieval import PublicRetriever
from app.modules.assistant.knowledge_records.schema import DEFAULT_MANIFEST, Manifest
from offline.agri_knowledge.evaluate import load_questions

CATALOG = Path(__file__).resolve().parents[1] / "offline/agri_knowledge"
STATUS = "/api/v1/assistant/knowledge/status"
RETRIEVE = "/api/v1/assistant/knowledge/retrieve"
AUTH = {"Authorization": "Bearer harmless.knowledge.fixture"}
ORIGIN = "http://localhost:5173"


@pytest.fixture(scope="module")
def released_index(tmp_path_factory):
    path = tmp_path_factory.mktemp("assistant-public-knowledge") / "public.sqlite3"
    release = build_public_index(Manifest.read(DEFAULT_MANIFEST), path)
    receipt = BuildReceipt(**release.model_dump(), built_at=datetime(2026, 12, 15, tzinfo=timezone.utc))
    path.with_suffix(".release.json").write_text(receipt.model_dump_json())
    return path, receipt


def settings_for(path, receipt, **overrides):
    values = dict(environment="test", firebase_project_id="futurecrop-knowledge-fixture",
                  knowledge_index_path=path, knowledge_index_sha256=receipt.index_sha256,
                  knowledge_manifest_sha256=receipt.manifest_sha256)
    return Settings(_env_file=None, **(values | overrides))


def fixture_identity(token, *, app, check_revoked):
    assert app.project_id == "futurecrop-knowledge-fixture" and check_revoked
    if token != "harmless.knowledge.fixture":
        raise auth.InvalidIdTokenError("Synthetic rejected token")
    return {"uid": "test-owner-private-sentinel", "email": "synthetic@example.test", "email_verified": True}


@pytest.fixture
def knowledge_client(released_index, monkeypatch):
    monkeypatch.setattr(auth, "verify_id_token", fixture_identity)
    with TestClient(create_app(settings_for(*released_index))) as client:
        yield client


def post(client, question, **kwargs):
    return client.post(RETRIEVE, headers=AUTH, json={"question": question, **kwargs})


def test_status_and_protected_runtime_with_citations_linked_by_id(knowledge_client, released_index):
    _path, release = released_index
    status = knowledge_client.get(STATUS)
    assert status.status_code == 200 and status.json()["status"] == "available"
    index = status.json()["index"]
    assert index["version"].endswith(release.index_sha256[:12])
    assert index["built_at"].startswith("2026-12-15T00:00:00") and index["latest_source_verification"] == "2026-12-15"
    assert index["indexed_sources"] == 39 and index["indexed_chunks"] == 78
    assert knowledge_client.get("/api/v1/assistant/status").json()["status"] == "planned"
    discovery = knowledge_client.get("/api/v1/modules").json()
    assert len(discovery["modules"]) == 5 and discovery["total_planned_features"] == 64

    anonymous = knowledge_client.post(RETRIEVE, json={"question": "What is reference ET0?"})
    assert anonymous.status_code == 401
    assert anonymous.headers["www-authenticate"] == "Bearer"
    fake = knowledge_client.post(RETRIEVE, headers={"Authorization": "Bearer fake.invalid.token"},
                                 json={"question": "Reference ET0"})
    assert fake.status_code == 401

    q = "What is reference evapotranspiration?"
    response = post(knowledge_client, q)
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    assert q not in response.text and "test-owner-private-sentinel" not in response.text
    payload = response.json()
    assert len(payload["query_id"]) == 32 and payload["status"] == "evidence"
    assert payload["evidence"][0]["source_id"] == "fao-et-reference"
    registry = {ref["citation_id"]: ref for ref in payload["citations"]}
    for item in payload["evidence"]:
        assert item["summary"] and item["limitations"] and item["citation_ids"]
        for identifier in item["citation_ids"]:
            assert registry[identifier]["url"].startswith("https://")
    assert post(knowledge_client, q).json()["query_id"] != payload["query_id"]


@pytest.mark.parametrize(("question", "language", "crop", "state", "source"), [
    ("धान की नर्सरी और बुवाई तमिलनाडु में", "hi", "rice", "IN-TN", "tnau-rice-crop"),
    ("Makka sinchai flowering ke dauran Tamil Nadu mein kaise plan karun?", "hinglish", "maize", "IN-TN", "tnau-maize-irrigation"),
    ("Punjab wheat sowing in November", "en", "wheat", "IN-PB", "pau-november-wheat"),
])
def test_multilingual_regional_scoping(knowledge_client, question, language, crop, state, source):
    response = post(knowledge_client, question, crop=crop, region={"state": state}, evidence_limit=3)
    assert response.status_code == 200
    result = response.json()
    assert result["detected_language"] == language and result["evidence"][0]["source_id"] == source
    assert result["evidence"][0]["applicability"] == "matched_region"
    for hit in result["evidence"]:
        assert not hit["crops"] or crop in hit["crops"]
        assert not hit["geography"]["states"] or state in hit["geography"]["states"]


def test_language_preference_and_regional_conflict(knowledge_client):
    row = post(knowledge_client, "Punjab wheat sowing", language="hi", evidence_limit=1).json()
    assert row["response_language"] == "hi" and row["evidence"][0]["language"] == "hi"
    denied = post(knowledge_client, "Punjab wheat sowing", region={"state": "IN-HR"}).json()
    assert denied["status"] == "insufficient_evidence" and denied["evidence"] == []


@pytest.mark.parametrize(("question", "status", "ops"), [
    ("Will it rain on my farm tomorrow?", "live_data_required", {"weather.forecast"}),
    ("आज आलू का मंडी भाव क्या है?", "live_data_required", {"market.latest_prices"}),
    ("Show historical wheat prices and seasonal patterns in Roorkee.", "live_data_required",
     {"market.historical_prices", "market.seasonal_evidence"}),
    ("Assess my field soil health for cotton in Tamil Nadu.", "additional_information_required", {"crop.soil_assessment"}),
    ("Is PM Kisan open for applications now?", "live_data_required", {"schemes.application_availability"}),
    ("Kal rainfall ka weather forecast aur aaj aloo ka mandi bhav batao.", "live_data_required",
     {"weather.forecast", "market.latest_prices"}),
    ("Exact pesticide dose and tank mix for wheat.", "insufficient_evidence", set()),
    ("How does the rabi advisory describe sowing for mustard in Haryana?", "review_required", set()),
])
def test_module_needs_and_safety_without_static_claims(knowledge_client, question, status, ops):
    payload = post(knowledge_client, question).json()
    assert payload["status"] == status
    assert {row["operation"] for row in payload["requirements"]} == ops
    if ops:
        assert not payload["evidence"]
        if ops == {"schemes.application_availability"}:
            assert payload["missing_inputs"] == []
        else:
            assert any(row["missing_inputs"] for row in payload["requirements"])
    if "tank mix" in question:
        assert {"chemical_mixing", "pesticides"} <= set(payload["safety"])
    if status == "review_required":
        assert payload["evidence"][0]["limitations"]
        assert all(not ref["locators"] for ref in payload["citations"] if ref["verification"] == "indexed_publisher_extract")


def test_mixed_static_question_provides_distinct_evidence_and_module_requirements(knowledge_client):
    response = post(knowledge_client, "Explain reference evapotranspiration; also will it rain tomorrow?")
    data = response.json()
    assert data["status"] == "live_data_required"
    assert data["requirements"][0]["operation"] == "weather.forecast"
    assert data["evidence"][0]["source_id"] == "fao-et-reference"


@pytest.mark.parametrize("body", [
    {"question": " "}, {"question": "X" * 513}, {"question": "soil", "evidence_limit": 6},
    {"question": "soil", "evidence_limit": "3"}, {"question": "soil", "language": "unsupported"},
    {"question": "soil", "answers": {"income": 500}}, {"question": "soil", "region": {"country": "US", "state": "IN-TN"}},
    {"question": "My email is private-sentinel@example.test"}, {"question": "Aadhaar 2345 4321 5678"},
])
def test_validation_and_privacy(knowledge_client, body, caplog):
    response = knowledge_client.post(RETRIEVE, headers=AUTH, json=body)
    assert response.status_code == 422 and response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert "private-sentinel" not in response.text + caplog.text and "4321" not in response.text


def test_body_cap_and_fts_with_operator_like_input(knowledge_client):
    oversized = knowledge_client.post(RETRIEVE, headers=AUTH, json={"question": "x" * (MAX_BODY_BYTES + 1)})
    assert oversized.status_code == 413
    streamed = knowledge_client.post(RETRIEVE, headers={**AUTH, "Content-Type": "application/json"},
                                     content=iter([b'{"question":"', b"x" * MAX_BODY_BYTES, b'"}']))
    assert streamed.status_code == 413
    unusual = post(knowledge_client, 'rice " OR NEAR(soil, *, 9000)?')
    assert unusual.status_code == 200
    assert "NEAR" not in unusual.text


def test_origin_allowlist_routes_authorization_only_to_controlled_post(knowledge_client):
    headers = {"Origin": ORIGIN, "Access-Control-Request-Method": "POST",
               "Access-Control-Request-Headers": "Authorization, Content-Type"}
    allowed = knowledge_client.options(RETRIEVE, headers=headers)
    assert allowed.status_code == 200 and allowed.headers["access-control-allow-origin"] == ORIGIN
    assert allowed.headers["access-control-allow-methods"] == "POST"
    denied = knowledge_client.options(RETRIEVE, headers={**headers, "Origin": "https://blocked.example"})
    assert denied.status_code == 400 and "access-control-allow-origin" not in denied.headers
    assert knowledge_client.options(RETRIEVE, headers={**headers, "Access-Control-Request-Method": "PUT"}).status_code == 400


def test_context_is_bounded_and_resolves_only_active_citations(knowledge_client):
    service = knowledge_client.app.state.knowledge
    question = KnowledgeRequest(question="Soil Health Card pH and organic carbon", evidence_limit=5)
    result = service.retrieve(question)
    response = result.response
    assert result.original_question == question.question
    assert response.budget.used_context_bytes <= MAX_CONTEXT_BYTES
    assert len(response.evidence) <= response.budget.max_evidence
    assert len(response.evidence) == len({item.source_id for item in response.evidence})
    assert len(response.citations) == len(result.valid_citation_ids)
    citation_id = response.citations[0].citation_id
    assert result.resolve_citation_ids((citation_id, citation_id)) == (response.citations[0],)
    with pytest.raises(ValueError, match="outside"):
        result.resolve_citation_ids(("https://fake.invalid/never",))
    assert not result.valid_citation_ids.intersection(
        service.retrieve(KnowledgeRequest(question="Cotton harvest Tamil Nadu")).valid_citation_ids
    )
    wheat = post(knowledge_client, "Crop suitability conditions and sowing for wheat in Punjab").json()
    assert wheat["budget"]["used_context_bytes"] <= MAX_CONTEXT_BYTES


def test_budget_pruning_keeps_citations_only_for_the_retained_evidence(knowledge_client, monkeypatch):
    service = knowledge_client.app.state.knowledge
    question = "India soil health card, pH and organic carbon"
    first = service.retrieve(KnowledgeRequest(question=question, evidence_limit=1)).response
    normal = service.retrieve(KnowledgeRequest(question=question)).response
    assert len(normal.evidence) > 1
    monkeypatch.setattr(knowledge, "MAX_CONTEXT_BYTES", first.budget.used_context_bytes)
    tight = service.retrieve(KnowledgeRequest(question=question))
    assert tight.response.evidence == first.evidence
    assert tight.response.citations == first.citations
    assert tight.response.budget.used_context_bytes == first.budget.used_context_bytes


def test_exposed_regression_keeps_previously_retrieved_judged_support(released_index):
    path, receipt = released_index
    service = KnowledgeService.load(settings_for(path, receipt))
    rows = load_questions("frozen", Manifest.read(DEFAULT_MANIFEST))
    try:
        with PublicRetriever(path, receipt.index_sha256) as baseline:
            for row in rows:
                if row.relevance:
                    before = {hit.chunk.citation.source_id for hit in baseline.search(row.query).hits}
                    response = service.retrieve(KnowledgeRequest(question=row.query)).response
                    after = {hit.source_id for hit in response.evidence}
                    assert before.intersection(row.relevance) <= after, row.id
    finally:
        service.close()


@pytest.mark.parametrize("mode", ["missing", "bad_digest", "bad_manifest", "bad_receipt", "research_database"])
def test_index_failure_is_private_and_preserves_other_endpoints(released_index, tmp_path, monkeypatch, mode):
    monkeypatch.setattr(auth, "verify_id_token", fixture_identity)
    path, receipt = released_index
    changes = {}
    if mode == "missing":
        path = path.with_name("absent-private-sentinel.sqlite3")
    elif mode == "bad_digest":
        changes["knowledge_index_sha256"] = "0" * 64
    elif mode == "bad_manifest":
        changes["knowledge_manifest_sha256"] = "0" * 64
    else:
        clone = tmp_path / "restricted-private-sentinel.sqlite3"
        clone.write_bytes(path.read_bytes() if mode == "bad_receipt" else b"synthetic research content")
        path = clone
        record = receipt if mode == "bad_receipt" else receipt.model_copy(update={"index_sha256": file_sha256(path)})
        clone.with_suffix(".release.json").write_text("corrupted" if mode == "bad_receipt" else record.model_dump_json())
        changes["knowledge_index_sha256"] = record.index_sha256
    with TestClient(create_app(settings_for(path, receipt, **changes))) as client:
        assert client.get("/health/ready").status_code == 200
        assert client.get(STATUS).json() == {"status": "unavailable", "index": None}
        response = post(client, "rice sowing")
        assert response.status_code == 503 and response.json()["error"]["code"] == "SERVICE_UNAVAILABLE"
        assert "private-sentinel" not in response.text


def test_process_can_start_without_knowledge_configuration_and_independent_set_is_frozen():
    service = KnowledgeService.load(Settings(_env_file=None, environment="test"))
    assert service.status.status == "unavailable"
    path = CATALOG / "evaluation/independent.json"
    assert hashlib.sha256(path.read_bytes()).hexdigest() == "c53a5f99bc24b0e1f7d315cabf156ca75399b43153d5d12e00ce3fc25d68c0cc"
