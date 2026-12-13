"""Source-backed field checks, independent of the crop benchmark model."""

from dataclasses import dataclass
from math import isfinite
from numbers import Real
from typing import Literal

REFERENCE_VERSION = "india-crop-reference-v1"

FAO_WATER = "https://www.fao.org/4/s2022e/s2022e07.htm"
TNAU_GUIDE = "https://agritech.tnau.ac.in/pdf/AGRICULTURE.pdf"
TNAU_TEMPERATURE = "https://www.agritech.tnau.ac.in/agriculture/agri_agrometeorology_temp.html"


@dataclass(frozen=True)
class CropReference:
    region: str
    season: str
    planting_months: tuple[int, ...] | None
    temperature: str
    soils: str
    ph_range: tuple[float, float] | None
    drainage: bool | None
    water: str
    limitation: str
    sources: tuple[tuple[str, str], ...]


CATALOG = {
    "rice": CropReference(
        "Tamil Nadu", "Kuruvai and other local windows by district and variety.", None,
        "Rice is warm-season. Temperature affects growth and nutrient uptake, and cold-sensitive varieties have narrower windows.",
        "Check water retention in fine-textured lowland soils. Assess upland soils separately and interpret measured pH locally.", None, None,
        "Assess effective rain and water availability for the planned establishment method. Flooded paddy also has seepage and percolation losses.",
        "The catalog does not assign one calendar, pH range, or drainage requirement across lowland and upland systems.",
        (("TNAU rice establishment", "https://agritech.tnau.ac.in/agriculture/agri_cereals_rice2.html"),
         ("TNAU rice varieties and seasonal limitations", "https://agritech.tnau.ac.in/agriculture/agri_cereals_rice5.html"),
         ("TNAU crop temperature", TNAU_TEMPERATURE),
         ("TNAU paddy field preparation", "https://www.agritech.tnau.ac.in/expert_system/paddy/cultivationpractices1.html"),
         ("FAO crop water needs", FAO_WATER)),
    ),
    "wheat": CropReference(
        "Punjab", "Rabi. Sowing dates vary with variety, rotation and field moisture.", None,
        "Wheat favors cool growth conditions. Heat can shorten grain filling.",
        "Well-structured loam and clay loam with moderate water holding capacity are preferred. Check drainage.",
        (6.5, 7.5), True,
        "Review available moisture and local irrigation guidance for critical stages, including crown-root initiation.",
        "The pH band is an ideal reference range. Sowing dates and irrigation depend on local conditions and cultivar.",
        (("Punjab Agricultural University wheat practices", "https://pau.edu/content/ccil/pf/10.pdf#page=6"),
         ("MANAGE wheat soil and production guidance", "https://www.manage.gov.in/publications/eBooks/Revised%20DAESI%20Study%20Material.pdf#page=85"),
         ("FAO wheat and heat stress", "https://www.fao.org/4/x8234e/x8234e08.htm"),
         ("FAO/IIASA GAEZ wheat profile for regional context", "https://s3.eu-west-1.amazonaws.com/data.gaezdev.aws.fao.org/crop_profiles/GAEZ_Crop_profile_wheat.pdf"),
         ("ICAR rabi wheat guidance", "https://www.icar.gov.in/sites/default/files/2022-09/Rabi-Agro-Advisory-2021-22_0.pdf#page=183")),
    ),
    "maize": CropReference(
        "Tamil Nadu", "Multiple rainfed and irrigated windows by district.", None,
        "Maize is a warm-season crop. Temperature and moisture stress matter at flowering.",
        "Check seedbed and root-zone drainage. Red loamy and black soils occur in reviewed Tamil Nadu maize districts. Interpret pH locally.", None, True,
        "Check field moisture around tasseling and silking. Effective rain, irrigation and drainage affect the water balance.",
        "Season varies among districts and production systems. The drainage check is only one factor.",
        (("TNAU maize seasons", "https://agritech.tnau.ac.in/agriculture/millets_maize_season.html"),
         ("TNAU maize production", TNAU_GUIDE + "#page=115"),
         ("Tamil Nadu Agricultural University journal, Tamil Nadu maize districts", "https://www.masujournal.org/view_journal.php?id=696"),
         ("ICAR maize guidance", "https://icar.gov.in/sites/default/files/2025-10/ICAR-En-Kharif-Agro-Advisories-for-Farmers-2025.pdf#page=272"),
         ("TNAU maize irrigation guidance", "https://www.agritech.tnau.ac.in/agriculture/agri_irrigationmgt_maize.html")),
    ),
    "mustard": CropReference(
        "Haryana", "Rabi Indian mustard. The cited calendar lists October for this crop and state.", (10,),
        "Winter thermal conditions matter. Both frost and unusually warm sowing or harvest conditions occur across mustard zones.",
        "Well-drained sandy loam is a reference soil. Confirm local interpretation of pH and cultivar response.", None, True,
        "Check stored moisture and effective seasonal rainfall. Flowering water stress merits local assessment.",
        "The calendar applies to Indian mustard in Haryana. Other Brassica crops and districts may differ.",
        (("Crop sowing calendar, Haryana mustard", "https://agritech.tnau.ac.in/govt_schemes_services/finalOP-Ncip.pdf#page=81"),
         ("ICAR–DRMR mustard growing zones", "https://www.drmr.res.in/pub/DRMR-ARE-2012.pdf#page=30"),
         ("Indian mustard agronomy review", "https://doi.org/10.1155/2012/408284"),
         ("ICAR journal study, mustard moisture in Haryana", "https://epubs.icar.org.in/index.php/IJAgS/article/view/123417")),
    ),
    "potato": CropReference(
        "Tamil Nadu plains", "October to November in the plains. Hill schedules are separate.", (10, 11),
        "Potato prefers cool growing weather.",
        "Friable, porous, well-drained soil is preferred. The university guide gives an optimum pH band for this reference.",
        (4.8, 5.4), True,
        "Check effective rain and irrigation availability for root-zone moisture. Maintain drainage to avoid saturation.",
        "The plains screening calendar does not cover hill schedules. The pH band indicates a reference preference.",
        (("TNAU potato soil, climate and seasons", "https://agritech.tnau.ac.in/horticulture/horti_vegetables_potato.html"),
         ("ICAR–CPRI potato growing conditions", "https://www.icar.gov.in/sites/default/files/2022-06/IH-November-December-2019.pdf#page=77")),
    ),
    "cotton": CropReference(
        "Tamil Nadu", "Winter irrigated, winter rainfed, summer irrigated and rice-fallow windows by district.", None,
        "Cotton prefers warm conditions. Temperature needs differ between establishment, vegetative growth and fruiting.",
        "Cotton is grown in black soils and several loam textures. Check rooting depth and drainage, and interpret measured pH locally.", None, None,
        "Effective rain and irrigation depend on the season. Heavy rainfall or irrigation during fruiting can increase boll shedding.",
        "No state-wide month, pH or drainage threshold is used for the multiple listed systems.",
        (("TNAU cotton season and district guide", "https://www.agritech.tnau.ac.in/agriculture/agri_seasonandvarieties_cotton.html"),
         ("TNAU cotton production guide", TNAU_GUIDE + "#page=264"),
         ("ICAR–CICR cotton soils by growing zone", "https://cicr.org.in/wp-content/uploads/aiccip_tech_bull.pdf#page=12"),
         ("FAO crop water needs", FAO_WATER)),
    ),
    "sugarcane": CropReference(
        "Tamil Nadu", "Main season December to May. Some districts have additional planting windows.", (12, 1, 2, 3, 4, 5),
        "Sugarcane needs warm growing conditions. Germination and ripening respond differently to temperature.",
        "Deep loam or clay loam with good drainage is preferred. Confirm the pH band with a local soil test.", (6.5, 7.5), True,
        "Check water availability over the long growing cycle. Crop water needs depend on weather, growth stage and irrigation efficiency.",
        "Only the main-season planting window is screened. An additional district window needs separate confirmation.",
        (("TNAU sugarcane climate and soils", "https://agritech.tnau.ac.in/expert_system/sugar/botany%26climate.html"),
         ("TNAU sugarcane season guide", "https://agritech.tnau.ac.in/agriculture/sugarcrops_sugarcane.html"),
         ("National Food Security Mission sugarcane soil guidance", "https://www.nfsm.gov.in/BriefNote/BN_Sugarcane.pdf#page=4"),
         ("FAO crop water needs", FAO_WATER)),
    ),
}

Status = Literal["within_reference", "outside_reference", "missing_input", "not_assessed"]


@dataclass(frozen=True)
class Factor:
    name: str
    status: Status
    reason: str


@dataclass(frozen=True)
class SuitabilityScreen:
    crop: str
    reference: CropReference
    factors: tuple[Factor, ...]
    reference_version: str = REFERENCE_VERSION


def _factor(name, value, expected, applicable, detail):
    if expected is None:
        return Factor(name, "not_assessed", "This reference provides no comparable rule for the factor.")
    if value is None:
        return Factor(name, "missing_input", f"Provide a field value. {detail}")
    if not applicable:
        return Factor(name, "not_assessed", "The local reference needs a matching region.")
    return Factor(name, "within_reference" if expected(value) else "outside_reference", detail)


def screen(crop: str, *, region: str | None = None, planting_month: int | None = None,
           soil_ph: float | None = None, well_drained: bool | None = None) -> SuitabilityScreen:
    """Assess only locally comparable factors. Each factor carries its own reason."""
    if crop not in CATALOG:
        raise ValueError("There is no reviewed reference for this crop.")
    if region is not None and not isinstance(region, str):
        raise ValueError("Region must be a name.")
    if planting_month is not None and (type(planting_month) is not int or not 1 <= planting_month <= 12):
        raise ValueError("Planting month must be an integer from 1 to 12.")
    if soil_ph is not None and (isinstance(soil_ph, bool) or not isinstance(soil_ph, Real) or not 0 <= soil_ph <= 14 or not isfinite(soil_ph)):
        raise ValueError("Soil pH must be a finite measured number from 0 to 14.")
    if well_drained is not None and not isinstance(well_drained, bool):
        raise ValueError("Drainage must describe an explicit field observation.")
    reference = CATALOG[crop]
    scope = " ".join(region.casefold().split()) if region is not None else None
    applicable = scope == reference.region.casefold()
    factors = (
        _factor("region", scope or None, lambda place: place == reference.region.casefold(), True,
                f"Reviewed regional scope is {reference.region}."),
        _factor("planting_month", planting_month, reference.planting_months.__contains__ if reference.planting_months else None,
                applicable, reference.season),
        _factor("soil_ph", soil_ph, (lambda value: reference.ph_range[0] <= value <= reference.ph_range[1]) if reference.ph_range else None,
                applicable, f"Reference pH band is {reference.ph_range}." if reference.ph_range else reference.soils),
        _factor("drainage", well_drained, (lambda value: value is reference.drainage) if reference.drainage is not None else None,
                applicable, reference.soils),
    )
    return SuitabilityScreen(crop, reference, factors)
