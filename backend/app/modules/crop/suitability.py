"""Apply versioned, regional field checks. The benchmark model is independent."""

from dataclasses import asdict

from ...core.messages import join_messages, message
from .references import CATALOG, REFERENCE_VERSION, CropReference
from .schemas import (
    AssessmentSite, CatalogEntry, CropAssessment, CropCatalog, CropId, EvidenceCoverage, Factor,
    RankedMatch, SourceReference, SuitabilityRequest, SuitabilityResponse,
)

PLAN_SOURCES = {"manual", "farm_profile", "field_observation"}
OBSERVATION_SOURCES = PLAN_SOURCES | {"laboratory_test"}
SOIL_DESCRIPTIONS = {"alluvial", "black", "red", "laterite", "loamy", "other"}
WEIGHTS = {"season": 1, "planting_month": 1, "soil_ph": 2, "soil_type": 1, "well_drained": 1}
SCORE_LIMITATION = message("score_limitation", "This score summarizes the listed reference factors. Local review is needed for farm decisions.")
REFERENCE_FIELDS = ("season", "temperature", "soils", "water", "limitation")


def _reference_text(crop: str, field: str, text: str):
    return message(f"reference_{crop}_{field}", text)


def _sources(reference: CropReference) -> tuple[SourceReference, ...]:
    return tuple(SourceReference(title=title, url=url) for title, url in reference.sources)


def catalog() -> CropCatalog:
    entries = []
    for crop, reference in CATALOG.items():
        values = asdict(reference)
        values["sources"] = _sources(reference)
        values.update({field: _reference_text(crop, field, values[field]) for field in REFERENCE_FIELDS})
        entries.append(CatalogEntry(crop=crop, **values))
    return CropCatalog(reference_version=REFERENCE_VERSION, crops=entries)


def assess_region(site: AssessmentSite, reference: CropReference) -> Factor:
    place = site.location
    expected = reference.region
    details = message("reviewed_scope", "Reviewed geographic scope is {region}.", region=expected)
    if place is None:
        return Factor(name="location", status="missing_input", reason=details)
    state = " ".join(place.state.casefold().split())
    observed = f"{state} {place.zone}" if place.zone else state
    if place.source not in PLAN_SOURCES:
        return Factor(name="location", status="incompatible_input", input_value=observed, source=place.source,
                      reason=message("confirm_location", "Confirm the farm location from a profile or a field location."))
    scope = expected.casefold()
    if scope.endswith(" plains") and scope == f"{state} plains" and place.zone is None:
        return Factor(name="location", status="missing_input", input_value=observed, source=place.source,
                      reason=message("identify_zone", "Identify whether the site is in the plains or the hills."))
    applies = (state == scope.removesuffix(" plains") and place.zone == "plains") if scope.endswith(" plains") else state == scope
    return Factor(name="location", status="within_reference" if applies else "outside_reference",
                  input_value=observed, source=place.source, reason=details)


def _factor(name, reading, expected, applies, detail, *, compatible=True):
    source = reading.source if reading else None
    value = reading.value if reading else None
    fields = {"name": name, "source": source, "input_value": value, "weight": WEIGHTS.get(name, 0) if expected else 0}
    if expected is None:
        return Factor(**fields, status="reference_only", reason=detail)
    if not applies:
        return Factor(**fields, status="not_assessed", reason=message("matching_scope_needed", "A matching regional scope is needed before assessing this factor."))
    if reading is None:
        return Factor(**fields, status="missing_input", reason=detail)
    if not compatible:
        return Factor(**fields, status="incompatible_input", reason=join_messages(
            message("incompatible_measurement", "The supplied source or measurement definition cannot be used."), detail))
    return Factor(**fields, status="within_reference" if expected(value) else "outside_reference", reason=detail)


def _soil_is_comparable(reading, reference: CropReference) -> bool:
    if reading is None:
        return True
    return reading.source in OBSERVATION_SOURCES and (
        reading.value not in SOIL_DESCRIPTIONS or reading.value in reference.soil_types
    )


def _assessment(crop: CropId, site: AssessmentSite) -> CropAssessment:
    reference = CATALOG[crop]
    region = assess_region(site, reference)
    applies = region.status == "within_reference"
    ph = site.soil_ph
    temperature = site.air_temperature_c
    rainfall = site.rainfall_mm
    soil = site.soil_type
    ph_band = reference.ph_range
    temp_band = reference.vegetative_daily_mean_c
    season = _reference_text(crop, "season", reference.season)
    soils = _reference_text(crop, "soils", reference.soils)
    temp = _reference_text(crop, "temperature", reference.temperature)
    water = _reference_text(crop, "water", reference.water)
    factors = [
        region,
        _factor("season", site.season, (lambda value: value == reference.growing_season) if reference.growing_season else None,
                applies, season, compatible=site.season is None or site.season.source in PLAN_SOURCES),
        _factor("planting_month", site.planting_month, (lambda value: value in reference.planting_months) if reference.planting_months else None,
                applies, season, compatible=site.planting_month is None or site.planting_month.source in PLAN_SOURCES),
        _factor("soil_ph", ph, (lambda value: ph_band[0] <= value <= ph_band[1]) if ph_band else None,
                applies, message("laboratory_ph_band", "Compare with the laboratory pH reference band {low}–{high}.",
                                 low=ph_band[0], high=ph_band[1]) if ph_band else soils,
                compatible=ph is None or ph.source == "laboratory_test"
                or (ph.source in {"manual", "farm_profile"} and ph.laboratory_confirmed)),
        _factor("soil_type", soil, (lambda value: value in reference.soil_types) if reference.soil_types else None,
                applies, soils, compatible=_soil_is_comparable(soil, reference)),
        _factor("well_drained", site.well_drained, (lambda value: value == reference.drainage) if reference.drainage is not None else None,
                applies, soils, compatible=site.well_drained is None or site.well_drained.source in OBSERVATION_SOURCES),
        _factor("air_temperature_c", temperature, (lambda value: temp_band[0] <= value <= temp_band[1]) if temp_band else None,
                applies, join_messages(temp, message("vegetative_band", "Reviewed vegetative daily mean band is {low}–{high} °C.",
                                                       low=temp_band[0], high=temp_band[1]))
                if temp_band else temp, compatible=temperature is None or (
                    temperature.source in {"manual", "field_observation", "historical_climate"} and
                    temperature.period == "daily_mean" and temperature.crop_stage == "vegetative")),
        Factor(name="rainfall_mm", status="incompatible_input" if rainfall and
               (rainfall.source in {"weather_forecast", "weather_grid"} or rainfall.period not in {"growing_season", "year"}) else "reference_only",
               reason=join_messages(water, message("rainfall_context", "Rainfall alone cannot establish field water supply.")),
               source=rainfall.source if rainfall else None, input_value=rainfall.value if rainfall else None),
    ]
    eligible = [factor for factor in factors if factor.weight and applies]
    measured = [factor for factor in eligible if factor.status in {"within_reference", "outside_reference"}]
    coverage = EvidenceCoverage(
        applicable_factors=[item.name for item in eligible], evaluated_factors=[item.name for item in measured],
        applicable_weight=sum(item.weight for item in eligible), evaluated_weight=sum(item.weight for item in measured),
        matched_weight=sum(item.weight for item in measured if item.status == "within_reference"),
    )
    score = round(100 * coverage.matched_weight / coverage.applicable_weight, 1) if len(eligible) >= 2 and measured == eligible else None
    status = "scored" if score is not None else "insufficient_information"
    if region.status == "outside_reference":
        status = "outside_reference_scope"
    return CropAssessment(
        crop=crop, status=status, score=score, factors=factors, coverage=coverage, sources=_sources(reference),
        matched_conditions=[item.name for item in factors if item.status == "within_reference"],
        unmatched_conditions=[item.name for item in factors if item.status == "outside_reference"],
        missing_inputs=[item.name for item in factors if item.status == "missing_input"],
        limitations=(_reference_text(crop, "limitation", reference.limitation), SCORE_LIMITATION),
    )


def assess_suitability(request: SuitabilityRequest) -> SuitabilityResponse:
    assessments = [_assessment(crop, request.site) for crop in request.crops or CATALOG]
    complete = [item for item in assessments if item.score is not None]
    cohorts = {tuple(item.coverage.evaluated_factors) for item in complete}
    matches = []
    if len(cohorts) > 1:
        ranking = "different_evidence_coverage"
    else:
        scored = [RankedMatch(crop=item.crop, score=item.score) for item in complete if item.score is not None and item.score > 0]
        matches = sorted(scored, key=lambda item: (-item.score, item.crop))[:3]
        ranking = "ranked" if matches else "insufficient_comparable_evidence"
    return SuitabilityResponse(reference_version=REFERENCE_VERSION, assessments=assessments, ranked_matches=matches,
                               ranking_status=ranking)
