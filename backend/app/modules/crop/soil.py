"""Interpret compatible laboratory readings against documented screening ranges."""

from typing import Annotated, Literal

from pydantic import Field, model_validator

from ...core.messages import TranslatedResponse, message
from .references import CATALOG
from .schemas import AssessmentSite, CropInput, Reading, Source, SourceReference
from .suitability import OBSERVATION_SOURCES

Nutrient = Literal["nitrogen", "phosphorus", "potassium"]
SoilProperty = Nutrient | Literal["ph", "texture", "drainage", "electrical_conductivity", "organic_carbon"]
Unit = Literal["kg_ha", "mg_kg", "ppm", "unknown"]
Basis = Literal["elemental", "p2o5", "k2o", "unknown"]
Method = Literal["alkaline_permanganate", "olsen", "bray_1", "neutral_ammonium_acetate", "unknown"]
ECMethod = Literal["saturated_paste", "water_1_2", "unknown"]
OCMethod = Literal["walkley_black", "dry_combustion", "unknown"]
PHMethod = Literal["water_1_2", "calcium_chloride_1_2", "unknown"]
SoilStatus = Literal["missing", "unclassified", "low", "medium", "high", "acidic", "neutral", "alkaline",
                     "reported", "check_drainage"]
MANUAL = "https://agriculture.uk.gov.in/files/Soil_Testing_Method_by_Govt_of_India.pdf"
RATINGS = SourceReference(title="Government of India Methods Manual: Soil Fertility Ratings, Table 1",
                          url=MANUAL + "#page=34")
PH_REFERENCE = SourceReference(title="Government of India Methods Manual: Soil pH, Table 14",
                               url=MANUAL + "#page=78")
FIELD_REFERENCE = SourceReference(title="Tamil Nadu Agricultural University Soil Health Card and field assessment",
                                  url="https://agritech.tnau.ac.in/agriculture/agri_soil_soilhealthcard.html")
SOIL_RATING_REFERENCE = SourceReference(title="Tamil Nadu Agricultural University Soil Rating Chart",
                                       url="https://agritech.tnau.ac.in/agriculture/agri_soil_rating.html")
SCREENING_STATES = frozenset(reference.region.casefold().removesuffix(" plains") for reference in CATALOG.values())
NUTRIENT_RANGES: dict[Nutrient, tuple[Method, float, float]] = {
    "nitrogen": ("alkaline_permanganate", 280, 560),
    "phosphorus": ("olsen", 10, 24.6),
    "potassium": ("neutral_ammonium_acetate", 108, 280),
}


class NutrientReading(Reading[Annotated[float, Field(strict=True, ge=0)]]):
    unit: Unit = "unknown"
    basis: Basis = "unknown"
    method: Method = "unknown"


class Nutrients(CropInput):
    nitrogen: NutrientReading | None = None
    phosphorus: NutrientReading | None = None
    potassium: NutrientReading | None = None

    @model_validator(mode="after")
    def validate_basis(self):
        for name, allowed_oxide in (("nitrogen", None), ("phosphorus", "p2o5"), ("potassium", "k2o")):
            reading = getattr(self, name)
            if reading and reading.basis not in {"elemental", "unknown", allowed_oxide}:
                raise ValueError("The reporting basis must match the nutrient.")
        return self


class ConductivityReading(Reading[Annotated[float, Field(strict=True, ge=0)]]):
    unit: Literal["ds_m", "unknown"] = "unknown"
    method: ECMethod = "unknown"


class CarbonReading(Reading[Annotated[float, Field(strict=True, ge=0)]]):
    unit: Literal["percent", "unknown"] = "unknown"
    method: OCMethod = "unknown"

    @model_validator(mode="after")
    def validate_percent(self):
        if self.unit == "percent" and self.value > 100:
            raise ValueError("A percentage must not exceed 100.")
        return self


class SoilHealthRequest(CropInput):
    site: AssessmentSite
    ph_method: PHMethod = "unknown"
    nutrients: Nutrients = Field(default_factory=Nutrients)
    electrical_conductivity: ConductivityReading | None = None
    organic_carbon: CarbonReading | None = None


class SoilFinding(TranslatedResponse):
    property: SoilProperty
    status: SoilStatus
    reason: str
    value: float | str | bool | None = None
    source: Source | None = None
    unit: Unit | Literal["ph", "ds_m", "percent"] | None = None
    basis: Basis | None = None
    method: Method | PHMethod | ECMethod | OCMethod | None = None
    reference_range: tuple[float, float] | None = None


class SoilHealthResponse(TranslatedResponse):
    findings: list[SoilFinding]
    next_steps: tuple[str, ...]
    sources: tuple[SourceReference, ...]


def _missing(name: SoilProperty) -> SoilFinding:
    return SoilFinding(property=name, status="missing", reason=message(
        "soil_missing", "No value supplied. Leave this property unknown until you can verify it."))


def _ph(request: SoilHealthRequest) -> SoilFinding:
    reading = request.site.soil_ph
    if reading is None:
        return _missing("ph")
    laboratory = reading.source == "laboratory_test" or (
        reading.source in {"manual", "farm_profile"} and reading.laboratory_confirmed)
    fields = dict(property="ph", value=reading.value, source=reading.source, unit="ph", method=request.ph_method)
    if not laboratory or request.ph_method == "unknown":
        return SoilFinding(**fields, status="unclassified", reason=message(
            "soil_ph_unclassified", "Confirm the laboratory source and the 1:2 suspension method on the report."))
    # Collapse Table 14 to reaction families, with neutral at 7. This is a
    # screening comparison, independent of any crop-specific pH interval.
    status = "acidic" if reading.value < 7 else "alkaline" if reading.value > 7 else "neutral"
    return SoilFinding(**fields, status=status, reference_range=(7, 7), reason=message(
        "soil_ph_rating", "The manual uses pH 7 as the neutral reference. Ask the lab about crop-specific implications."))


def _nutrient(name: Nutrient, reading: NutrientReading | None, ph: SoilFinding, reviewed_state: bool) -> SoilFinding:
    if reading is None:
        return _missing(name)
    method, low, high = NUTRIENT_RANGES[name]
    fields = dict(property=name, **reading.model_dump())
    if (reading.source != "laboratory_test" or reading.method != method
            or reading.unit != "kg_ha" or reading.basis != "elemental"):
        return SoilFinding(**fields, status="unclassified", reason=message(
            "soil_nutrient_unclassified",
            "A comparable laboratory method and elemental kg/ha are required. Ask your lab for the method, unit, and reporting basis."))
    if not reviewed_state:
        return SoilFinding(**fields, status="unclassified", reason=message(
            "soil_nutrient_scope", "Confirm a reviewed Indian state or ask your local laboratory for applicable reference ranges."))
    if name == "phosphorus" and not (ph.status == "alkaline" and isinstance(ph.value, float) and ph.value >= 7.1):
        return SoilFinding(**fields, status="unclassified", reason=message(
            "soil_olsen_alkaline", "This Olsen phosphorus reference applies to alkaline soil. Verify the soil reaction with the laboratory."))
    status = "low" if reading.value < low else "high" if reading.value > high else "medium"
    return SoilFinding(**fields, status=status, reference_range=(low, high), reason=message(
        "soil_nutrient_rating", "Compared with the manual’s broad screening band. Ask your laboratory for the local crop-specific interpretation."))


def _field(name: Literal["texture", "drainage"], reading: Reading | None) -> SoilFinding:
    if reading is None:
        return _missing(name)
    fields = dict(property=name, value=reading.value, source=reading.source)
    if reading.source not in OBSERVATION_SOURCES:
        return SoilFinding(**fields, status="unclassified", reason=message(
            "soil_field_unclassified", "Verify this property in the field or with a soil test."))
    if name == "drainage" and reading.value is False:
        return SoilFinding(**fields, status="check_drainage", reason=message(
            "soil_drainage_check", "Check where water collects after rain or irrigation and confirm drainage for the intended crop."))
    return SoilFinding(**fields, status="reported", reason=message(
        "soil_field_recorded", "Recorded for field review. Confirm that this observation represents the planting area."))


def _additional_property(name: Literal["electrical_conductivity", "organic_carbon"],
                         reading: ConductivityReading | CarbonReading | None) -> SoilFinding:
    if reading is None:
        return _missing(name)
    expected_unit = "ds_m" if name == "electrical_conductivity" else "percent"
    fields = dict(property=name, **reading.model_dump())
    if reading.source != "laboratory_test" or reading.unit != expected_unit or reading.method == "unknown":
        return SoilFinding(**fields, status="unclassified", reason=message(
            "soil_additional_unclassified", "Confirm the laboratory source, unit and analytical method before interpreting this reading."))
    # The reviewed chart supports qualitative meaning but has inconsistent
    # numeric bands and no measurement protocol. Do not assign a rating.
    reason = (message("soil_ec_meaning", "Electrical conductivity indicates soluble salts. Excess salts can impair germination and sensitive crops. Ask the lab for a method-specific local range.")
              if name == "electrical_conductivity" else
              message("soil_oc_meaning", "Organic carbon can indicate nitrogen availability. Ask the lab for a local interpretation for this method; carbon alone cannot determine nitrogen supply or fertilizer quantity."))
    return SoilFinding(**fields, status="unclassified", reason=reason)


def assess_soil(request: SoilHealthRequest) -> SoilHealthResponse:
    ph = _ph(request)
    place = request.site.location
    reviewed_state = bool(place and place.source in OBSERVATION_SOURCES and
                          " ".join(place.state.casefold().split()) in SCREENING_STATES)
    extended = bool({"electrical_conductivity", "organic_carbon"} & request.model_fields_set)
    findings = [ph, *(_nutrient(name, getattr(request.nutrients, name), ph, reviewed_state) for name in NUTRIENT_RANGES),
                _field("texture", request.site.soil_type), _field("drainage", request.site.well_drained)]
    sources = (RATINGS, PH_REFERENCE, FIELD_REFERENCE)
    if extended:
        findings.extend((_additional_property("electrical_conductivity", request.electrical_conductivity),
                         _additional_property("organic_carbon", request.organic_carbon)))
        sources = (*sources, SOIL_RATING_REFERENCE)
    return SoilHealthResponse(
        findings=findings,
        next_steps=(message("soil_next_lab", "Use a representative soil sample and ask the local soil testing laboratory for crop-specific interpretation."),
                    message("soil_next_limits", "These checks cover individual soil properties. They cannot establish overall soil health.")),
        sources=sources,
    )
