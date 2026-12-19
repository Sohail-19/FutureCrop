from urllib.parse import urlparse

import pytest

from app.modules.crop.references import CATALOG, REFERENCE_VERSION


def sourced(value, source="manual", **metadata):
    return {"value": value, "source": source, **metadata}


def location(state, **details):
    return {"state": state, "source": "farm_profile", **details}


def check(client, crops, **site):
    response = client.post("/api/v1/crop/suitability", json={"crops": crops, "site": site})
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    return response.json()


def by_name(result):
    return {factor["name"]: factor for factor in result["factors"]}


def test_catalog_contains_all_seven_regional_references_and_https_sources(client):
    response = client.get("/api/v1/crop/catalog")
    assert response.status_code == 200
    catalog = response.json()
    assert catalog["reference_version"] == REFERENCE_VERSION
    assert {item["crop"] for item in catalog["crops"]} == CATALOG.keys() == {
        "rice", "wheat", "maize", "mustard", "potato", "cotton", "sugarcane",
    }
    for entry in catalog["crops"]:
        assert all(entry[key] for key in ("region", "season", "temperature", "soils", "water", "limitation", "sources"))
        assert all(item["title"] and urlparse(item["url"]).scheme == "https" and urlparse(item["url"]).hostname
                   for item in entry["sources"])


def test_wheat_score_reports_measured_factors_and_uses_explicit_weights(client):
    output = check(client, ["wheat"], location=location(" PUNJAB "), season=sourced("rabi", "farm_profile"),
                   soil_ph=sourced(7.5, "farm_profile", laboratory_confirmed=True),
                   soil_type=sourced("loamy", "farm_profile"), well_drained=sourced(False, "field_observation"))
    result = output["assessments"][0]
    assert result["score"] == 80.0
    assert result["status"] == "scored"
    assert result["unmatched_conditions"] == ["well_drained"]
    assert {"season", "soil_ph", "soil_type"}.issubset(result["matched_conditions"])
    assert result["coverage"] == {
        "applicable_factors": ["season", "soil_ph", "soil_type", "well_drained"],
        "evaluated_factors": ["season", "soil_ph", "soil_type", "well_drained"],
        "applicable_weight": 5, "evaluated_weight": 5, "matched_weight": 4,
    }
    assert by_name(result)["soil_ph"]["source"] == "farm_profile"
    assert "pH reference band" in by_name(result)["soil_ph"]["reason"]
    assert not {"probability", "confidence", "wheat_prediction"}.intersection(result)
    assert output["ranked_matches"] == [{"crop": "wheat", "score": 80.0}]


@pytest.mark.parametrize(("state", "month", "ph", "texture", "ranking", "matches"), [
    ("Haryana", 12, 6, "alluvial", "insufficient_comparable_evidence", []),
    ("Punjab", 11, 7, "loamy", "ranked", [{"crop": "wheat", "score": 100.0}]),
])
def test_full_field_submission_respects_regional_evidence(client, state, month, ph, texture, ranking, matches):
    response = client.post("/api/v1/crop/suitability", json={"site": {
        "location": {"state": state, "source": "manual"},
        "season": sourced("rabi"), "planting_month": sourced(month),
        "soil_ph": sourced(ph, "laboratory_test"), "soil_type": sourced(texture),
        "well_drained": sourced(True, "field_observation"),
    }})
    assert response.status_code == 200
    output = response.json()
    assert output["ranking_status"] == ranking
    assert output["ranked_matches"] == matches
    if state == "Haryana":
        mustard = next(item for item in output["assessments"] if item["crop"] == "mustard")
        assert mustard["status"] == "insufficient_information"
        assert mustard["score"] is None and mustard["missing_inputs"] == []
        factors = by_name(mustard)
        assert factors["planting_month"]["status"] == "outside_reference"
        assert factors["soil_type"]["status"] == "incompatible_input"
        assert factors["soil_ph"]["status"] == "reference_only"


def test_missing_and_incompatible_evidence_does_not_score(client):
    result = check(client, ["wheat"], location=location("Punjab"), season=sourced("rabi"),
                   soil_ph=sourced(6.9, "weather_grid"), rainfall_mm=sourced(56, "weather_forecast", period="seven_day_forecast")
                   )["assessments"][0]
    factors = by_name(result)
    assert result["status"] == "insufficient_information" and result["score"] is None
    assert result["missing_inputs"] == ["soil_type", "well_drained"]
    assert factors["soil_ph"]["status"] == factors["rainfall_mm"]["status"] == "incompatible_input"
    assert result["coverage"]["matched_weight"] == 1
    saved = check(client, ["wheat"], location=location("Punjab"), soil_ph=sourced(6.9, "farm_profile"))["assessments"][0]
    assert by_name(saved)["soil_ph"]["status"] == "incompatible_input"
    coarse = check(client, ["wheat"], location=location("Punjab"), soil_type=sourced("alluvial", "farm_profile"))["assessments"][0]
    assert by_name(coarse)["soil_type"]["status"] == "incompatible_input"


def test_location_gate_and_planting_windows(client):
    outside = check(client, ["potato"], location=location("Punjab"),
                    planting_month=sourced(11), soil_ph=sourced(5.0, "laboratory_test"),
                    well_drained=sourced(True, "field_observation"))["assessments"][0]
    assert outside["status"] == "outside_reference_scope"
    assert outside["score"] is None
    assert by_name(outside)["planting_month"]["status"] == "not_assessed"
    needs_zone = check(client, ["potato"], location=location("Tamil Nadu"))["assessments"][0]
    assert needs_zone["missing_inputs"] == ["location"]
    missing = check(client, ["potato"], location=location("Tamil Nadu", zone="plains"))["assessments"][0]
    assert set(missing["missing_inputs"]) == {"planting_month", "soil_ph", "well_drained"}
    for month, expected in [(9, "outside_reference"), (10, "within_reference")]:
        result = check(client, ["mustard"], location=location("Haryana"), season=sourced("kharif"), planting_month=sourced(month),
                       soil_type=sourced("loamy"))["assessments"][0]
        assert by_name(result)["planting_month"]["status"] == expected
        assert by_name(result)["season"]["status"] == "outside_reference"
        assert by_name(result)["soil_type"]["status"] == "incompatible_input"


def test_compatible_cotton_temperature_is_a_separate_contextual_check(client):
    site = {"location": location("Tamil Nadu"), "soil_type": sourced("black"), "well_drained": sourced(True, "field_observation")}
    genuine = sourced(25, "field_observation", period="daily_mean", crop_stage="vegetative")
    expected = {"name": "air_temperature_c", "status": "within_reference", "input_value": 25.0, "weight": 0}
    for reading, status in [(genuine, "within_reference"),
                            ({**genuine, "period": "daily_maximum"}, "incompatible_input"),
                            ({**genuine, "source": "weather_forecast"}, "incompatible_input")]:
        result = check(client, ["cotton"], **site, air_temperature_c=reading)["assessments"][0]
        assessed = by_name(result)["air_temperature_c"]
        assert assessed["status"] == status
        assert all(assessed[key] == value for key, value in expected.items() if key != "status")
        assert result["score"] == 100.0


def test_rank_only_comparable_scores_and_explain_different_evidence(client):
    site = {"location": location("Tamil Nadu"), "soil_type": sourced("loamy"),
            "well_drained": sourced(True, "field_observation")}
    ranked = check(client, ["maize", "cotton"], **site)
    assert ranked["ranking_status"] == "ranked"
    assert ranked["ranked_matches"] == [{"crop": "cotton", "score": 100.0}, {"crop": "maize", "score": 100.0}]
    mixed = check(client, ["maize", "cotton", "sugarcane"], **site, planting_month=sourced(2),
                  soil_ph=sourced(7.0, "laboratory_test"))
    assert all(item["score"] == 100.0 for item in mixed["assessments"])
    assert mixed["ranking_status"] == "different_evidence_coverage" and mixed["ranked_matches"] == []
    rice = check(client, ["rice"], **site)["assessments"][0]
    assert rice["status"] == "insufficient_information" and rice["score"] is None


@pytest.mark.parametrize("invalid", [
    {"planting_month": sourced(13)}, {"soil_ph": sourced("private-sentinel")}, {"well_drained": sourced("yes")},
    {"location": {"state": 7, "source": "manual"}}, {"soil_ph": sourced(True)},
    {"air_temperature_c": sourced(24, period="seasonal_average", crop_stage="vegetative")},
    {"nitrogen_mg_kg": 55},
])
def test_invalid_fields_return_standardized_errors_without_payload(client, invalid):
    result = client.post("/api/v1/crop/suitability", json={"crops": ["cotton"], "site": invalid})
    assert result.status_code == 422
    error = result.json()["error"]
    assert error["code"] == "VALIDATION_ERROR"
    assert error["request_id"] == result.headers["X-Request-ID"]
    assert "private-sentinel" not in result.text


@pytest.mark.parametrize("crops", [["cotton", "cotton"], ["unknown"], []])
def test_crop_selection_must_be_unique_and_supported(client, crops):
    assert client.post("/api/v1/crop/suitability", json={"crops": crops, "site": {}}).status_code == 422


def test_model_status_and_prediction_endpoint_fail_closed(client):
    status = client.get("/api/v1/crop/model/status").json()
    assert status["educational_benchmark"] == "offline_only"
    assert not status["prediction_available"] and not status["production_eligible"]
    response = client.post("/api/v1/crop/predict", json={"site": {}})
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "SERVICE_UNAVAILABLE"
    assert response.json()["error"]["request_id"] == response.headers["X-Request-ID"]
    assert client.get("/api/v1/crop/predict").status_code == 405
    assert client.post("/api/v1/crop/predict", json={"site": {}, "production_eligible": True}).status_code == 422
    routes = client.get("/openapi.json").json()["paths"]
    assert set(routes["/api/v1/crop/predict"]["post"]["responses"]) == {"503", "422", "500"}


def test_crop_post_cors_is_limited_to_suitability_and_public_json(client):
    origin = "http://localhost:5173"
    allowed = {
        "Origin": origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
    }
    path = "/api/v1/crop/suitability"
    preflight = client.options(path, headers=allowed)
    assert preflight.status_code == 200
    assert preflight.headers["Access-Control-Allow-Origin"] == origin
    assert preflight.headers["Access-Control-Allow-Methods"] == "POST"
    assert "Access-Control-Allow-Credentials" not in preflight.headers
    denied = client.options(path, headers={**allowed, "Origin": "https://unexpected.example"})
    assert denied.status_code == 400 and "Access-Control-Allow-Origin" not in denied.headers
    for endpoint in ("/api/v1/crop/predict", "/api/v1/weather/forecast"):
        assert client.options(endpoint, headers=allowed).status_code == 400
    assert client.options(path, headers={**allowed, "Access-Control-Request-Headers": "authorization"}).status_code == 400
    for payload, status in [({"site": {}}, 200), ({"site": {"soil_ph": 99}}, 422)]:
        actual = client.post(path, headers={"Origin": origin}, json=payload)
        assert actual.status_code == status
        assert actual.headers["Access-Control-Allow-Origin"] == origin
        assert actual.headers["Access-Control-Expose-Headers"] == "X-Request-ID, Retry-After, X-Provider-Error"


def test_crop_localization_is_additive_and_preserves_numeric_thresholds(client):
    catalog = client.get("/api/v1/crop/catalog").json()
    assert all(item["translations"]["temperature"][0]["key"] == f"reference_{item['crop']}_temperature"
               for item in catalog["crops"])
    output = check(client, ["wheat"], location=location("Punjab"), soil_ph=sourced(7.2, "laboratory_test"))
    result = output["assessments"][0]
    ph = by_name(result)["soil_ph"]
    assert ph["input_value"] == 7.2
    assert ph["translations"]["reason"] == [{"key": "laboratory_ph_band", "params": {"low": 6.5, "high": 7.5}}]
    assert result["translations"]["limitations.0"][0]["key"] == "reference_wheat_limitation"
