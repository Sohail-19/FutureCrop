"""Scoped educational guidance and the evidence needed for a local recommendation."""

from typing import Literal

from ...core.messages import TranslatedResponse, message
from .references import CATALOG
from .schemas import CropId, SourceReference
from .soil import FIELD_REFERENCE, RATINGS, SOIL_RATING_REFERENCE, SoilFinding, SoilHealthRequest, assess_soil
from .suitability import assess_region

Stage = Literal["pre_planting", "establishment", "vegetative", "reproductive", "maturity"]
REFERENCES = {
    "rice": ("TNAU paddy nutrient management", "https://agritech.tnau.ac.in/expert_system/paddy/nutrientmanagement.html",
             "For transplanted lowland rice, review nitrogen demand at early vegetative growth and panicle initiation. Discuss green manure as part of the nutrient plan."),
    "wheat": ("Punjab Agricultural University wheat production guidance", "https://pau.edu/content/ccil/pf/10.pdf#page=7",
              "Review nitrogen timing alongside early irrigations in conventionally sown wheat. Account for organic manure and the sowing method in the local plan."),
    "maize": ("TNAU irrigated maize nutrient management", "https://agritech.tnau.ac.in/agriculture/millets_maize_irrigated_maize_fertilizer.html",
              "For irrigated maize, review soil-test N, P and K before sowing and discuss dividing nitrogen between planting and later growth. Rainfed fields need a separate plan."),
    "mustard": ("CCS Haryana Agricultural University nutrient trial at Hisar, Journal of Soil and Water Conservation",
                "https://epubs.icar.org.in/index.php/JSWC/article/view/180186",
                "Ask a Haryana adviser whether sulphur and boron deserve testing. The Hisar trial is evidence for discussion, with locally calibrated tests needed before choosing any treatment."),
    "potato": ("TNAU potato production guidance", "https://agritech.tnau.ac.in/horticulture/horti_vegetables_potato.html",
               "For plains potato, discuss farmyard manure during field preparation and planning nutrients around planting and an early top-dressing window."),
    "cotton": ("TNAU cotton crop production and soil-test guidance", "https://agritech.tnau.ac.in/agriculture/CropProduction/Fibre%20crops/fibrecrops_cotton.html",
               "Use soil-test N, P and K to discuss irrigated cotton nutrition. Review farmyard manure or composted coir pith during field preparation and confirm the production system locally."),
    "sugarcane": ("TNAU sugarcane nutrient management", "https://agritech.tnau.ac.in/expert_system/sugar/nutrientmanagement.html",
                  "For Tamil Nadu plant cane, review soil-test phosphorus before planting and discuss split nitrogen and potassium applications for the local irrigation system. Account for compost or farmyard manure."),
}

# Stage notes only where the crop or system named in the linked reference supports them.
STAGE_NOTES = {
    ("rice", "vegetative"): ("fert_stage_rice", "For transplanted lowland rice, confirm whether the crop is in early vegetative growth or approaching panicle initiation before reviewing nitrogen timing."),
    ("wheat", "establishment"): ("fert_stage_wheat", "For conventionally sown irrigated wheat, check the first irrigation schedule with the local adviser."),
    ("maize", "pre_planting"): ("fert_stage_maize", "For irrigated maize, review the soil report before planning the planting application."),
    ("potato", "pre_planting"): ("fert_stage_potato", "Discuss manure and the planting nutrient plan before preparing the ridges."),
    ("cotton", "pre_planting"): ("fert_stage_cotton", "For irrigated cotton, review reported nutrients and account for organic amendments before preparing the field."),
    ("sugarcane", "pre_planting"): ("fert_stage_sugarcane", "For plant cane, discuss the soil-test phosphorus result and planned manure before planting."),
}


class FertilizerRequest(SoilHealthRequest):
    crop: CropId
    stage: Stage | None = None


class FertilizerResponse(TranslatedResponse):
    crop: CropId
    scope: str
    status: Literal["outside_reference_scope", "insufficient_information", "general_guidance"]
    guidance: tuple[str, ...]
    missing: tuple[str, ...]
    soil_evidence: list[SoilFinding]
    sources: tuple[SourceReference, ...]


def advise_fertilizer(request: FertilizerRequest) -> FertilizerResponse:
    reference = CATALOG[request.crop]
    region = assess_region(request.site, reference)
    title, url, practice = REFERENCES[request.crop]
    findings = [item for item in assess_soil(request).findings if item.status != "missing"]
    missing = []
    if region.status != "within_reference":
        missing.append(message("fert_need_region", "Confirm the production location and obtain a regional recommendation for that crop."))
    if request.stage is None:
        missing.append(message("fert_need_stage", "Identify the current growth stage and production system with the local adviser."))
    if len([item for item in findings if item.status in {"low", "medium", "high"}]) != 3:
        missing.append(message("fert_need_lab", "Bring a compatible laboratory report for available N, P and K, including the methods, units and reporting basis."))
    if not any(item.status in {"acidic", "neutral", "alkaline"} for item in findings):
        missing.append(message("fert_need_ph", "Bring a laboratory pH reading with its measurement method."))
    guidance = []
    if region.status == "within_reference":
        guidance.append(message("fert_practice_" + request.crop, practice))
        stage = STAGE_NOTES.get((request.crop, request.stage))
        if stage:
            guidance.append(message(*stage))
        if any(item.status in {"acidic", "alkaline", "check_drainage"} for item in findings):
            guidance.append(message("fert_field_check", "Discuss the reported soil reaction or drainage constraint before deciding how to manage nutrients."))
        if any(item.status == "low" for item in findings):
            guidance.append(message("fert_low_review", "Prioritize local verification of the nutrients flagged low. The screening range cannot determine what to apply."))
    guidance.append(message("fert_educational", "Ask the local soil testing laboratory or extension service for a field-specific plan. This assessment provides educational guidance only."))
    status = ("outside_reference_scope" if region.status == "outside_reference" else
              "insufficient_information" if missing else "general_guidance")
    sources = (SourceReference(title=title, url=url), RATINGS, FIELD_REFERENCE)
    if request.electrical_conductivity is not None or request.organic_carbon is not None:
        sources = (*sources, SOIL_RATING_REFERENCE)
    return FertilizerResponse(crop=request.crop, scope=reference.region, status=status, guidance=tuple(guidance),
                              missing=tuple(missing), soil_evidence=findings,
                              sources=sources)
