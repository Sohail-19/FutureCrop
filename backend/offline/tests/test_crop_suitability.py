from dataclasses import asdict
from urllib.parse import urlparse

import pytest

from offline.crop_suitability import CATALOG, REFERENCE_VERSION, screen


def test_all_seven_references_cite_https_sources_and_have_local_scope():
    assert CATALOG.keys() == {"rice", "wheat", "maize", "mustard", "potato", "cotton", "sugarcane"}
    for crop, reference in CATALOG.items():
        assert all((reference.region, reference.season, reference.temperature, reference.soils,
                    reference.water, reference.limitation, reference.sources))
        assert all(title and urlparse(url).scheme == "https" and urlparse(url).hostname for title, url in reference.sources)
        output = asdict(screen(crop))
        assert output["reference_version"] == REFERENCE_VERSION
        assert not {"probability", "confidence", "score"}.intersection(output)


def test_wheat_screen_shows_measured_fields_matching_or_outside_reference():
    output = screen("wheat", region="  PUNJAB  ", soil_ph=7.5, well_drained=False)
    assert {field.name: field.status for field in output.factors} == {
        "region": "within_reference", "planting_month": "not_assessed",
        "soil_ph": "within_reference", "drainage": "outside_reference",
    }
    assert any("pH band" in factor.reason for factor in output.factors)


def test_missing_values_and_out_of_scope_regions_do_not_yield_positive_assessments():
    outside = screen("potato", region="Punjab", planting_month=11, soil_ph=5.0, well_drained=True)
    assert outside.factors[0].status == "outside_reference"
    assert all(factor.status == "not_assessed" for factor in outside.factors[1:])
    missing = screen("potato", region="Tamil Nadu plains")
    assert all(factor.status == "missing_input" for factor in missing.factors[1:])
    assert screen("mustard", region="Haryana", planting_month=9).factors[1].status == "outside_reference"
    assert screen("mustard", region="Haryana", planting_month=10).factors[1].status == "within_reference"


@pytest.mark.parametrize("invalid", [{"planting_month": 13}, {"soil_ph": float("nan")}, {"well_drained": "yes"}, {"region": 7}])
def test_invalid_field_inputs_raise(invalid):
    with pytest.raises(ValueError):
        screen("cotton", **invalid)
