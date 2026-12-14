from datetime import timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.factory import create_app
from app.modules.schemes.assessment import EligibilityFacts, Landholding, assess_scheme
from app.modules.schemes.schemas import Condition
from app.modules.schemes.service import SchemeCatalog

BASE = "/api/v1/schemes"


@pytest.fixture
def catalog() -> SchemeCatalog:
    return SchemeCatalog.load()


@pytest.mark.parametrize(("scheme", "answers", "expected"), [
    ("pm-kisan", {"land_tenure": "owner", "income_taxpayer": False}, "official_verification_required"),
    ("pm-kisan", {"land_tenure": "owner"}, "more_information_required"),
    ("pm-kisan", {"land_tenure": "owner", "income_taxpayer": True}, "conditions_not_met"),
    ("pm-kisan", {"income_taxpayer": True}, "conditions_not_met"),
    ("pm-kisan", {"land_tenure": "tenant"}, "conditions_not_met"),
    ("kisan-credit-card", {"land_tenure": "tenant"}, "potentially_eligible"),
    ("kisan-credit-card", {"land_tenure": "other"}, "more_information_required"),
    ("kisan-credit-card", {"land_tenure": "other", "farmer_category": "other"}, "conditions_not_met"),
    ("kisan-credit-card", {"land_tenure": "other", "farmer_category": "farmer-joint-liability-group"}, "potentially_eligible"),
    ("madhya-pradesh-kisan-kalyan", {"farm_state": "MP", "residence_state": "PB", "land_tenure": "owner"}, "official_verification_required"),
    ("madhya-pradesh-kisan-kalyan", {"farm_state": "PB", "residence_state": "MP", "land_tenure": "owner"}, "conditions_not_met"),
    ("maharashtra-state-farm-mechanization", {"farm_state": "MH"}, "official_verification_required"),
    ("maharashtra-state-farm-mechanization", {"residence_state": "MH"}, "more_information_required"),
    ("pm-fasal-bima", {"farm_state": "BR", "crop": ["Rice"]}, "official_verification_required"),
    ("soil-health-card", {}, "official_verification_required"),
    ("pm-kusum", {"farm_state": "MH"}, "information_requires_review"),
    ("bihar-kharif-diesel-subsidy", {"farm_state": "BR"}, "official_verification_required"),
])
def test_scheme_condition_outcomes(catalog: SchemeCatalog, scheme: str, answers: dict, expected: str) -> None:
    assessment = catalog.assess(scheme, EligibilityFacts.model_validate(answers))
    assert assessment is not None and assessment.state == expected
    assert assessment.last_verified
    assert assessment.freshness.application_status != "open"
    assert set(source for condition in assessment.conditions for source in condition.source_ids) <= {
        source.id for source in assessment.sources
    }


def test_matching_alternative_does_not_request_a_missing_sibling(catalog: SchemeCatalog) -> None:
    assessment = catalog.assess("kisan-credit-card", EligibilityFacts(land_tenure="tenant"))
    assert not assessment.missing_fields
    assert any(row.alternative_group == 1 and row.state == "missing" for row in assessment.conditions)
    assert any(row.alternative_group == 1 and row.state == "satisfied" for row in assessment.conditions)


def test_multiple_disjunctions_are_required_to_match(catalog: SchemeCatalog) -> None:
    detail = catalog.detail("kisan-credit-card")
    source = detail.scheme.sources[0].id
    fixtures = tuple(Condition(
        field="farm_state", operator="one_of", operand=(state,), source_ids=(source,),
        text={"en": f"Fixture state {state}", "hi": "परीक्षण राज्य"},
    ) for state in ("BR", "HR"))
    detail = detail.model_copy(update={"scheme": detail.scheme.model_copy(update={
        "eligibility": detail.scheme.eligibility.model_copy(update={
            "alternatives": (*detail.scheme.eligibility.alternatives, fixtures),
        }),
    })})
    for farm_state, state in ((None, "more_information_required"), ("MP", "conditions_not_met"), ("BR", "potentially_eligible")):
        result = assess_scheme(detail, EligibilityFacts(land_tenure="tenant", farm_state=farm_state), "test-only")
        assert result.state == state


def test_area_conversion_uses_existing_profile_units(catalog: SchemeCatalog) -> None:
    assert Landholding(amount=Decimal("2"), unit="acre").hectares == Decimal("0.80937128448")
    for amount, unit, intended in [
        (2, "ha", "official_verification_required"), (20_000, "m2", "official_verification_required"),
        (4.9, "acre", "official_verification_required"), (5, "acre", "conditions_not_met"),
        (20_001, "m2", "conditions_not_met"),
    ]:
        result = catalog.assess("pm-kisan-maandhan", EligibilityFacts(
            land_tenure="owner", age_years=40, landholding=Landholding(amount=amount, unit=unit),
        ))
        assert result.state == intended


def test_review_boundary_and_application_window_are_independent(catalog: SchemeCatalog) -> None:
    facts = EligibilityFacts(land_tenure="owner")
    result = catalog.assess("kisan-credit-card", facts)
    after_review = catalog.assess("kisan-credit-card", facts, today=result.freshness.review_due_on)
    assert after_review.state == "information_requires_review"
    assert after_review.last_verified == result.last_verified
    assert result.freshness.application_status == after_review.freshness.application_status
    assert catalog.assess("kisan-credit-card", facts, today=result.freshness.review_due_on - timedelta(days=1)).state == "potentially_eligible"


def test_guest_assessment_omits_answers_and_recommendations_are_grouped(client: TestClient) -> None:
    path = BASE + "/eligibility"
    payload = {"scheme_id": "pm-kisan", "facts": {"land_tenure": "owner", "income_taxpayer": False, "residence_state": "PB"}}
    checked = client.post(path, json=payload)
    assert checked.status_code == 200 and checked.headers["Cache-Control"] == "no-store"
    body = checked.json()
    assert body["state"] == "official_verification_required" and "facts" not in body
    assert "PB" not in body["missing_fields"]
    assert body["freshness"]["application_status"] == "unverified"
    assert client.post(path, json=payload).json() == body
    recommendations = client.post(BASE + "/recommendations", json={"facts": {**payload["facts"], "farm_state": "BR"}})
    assert recommendations.status_code == 200 and recommendations.headers["Cache-Control"] == "no-store"
    results = {group["state"]: [record["scheme_id"] for record in group["items"]] for group in recommendations.json()["groups"]}
    assert "kisan-credit-card" in results["potentially_eligible"]
    assert "pm-kisan" in results["official_verification_required"]
    assert "pm-kisan-maandhan" in results["more_information_required"]
    assert "pm-fasal-bima" in results["official_verification_required"]
    assert "pm-kusum" in results["information_requires_review"]
    assert "madhya-pradesh-kisan-kalyan" in results["conditions_not_met"]
    assert sum(map(len, results.values())) == client.get(BASE + "/data/status").json()["scheme_count"]


@pytest.mark.parametrize("facts", [
    {"age_years": True}, {"age_years": 131}, {"farm_state": "ZZ"}, {"income_taxpayer": "yes"},
    {"land_tenure": "invented"}, {"landholding": {"amount": -1, "unit": "ha"}},
    {"landholding": {"amount": "2", "unit": "ha"}}, {"crop": ["x" * 51]},
    {"aadhaar_number": "synthetic-private-sentinel"}, {"government_credentials": "synthetic-private-sentinel"},
])
def test_strict_input_validation_never_returns_submitted_values(client: TestClient, facts: dict) -> None:
    response = client.post(BASE + "/eligibility", json={"scheme_id": "pm-kisan", "facts": facts})
    assert response.status_code == 422 and response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert "synthetic-private-sentinel" not in response.text
    assert "aadhaar_number" not in response.text and "government_credentials" not in response.text


def test_assessment_not_found_and_availability_failure_are_isolated(client: TestClient, tmp_path) -> None:
    request = {"scheme_id": "unknown-scheme", "facts": {}}
    assert client.post(BASE + "/eligibility", json=request).status_code == 404
    client.app.state.scheme_catalog = SchemeCatalog.load(tmp_path / "missing.json")
    assert client.post(BASE + "/eligibility", json=request).status_code == 503
    assert client.post(BASE + "/recommendations", json={"facts": {}}).status_code == 503
    assert client.get("/health/ready").status_code == 200


def test_only_assessment_posts_receive_configured_cors() -> None:
    origin = "https://futurecrop.example.test"
    with TestClient(create_app(Settings(cors_origins=(origin,), _env_file=None))) as client:
        headers = {"Origin": origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"}
        for route in ("/eligibility", "/recommendations"):
            response = client.options(BASE + route, headers=headers)
            assert response.status_code == 200
            assert response.headers["Access-Control-Allow-Origin"] == origin
            assert response.headers["Access-Control-Allow-Methods"] == "POST"
            assert "Access-Control-Allow-Credentials" not in response.headers
            assert client.options(BASE + route, headers={**headers, "Origin": "https://other.example.test"}).status_code == 400
            assert client.options(BASE + route, headers={**headers, "Access-Control-Request-Headers": "authorization"}).status_code == 400
        assert client.options(BASE + "/catalog", headers=headers).status_code == 400


def test_application_window_filter_and_assessment_field_metadata(client: TestClient) -> None:
    rows = client.get(BASE + "/catalog", params={"application_status": "open"}).json()
    assert rows["total"] == 0
    rows = client.get(BASE + "/catalog", params={"application_status": "closed"}).json()
    assert [row["id"] for row in rows["items"]] == ["bihar-mango-development"]
    scheme = client.get(BASE + "/catalog/pm-kisan").json()
    assert scheme["assessment_fields"] == ["land_tenure", "income_taxpayer"]
    soil = client.get(BASE + "/catalog/soil-health-card").json()
    assert soil["assessment_fields"] == []
    options = client.get(BASE + "/filters").json()
    assert "open" not in options["application_statuses"]
    assert "age_years" in options["assessment_fields"]


def test_unresolved_material_exclusions_are_visible_and_block_a_positive_result(catalog: SchemeCatalog) -> None:
    result = catalog.assess("pm-kisan", EligibilityFacts(land_tenure="owner", income_taxpayer=False))
    assert result.state == "official_verification_required"
    assert result.missing_fields == ()
    assert any(row.role == "exclusion" and row.state == "official_verification" and row.blocks_potential for row in result.conditions)
    pension = catalog.assess("pm-kisan-maandhan", EligibilityFacts(
        land_tenure="owner", age_years=22, landholding=Landholding(amount=1, unit="ha"),
    ))
    assert pension.state == "official_verification_required"
    assert any("1 August 2019" in row.text.en and row.blocks_potential for row in pension.conditions)
    credit = catalog.assess("kisan-credit-card", EligibilityFacts(land_tenure="tenant"))
    assert credit.state == "potentially_eligible"
    assert any(row.state == "official_verification" and not row.blocks_potential for row in credit.conditions)
