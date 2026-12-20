import pytest


SOIL = "/api/v1/crop/soil-health"
FERTILIZER = "/api/v1/crop/fertilizer-advice"


def sample(value, method, **overrides):
    return {"value": value, "unit": "kg_ha", "source": "laboratory_test",
            "method": method, "basis": "elemental", **overrides}


def laboratory_payload(ph=7.3):
    return {
        "site": {
            "location": {"state": "Tamil Nadu", "source": "manual"},
            "soil_ph": {"value": ph, "source": "laboratory_test"},
            "soil_type": {"value": "loamy", "source": "farm_profile"},
            "well_drained": {"value": False, "source": "field_observation"},
        },
        "ph_method": "water_1_2",
        "nutrients": {
            "nitrogen": sample(279.9, "alkaline_permanganate"),
            "phosphorus": sample(24.6, "olsen"),
            "potassium": sample(281, "neutral_ammonium_acetate"),
        },
    }


def properties(response):
    return {item["property"]: item for item in response["findings"]}


def test_soil_source_backed_screening_and_constraints(client):
    response = client.post(SOIL, json=laboratory_payload())
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    items = properties(body)
    assert {name: item["status"] for name, item in items.items()} == {
        "ph": "alkaline", "nitrogen": "low", "phosphorus": "medium",
        "potassium": "high", "texture": "reported", "drainage": "check_drainage",
    }
    assert items["nitrogen"]["reference_range"] == [280, 560]
    assert items["phosphorus"]["reference_range"] == [10, 24.6]
    assert items["potassium"]["reference_range"] == [108, 280]
    assert items["texture"]["source"] == "farm_profile"
    assert items["drainage"]["source"] == "field_observation"
    assert items["drainage"]["value"] is False
    assert items["potassium"]["translations"]["reason"][0]["key"] == "soil_nutrient_rating"
    assert len(body["sources"]) == 3 and "score" not in body


@pytest.mark.parametrize("updates", [
    {"unit": "mg_kg"}, {"unit": "unknown"}, {"method": "unknown"},
    {"method": "bray_1"}, {"basis": "p2o5"}, {"source": "farm_profile"}, {"source": "weather_grid"},
])
def test_incompatible_measurements_are_preserved_and_unclassified(client, updates):
    payload = laboratory_payload()
    payload["nutrients"]["phosphorus"].update(updates)
    item = properties(client.post(SOIL, json=payload).json())["phosphorus"]
    assert item["status"] == "unclassified"
    assert item["reference_range"] is None and item["value"] == 24.6
    assert all(item[key] == value for key, value in updates.items())


def test_verified_ph_and_regional_conditions_gate_applicability(client):
    payload = laboratory_payload(6.8)
    items = properties(client.post(SOIL, json=payload).json())
    assert items["ph"]["status"] == "acidic"
    assert items["phosphorus"]["translations"]["reason"][0]["key"] == "soil_olsen_alkaline"
    payload["site"]["soil_ph"] = {"value": 7.3, "source": "farm_profile"}
    items = properties(client.post(SOIL, json=payload).json())
    assert items["ph"]["status"] == items["phosphorus"]["status"] == "unclassified"
    payload["site"]["soil_ph"]["laboratory_confirmed"] = True
    assert properties(client.post(SOIL, json=payload).json())["phosphorus"]["status"] == "medium"
    payload["site"]["location"]["state"] = "Outside reviewed areas"
    items = properties(client.post(SOIL, json=payload).json())
    assert items["nitrogen"]["translations"]["reason"][0]["key"] == "soil_nutrient_scope"
    payload["site"]["soil_ph"]["source"] = "weather_grid"
    assert properties(client.post(SOIL, json=payload).json())["ph"]["status"] == "unclassified"


@pytest.mark.parametrize("reading", [
    {"value": -0.1}, {"value": True}, {"value": "fixture-sensitive-value"}, {"unit": "g_per_field"},
    {"basis": "p2o5"}, {"method": "unknown_solver"}, {"provenance": "fixture-sensitive-value"},
])
def test_soil_rejects_invalid_payloads_with_standardized_errors(client, reading):
    payload = laboratory_payload()
    payload["nutrients"]["nitrogen"].update(reading)
    response = client.post(SOIL, json=payload)
    assert response.status_code == 422
    assert response.json()["error"]["request_id"] == response.headers["X-Request-ID"]
    assert "fixture-sensitive-value" not in response.text


@pytest.mark.parametrize(("crop", "state", "zone"), [
    ("rice", "Tamil Nadu", None), ("wheat", "Punjab", None), ("maize", "Tamil Nadu", None),
    ("mustard", "Haryana", None), ("potato", "Tamil Nadu", "plains"),
    ("cotton", "Tamil Nadu", None), ("sugarcane", "Tamil Nadu", None),
])
def test_each_fertilizer_reference_is_scoped_and_educational(client, crop, state, zone):
    payload = {"site": {"location": {"state": state, "source": "manual", "zone": zone}}, "crop": crop}
    response = client.post(FERTILIZER, json=payload)
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["status"] == "insufficient_information"
    assert len(body["missing"]) == 3 and not body["soil_evidence"]
    assert body["translations"]["guidance.0"][0]["key"] == "fert_practice_" + crop
    assert body["sources"][0]["url"].startswith("https://")
    assert "kg/ha" not in " ".join(body["guidance"])


def test_fertilizer_unavailable_region_and_potato_unknown_zone(client):
    payload = {"crop": "potato", "site": {"location": {"state": "Tamil Nadu", "source": "manual"}}}
    body = client.post(FERTILIZER, json=payload).json()
    assert body["status"] == "insufficient_information"
    assert len(body["guidance"]) == 1
    payload["site"]["location"]["zone"] = "hills"
    body = client.post(FERTILIZER, json=payload).json()
    assert body["status"] == "outside_reference_scope"
    assert len(body["guidance"]) == 1


def test_fertilizer_reads_existing_soil_rules_and_supported_growth_stage(client):
    payload = {**laboratory_payload(), "crop": "rice", "stage": "vegetative"}
    body = client.post(FERTILIZER, json=payload).json()
    assert body["status"] == "general_guidance" and body["missing"] == []
    keys = {values[0]["key"] for path, values in body["translations"].items() if path.startswith("guidance.")}
    assert keys == {"fert_practice_rice", "fert_stage_rice", "fert_field_check", "fert_low_review", "fert_educational"}
    assert {item["property"]: item["status"] for item in body["soil_evidence"]}["nitrogen"] == "low"


@pytest.mark.parametrize("path", [SOIL, FERTILIZER])
def test_cross_origin_crop_advice_accepts_only_approved_origin_and_json_header(client, path):
    origin = "http://localhost:5173"
    headers = {"Origin": origin, "Access-Control-Request-Method": "POST",
               "Access-Control-Request-Headers": "content-type"}
    accepted = client.options(path, headers=headers)
    assert accepted.status_code == 200 and accepted.headers["access-control-allow-methods"] == "POST"
    assert "access-control-allow-credentials" not in accepted.headers
    rejected = client.options(path, headers={**headers, "Origin": "https://unexpected.example"})
    assert rejected.status_code == 400 and "access-control-allow-origin" not in rejected.headers
    assert client.options(path, headers={**headers, "Access-Control-Request-Headers": "authorization"}).status_code == 400
    result = client.post(path, headers={"Origin": origin}, json={"site": {}, "nutrients": {"potassium": "invalid"}})
    assert result.status_code == 422
    assert result.headers["access-control-allow-origin"] == origin
    assert result.headers["access-control-expose-headers"] == "X-Request-ID, Retry-After, X-Provider-Error"
    assert client.get("/api/v1/crop/status").json()["status"] == "partial"

def test_ec_and_organic_carbon_preserve_method_and_unit_without_inventing_thresholds(client):
    payload = laboratory_payload()
    payload["electrical_conductivity"] = {"value": 1.2, "unit": "ds_m", "method": "saturated_paste", "source": "laboratory_test"}
    payload["organic_carbon"] = {"value": 0.7, "unit": "percent", "method": "walkley_black", "source": "laboratory_test"}
    response = client.post(SOIL, json=payload)
    assert response.status_code == 200
    findings = properties(response.json())
    for name, key in (("electrical_conductivity", "soil_ec_meaning"), ("organic_carbon", "soil_oc_meaning")):
        item = findings[name]
        assert item["status"] == "unclassified" and item["reference_range"] is None
        assert all(item[field] == value for field, value in payload[name].items())
        assert item["translations"]["reason"][0]["key"] == key
    payload["organic_carbon"] = None
    assert properties(client.post(SOIL, json=payload).json())["organic_carbon"]["status"] == "missing"
    payload["electrical_conductivity"]["method"] = "unknown"
    assert properties(client.post(SOIL, json=payload).json())["electrical_conductivity"]["translations"]["reason"][0]["key"] == "soil_additional_unclassified"
    payload["organic_carbon"] = {"value": 101, "unit": "percent", "method": "walkley_black", "source": "laboratory_test"}
    assert client.post(SOIL, json=payload).status_code == 422
