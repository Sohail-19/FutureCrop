import json
from copy import deepcopy
from datetime import date, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import TypeAdapter, ValidationError

from app.core.config import Settings
from app.factory import create_app
from app.modules.schemes.schemas import Catalog, Condition, OfficialURL
from app.modules.schemes.service import CATALOG_PATH, SchemeCatalog


BASE = "/api/v1/schemes"


@pytest.fixture
def catalog_payload() -> dict:
    return json.loads(CATALOG_PATH.read_bytes())


def test_curated_catalog_has_reviewed_bilingual_evidence(catalog_payload: dict) -> None:
    catalog = Catalog.model_validate_json(json.dumps(catalog_payload), strict=True)
    assert len(catalog.schemes) >= 15
    assert {row.scope for row in catalog.schemes} == {"central", "state"}
    assert {row.code for row in catalog.regions} == {"BR", "HR", "MH", "MP"}
    for scheme in catalog.schemes:
        assert scheme.last_verified == max(source.verified_on for source in scheme.sources)
        assert scheme.name.en != scheme.name.hi
        assert any(source.url == scheme.information_url for source in scheme.sources)
        assert scheme.application_url is None or scheme.application_window.status != "closed"


@pytest.mark.parametrize("change", ["duplicate", "no_sources", "bad_reference", "wrong_state", "blank_hindi", "date"])
def test_catalog_integrity_rejects_invalid_entries(catalog_payload: dict, change: str) -> None:
    row = catalog_payload["schemes"][0]
    if change == "duplicate":
        catalog_payload["schemes"].append(deepcopy(row))
    elif change == "no_sources":
        row["sources"] = []
    elif change == "bad_reference":
        row["benefits"][0]["source_ids"] = ["unlisted-reference"]
    elif change == "wrong_state":
        row["states"] = ["MH"]
    elif change == "blank_hindi":
        row["application_steps"][0]["text"]["hi"] = ""
    else:
        row["sources"][0]["published_on"] = "2099-01-01"
    with pytest.raises(ValidationError):
        Catalog.model_validate_json(json.dumps(catalog_payload), strict=True)


@pytest.mark.parametrize("link", [
    "http://pmkisan.gov.in/", "https://gov.in.example.test/", "https://example.test/",
    "https://test:password@pmkisan.gov.in/", "https://pmkisan.gov.in:8080/",
    "javascript:alert(1)", "file:///etc/futurecrop",
])
def test_official_links_require_safe_https_destinations(link: str) -> None:
    with pytest.raises(ValidationError):
        TypeAdapter(OfficialURL).validate_python(link)


@pytest.mark.parametrize(("field", "operator", "operand"), [
    ("age_years", "at_least", True),
    ("age_years", "at_most", 39.5),
    ("farmer_category", "at_least", 18),
    ("land_tenure", "equals", True),
    ("land_tenure", "one_of", ()),
    ("land_tenure", "one_of", ("owner", "owner")),
])
def test_rule_types_reject_malformed_operands(field: str, operator: str, operand: object) -> None:
    with pytest.raises(ValidationError):
        Condition(field=field, operator=operator, operand=operand, source_ids=("guide",),
                  text={"en": "Fixture criterion", "hi": "परीक्षण की शर्त"})


def test_rules_retaining_and_or_and_exclusions_are_reusable() -> None:
    service = SchemeCatalog.load()
    credit = service.detail("kisan-credit-card").scheme
    assert len(credit.eligibility.alternatives) == 1
    assert {branch.field for branch in credit.eligibility.alternatives[0]} == {"land_tenure", "farmer_category"}
    assert credit.eligibility.official_checks and credit.eligibility.unknown_information
    pension = service.detail("pm-kisan-maandhan").scheme
    assert len(pension.eligibility.required) == 4
    support = service.detail("pm-kisan").scheme
    assert support.eligibility.exclusions[0].field == "income_taxpayer"


def test_catalog_and_filters_use_public_coverage(client: TestClient) -> None:
    status = client.get(BASE + "/data/status").json()
    filters = client.get(BASE + "/filters").json()
    assert status["status"] == "available"
    assert status["schema_version"] == 2
    assert status["catalog_version"] == filters["catalog_version"]
    assert status["states"] == filters["states"]
    assert status["last_verified"] <= status["checked_on"]
    assert status["authority_notice"]["hi"]
    state = client.get(BASE + "/catalog", params={"state": "MH", "scope": "state", "category": "mechanization"})
    assert [row["id"] for row in state.json()["items"]] == ["maharashtra-state-farm-mechanization"]
    assert client.get(BASE + "/catalog", params={"state": "PB"}).json()["total"] == 0
    assert client.get(BASE + "/catalog", params={"scope": "central", "state": "MH"}).json()["total"] == 0
    assert client.get(BASE + "/catalog", params={"status": "review_required"}).json()["total"] >= 2
    assert client.get(BASE + "/status").json()["status"] == "partial"


def test_bilingual_search_and_stable_bounded_pagination(client: TestClient) -> None:
    for text in ("  KISAN  SAMMAN ", "पीएम-किसान सम्मान"):
        result = client.get(BASE + "/catalog", params={"q": text, "scope": "central"})
        assert {row["id"] for row in result.json()["items"]} == {"pm-kisan"}
    page_one = client.get(BASE + "/catalog", params={"limit": 3}).json()
    page_two = client.get(BASE + "/catalog", params={"limit": 3, "offset": 3}).json()
    first_six = client.get(BASE + "/catalog", params={"limit": 6}).json()
    assert page_one["items"] + page_two["items"] == first_six["items"]
    ids = [row["id"] for row in first_six["items"]]
    assert ids == sorted(set(ids))
    assert client.get(BASE + "/catalog", params={"offset": 1000}).json()["items"] == []
    for parameters in ({"limit": 26}, {"limit": 0}, {"offset": 1001}, {"q": "a" * 121}, {"state": "Bihar"}):
        response = client.get(BASE + "/catalog", params=parameters)
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_exact_detail_and_safe_not_found(client: TestClient) -> None:
    response = client.get(BASE + "/catalog/pm-kisan")
    payload = response.json()
    assert response.status_code == 200
    assert payload["scheme"]["benefits"][0]["amount"] == "6000"
    assert payload["scheme"]["benefits"][0]["basis"] == "per_year"
    assert payload["scheme"]["application_window"]["status"] == "unverified"
    assert client.get(BASE + "/catalog/maharashtra-state-farm-mechanization").json()["scheme"]["application_url"]
    missing = client.get(BASE + "/catalog/missing-scheme")
    assert missing.status_code == 404
    assert missing.json()["error"]["request_id"] == missing.headers["X-Request-ID"]
    assert missing.json()["error"]["code"] == "NOT_FOUND"


def test_stale_information_and_window_evidence_are_separate(tmp_path, catalog_payload: dict) -> None:
    row = next(row for row in catalog_payload["schemes"] if row["id"] == "pm-kisan")
    verified = date.fromisoformat(row["last_verified"])
    row["application_window"].update(status="open", ends_on=(verified + timedelta(days=60)).isoformat())
    row["application_window"]["text"] = {"en": "Synthetic window in test only", "hi": "केवल परीक्षण की काल्पनिक अवधि"}
    path = tmp_path / "catalog.json"
    path.write_text(json.dumps(catalog_payload))
    checked = max(date.fromisoformat(scheme["last_verified"]) for scheme in catalog_payload["schemes"])
    service = SchemeCatalog.load(path, today=checked)
    assert service.detail("pm-kisan", today=checked).freshness.application_status == "open"
    check = service.detail("pm-kisan", today=verified + timedelta(days=30)).freshness
    assert check.application_status == "unverified"
    assert not check.information_review_required
    end = service.detail("pm-kisan", today=verified + timedelta(days=90))
    assert end.freshness.information_review_required
    assert end.scheme.last_verified == verified
    assert service.status(today=verified + timedelta(days=90)).review_required_count == len(catalog_payload["schemes"])


@pytest.mark.parametrize("state", ["missing", "invalid", "future"])
def test_missing_or_invalid_catalog_isolates_failure(state: str, tmp_path, application: FastAPI, catalog_payload: dict) -> None:
    path = tmp_path / "catalog.json"
    if state == "invalid":
        path.write_text("malformed content")
    elif state == "future":
        row = catalog_payload["schemes"][0]
        row["last_verified"] = row["sources"][0]["verified_on"] = "2099-01-01"
        path.write_text(json.dumps(catalog_payload))
    application.state.scheme_catalog = SchemeCatalog.load(path)
    with TestClient(application) as client:
        status = client.get(BASE + "/data/status")
        assert status.status_code == 200
        assert status.json()["status"] == ("missing" if state == "missing" else "invalid")
        assert status.json()["scheme_count"] == 0
        for suffix in ("/catalog", "/filters", "/catalog/pm-kisan"):
            missing = client.get(BASE + suffix)
            assert missing.status_code == 503
            assert missing.json()["error"]["request_id"] == missing.headers["X-Request-ID"]
        assert client.get("/health/ready").status_code == 200
        assert client.get("/api/v1/modules").json()["total_planned_features"] == 64


def test_public_scheme_openapi_and_configured_cors() -> None:
    origin = "https://futurecrop.example.test"
    with TestClient(create_app(Settings(cors_origins=(origin,), _env_file=None))) as client:
        response = client.get(BASE + "/catalog", headers={"Origin": origin})
        assert response.headers["Access-Control-Allow-Origin"] == origin
        rejected = client.get(BASE + "/catalog", headers={"Origin": "https://another.example.test"})
        assert "Access-Control-Allow-Origin" not in rejected.headers
        paths = client.get("/openapi.json").json()["paths"]
        for route, schema in {
            "/catalog": "CatalogPage", "/filters": "Filters", "/catalog/{scheme_id}": "SchemeDetail",
            "/data/status": "DataStatus",
        }.items():
            operation = paths[BASE + route]["get"]
            assert "security" not in operation
            assert operation["responses"]["200"]["content"]["application/json"]["schema"]["$ref"].endswith("/" + schema)
            assert list(paths[BASE + route]) == ["get"]


def test_document_and_guidance_sources_stay_separate_from_application_availability(client: TestClient) -> None:
    pm = client.get(BASE + "/catalog/pm-kisan").json()
    scheme = pm["scheme"]
    assert {route["kind"] for route in scheme["application_links"]} == {"registration", "status"}
    assert [step["stage"] for step in scheme["application_steps"]] == ["check", "prepare", "register", "verify", "track"]
    assert scheme["required_documents"][0]["purpose"]["hi"]
    assert pm["freshness"]["application_status"] == "unverified"
    bihar = client.get(BASE + "/catalog/bihar-kharif-diesel-subsidy").json()["scheme"]
    assert bihar["application_links"] == [{"kind": "status", "source_id": "tracking"}]
    solar = client.get(BASE + "/catalog/pm-kusum").json()
    assert solar["scheme"]["required_documents"] == []
    assert solar["scheme"]["document_confirmation"]["source_ids"]
    assert solar["freshness"]["application_status"] == "unverified"


@pytest.mark.parametrize("change", ("unknown_source", "wrong_kind", "incomplete_guidance"))
def test_catalog_rejects_invalid_structured_guidance(catalog_payload: dict, change: str) -> None:
    row = next(row for row in catalog_payload["schemes"] if row["id"] == "pm-kisan")
    if change == "unknown_source":
        row["application_links"][0]["source_id"] = "made-up"
    elif change == "wrong_kind":
        row["application_links"][0]["kind"] = "status"
    else:
        del row["document_confirmation"]
    with pytest.raises(ValidationError):
        Catalog.model_validate_json(json.dumps(catalog_payload), strict=True)


def test_kusum_and_aif_milestones_do_not_open_an_application_window(client: TestClient) -> None:
    for identifier, dates in (("pm-kusum", ("31 December 2026", "31 March 2027")),
                              ("agriculture-infrastructure-fund", ("2032–33", "2025–26"))):
        payload = client.get(BASE + "/catalog/" + identifier).json()
        scheme = payload["scheme"]
        assert scheme["status"] == "review_required"
        assert scheme["application_window"]["status"] == "unverified"
        assert scheme["application_window"]["ends_on"] is None
        assert all(date in scheme["status_note"]["text"]["en"] for date in dates)
        assert scheme["status_note"]["text"]["hi"]
        assert payload["freshness"]["application_status"] == "unverified"
