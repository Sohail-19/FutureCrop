"""Source-backed field checks, independent of the crop benchmark model."""

from dataclasses import dataclass

REFERENCE_VERSION = "india-crop-reference-v2"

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
    soil_types: tuple[str, ...] = ()
    growing_season: str | None = None
    vegetative_daily_mean_c: tuple[float, float] | None = None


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
        soil_types=("loamy", "clay_loam"), growing_season="rabi",
    ),
    "maize": CropReference(
        "Tamil Nadu", "Multiple rainfed and irrigated windows by district.", None,
        "Maize is a warm-season crop. Temperature and moisture stress matter at flowering.",
        "The reference prefers well-drained loam, silt loam or silty clay loam. Interpret pH with the local soil report.", None, True,
        "Check field moisture around tasseling and silking. Effective rain, irrigation and drainage affect the water balance.",
        "Season varies among districts and production systems. The drainage check is only one factor.",
        (("TNAU maize seasons", "https://agritech.tnau.ac.in/agriculture/millets_maize_season.html"),
         ("TNAU maize production", TNAU_GUIDE + "#page=115"),
         ("Field Crop Kharif maize soil guidance", "https://hpbiodiversity.gov.in/Pdf/Field%20Crop%20Kharif.pdf#page=30"),
         ("Tamil Nadu Agricultural University journal, Tamil Nadu maize districts", "https://www.masujournal.org/view_journal.php?id=696"),
         ("ICAR maize guidance", "https://icar.gov.in/sites/default/files/2025-10/ICAR-En-Kharif-Agro-Advisories-for-Farmers-2025.pdf#page=272"),
         ("TNAU maize irrigation guidance", "https://www.agritech.tnau.ac.in/agriculture/agri_irrigationmgt_maize.html")),
        soil_types=("loamy", "silt_loam", "silty_clay_loam"),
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
        soil_types=("sandy_loam",), growing_season="rabi",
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
        "Cotton is grown in black soils and several loam textures. Check rooting depth and drainage, and interpret measured pH locally.", None, True,
        "Effective rain and irrigation depend on the season. Heavy rainfall or irrigation during fruiting can increase boll shedding.",
        "The soil and drainage checks are broad references. Planting months vary by district and system. There is no scored pH band.",
        (("TNAU cotton season and district guide", "https://www.agritech.tnau.ac.in/agriculture/agri_seasonandvarieties_cotton.html"),
         ("TNAU cotton production guide", TNAU_GUIDE + "#page=264"),
         ("ICAR–CICR cotton soils by growing zone", "https://cicr.org.in/wp-content/uploads/aiccip_tech_bull.pdf#page=12"),
         ("Government of India cotton status paper", "https://www.nfsm.gov.in/StatusPaper/Cotton2016.pdf#page=159"),
         ("TNAU Madurai contingency plan, cotton drainage", "https://agritech.tnau.ac.in/ta/district_contigency_plan/pdf/TN21-MADURAI%20%2031.3.2011.pdf#page=17"),
         ("FAO crop water needs", FAO_WATER)),
        soil_types=("black", "loamy", "sandy_loam", "clay_loam"), vegetative_daily_mean_c=(21, 27),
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
        soil_types=("loamy", "clay_loam"),
    ),
}
