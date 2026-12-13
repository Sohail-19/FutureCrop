from dataclasses import dataclass

from .advisory_schemas import Category, Metric as M, RuleSource, ScreeningThreshold, Suitability as S


@dataclass(frozen=True)
class Decision:
    status: S
    recommendation: str
    explanation: str
    thresholds: tuple[ScreeningThreshold, ...] = ()


@dataclass(frozen=True)
class Rule:
    category: Category
    id: str
    version: int
    hours: int
    required: tuple[M, ...]
    optional: tuple[M, ...]
    sources: tuple[RuleSource, ...]
    limitations: tuple[str, ...]
    decisions: tuple[Decision, ...]
    clear: Decision


def above(metric: M, value: float) -> ScreeningThreshold:
    return ScreeningThreshold(metric=metric, comparison="gt", value=value)


def at_least(metric: M, value: float) -> ScreeningThreshold:
    return ScreeningThreshold(metric=metric, comparison="gte", value=value)


def at_most(metric: M, value: float) -> ScreeningThreshold:
    return ScreeningThreshold(metric=metric, comparison="lte", value=value)


FAO_ET0 = RuleSource(title="FAO 56 · Reference and crop evapotranspiration", url="https://www.fao.org/4/x0490e/x0490e00.htm")
FAO_WATER = RuleSource(title="FAO · Effective rainfall and irrigation water needs", url="https://www.fao.org/4/S2022E/s2022e08.htm")
IMD_RAIN = RuleSource(title="IMD · Agricultural precautions during heavy rain", url="https://mausam.imd.gov.in/backend/assets/aiwfb_pdf/393887b2dbc6139ae6118600940deb26.pdf#page=14")
IMD_HARVEST = RuleSource(title="IMD · Harvesting mature crops in clear weather", url="https://mausam.imd.gov.in/backend/assets/aiwfb_pdf/4c0c6c82964a3976471c9020cd8af856.pdf#page=16")
ICAR_SOW = RuleSource(title="ICAR · Kharif guidance on root-zone moisture for sowing", url="https://icar.gov.in/sites/default/files/Circulars/ICAR-En-Kharif-Agro-Advisories-for-Farmers-2025.pdf#page=126")
TNAU_SOIL = RuleSource(title="TNAU · Soil temperature and crop germination", url="https://agritech.tnau.ac.in/agriculture/agri_agrometeorology_microclimate.html")
TNAU_SPRAY = RuleSource(title="TNAU · Pesticide label and weather precautions", url="https://agritech.tnau.ac.in/crop_protection/crop_prot_pesticides_safe%20use%20of%20pesticides.html")
FAO_SPRAY = RuleSource(title="FAO · Ground spraying, drift and rainfastness", url="https://www.fao.org/fileadmin/templates/agphome/documents/Pests_Pesticides/Code/Old_guidelines/Ground_application.pdf#page=30")
FAO_NUTRIENTS = RuleSource(title="FAO · Fertilizer runoff and leaching", url="https://www.fao.org/4/W2598e/W2598E06.htm")

# Numeric cutoffs below are FutureCrop screening thresholds. The sources establish which
# conditions matter and why, with their own crop, place and field-specific context.
RULES = (
    Rule(
        Category.IRRIGATION, "weather.irrigation", 1, 24,
        (M.RAIN, M.RAIN_CHANCE, M.ET0, M.AIR_HIGH), (M.SOIL_MOISTURE,), (FAO_ET0, FAO_WATER, IMD_RAIN),
        ("Check root-zone moisture, crop stage, drainage and irrigation efficiency at the field.",
         "The soil moisture estimate is for the top 1 cm. Reference ET₀ is for a well-watered reference surface."),
        (
            Decision(S.CAUTION, "Consider postponing a routine irrigation after checking field moisture.",
                     "The forecast amount and peak hourly chance both cross the rain screen. Only part of the expected rain may reach the root zone.",
                     (at_least(M.RAIN, 5), at_least(M.RAIN_CHANCE, 50))),
            Decision(S.CAUTION, "Recheck the rain forecast and inspect soil before deciding on irrigation.",
                     "The peak hourly rain chance is elevated even though the forecast total may be small.",
                     (at_least(M.RAIN_CHANCE, 50),)),
            Decision(S.CAUTION, "Inspect root-zone moisture before the next scheduled irrigation.",
                     "The modeled total shows rain, but the peak hourly probability is below the rain screen.",
                     (at_least(M.RAIN, 5),)),
            Decision(S.CAUTION, "Review irrigation needs and check the root zone.",
                     "The reference evapotranspiration crosses the screening threshold over this period.",
                     (at_least(M.ET0, 4),)),
            Decision(S.CAUTION, "Check field moisture during the warmer hours.",
                     "The maximum air temperature crosses the heat screen. Field water needs depend on the crop and soil.",
                     (at_least(M.AIR_HIGH, 35),)),
        ),
        Decision(S.FAVORABLE, "Check field moisture before keeping your usual irrigation schedule.",
                 "Forecast rain, heat and reference evapotranspiration are below the screening thresholds."),
    ),
    Rule(
        Category.SOWING, "weather.sowing", 1, 24,
        (M.RAIN, M.RAIN_CHANCE, M.AIR_LOW, M.AIR_HIGH, M.SOIL_LOW, M.SOIL_HIGH), (), (ICAR_SOW, TNAU_SOIL, IMD_RAIN),
        ("Confirm the crop, variety, season, seed-depth temperature and seedbed moisture.",
         "Soil temperature is modeled at the surface. Seed depth can differ substantially."),
        (
            Decision(S.UNFAVORABLE, "Wait to assess seedbed workability after the forecast rain.",
                     "The rain total crosses the screening threshold for a potentially wet seedbed.", (at_least(M.RAIN, 15),)),
            Decision(S.CAUTION, "Check seedbed conditions before choosing a sowing time.",
                     "The peak hourly rain chance crosses the screening threshold.", (at_least(M.RAIN_CHANCE, 60),)),
            Decision(S.CAUTION, "Check the crop’s germination requirements and field temperature.",
                     "The modeled soil surface reaches the cold screening threshold.", (at_most(M.SOIL_LOW, 5),)),
            Decision(S.CAUTION, "Check the crop’s germination requirements and field temperature.",
                     "The modeled soil surface reaches the heat screening threshold.", (at_least(M.SOIL_HIGH, 35),)),
            Decision(S.CAUTION, "Check the crop’s temperature requirements before sowing.",
                     "Air temperature reaches the cold screening threshold.", (at_most(M.AIR_LOW, 5),)),
            Decision(S.CAUTION, "Check the crop’s temperature requirements before sowing.",
                     "Air temperature reaches the heat screening threshold.", (at_least(M.AIR_HIGH, 35),)),
        ),
        Decision(S.FAVORABLE, "Inspect the seedbed for a possible weather opportunity.",
                 "Rain and temperature stay within the general weather screen for this period."),
    ),
    Rule(
        Category.HARVESTING, "weather.harvesting", 1, 3,
        (M.RAIN, M.RAIN_CHANCE, M.HUMIDITY_HIGH, M.WIND_HIGH), (), (IMD_HARVEST,),
        ("Confirm crop maturity, surface moisture, field access, daylight and drying or storage capacity.",
         "The humidity screen flags slower drying. It does not measure crop or grain moisture."),
        (
            Decision(S.UNFAVORABLE, "Look for a dry period for harvesting mature crops.",
                     "Precipitation is forecast in this period.", (above(M.RAIN, 0),)),
            Decision(S.UNFAVORABLE, "Check field access and wait for lower wind.",
                     "Sustained wind reaches the high-wind screen for field operations.", (at_least(M.WIND_HIGH, 35),)),
            Decision(S.CAUTION, "Recheck the chance of rain and field conditions.",
                     "The total is dry in the forecast, but the peak hourly rain chance remains elevated.", (at_least(M.RAIN_CHANCE, 40),)),
            Decision(S.CAUTION, "Check crop surface moisture and plan for drying.",
                     "Peak humidity reaches the drying screen.", (at_least(M.HUMIDITY_HIGH, 85),)),
            Decision(S.CAUTION, "Check wind at the field before planning the harvest.",
                     "Sustained wind reaches the caution screen for field operations.", (at_least(M.WIND_HIGH, 25),)),
        ),
        Decision(S.FAVORABLE, "Check crop maturity and field access for this dry window.",
                 "The forecast window is dry, with peak rain chance, humidity and wind below their screening thresholds."),
    ),
    Rule(
        Category.SPRAYING, "weather.pesticide_spraying", 1, 3,
        (M.RAIN, M.RAIN_CHANCE, M.WIND_LOW, M.WIND_HIGH, M.GUST, M.AIR_HIGH, M.HUMIDITY_LOW), (), (TNAU_SPRAY, FAO_SPRAY),
        ("Check the product label, local rules, near-field wind direction, inversions, sensitive areas and expert guidance.",
         "Grid wind and humidity are estimates. Label-specific wind, drift and rainfastness limits are unavailable."),
        (
            Decision(S.UNFAVORABLE, "Avoid planning a spray around this forecast window.",
                     "Precipitation is forecast. Check the label’s required rain-free interval.", (above(M.RAIN, 0),)),
            Decision(S.UNFAVORABLE, "Look for lower winds before checking label restrictions.",
                     "Peak gusts reach the drift screening threshold.", (at_least(M.GUST, 20),)),
            Decision(S.UNFAVORABLE, "Look for lower winds before checking label restrictions.",
                     "Sustained wind reaches the drift screening threshold.", (at_least(M.WIND_HIGH, 15),)),
            Decision(S.CAUTION, "Check for calm conditions and temperature inversions at the field.",
                     "The lowest sustained wind crosses the calm-air screen. Calm weather can still carry drift risk.", (at_most(M.WIND_LOW, 3),)),
            Decision(S.CAUTION, "Recheck rain timing and the product’s rainfastness requirements.",
                     "The peak hourly rain chance crosses the screening threshold.", (at_least(M.RAIN_CHANCE, 30),)),
            Decision(S.CAUTION, "Check heat and humidity against label limits.",
                     "The maximum air temperature crosses the heat screen.", (at_least(M.AIR_HIGH, 30),)),
            Decision(S.CAUTION, "Check heat and humidity against label limits.",
                     "Low forecast humidity may increase droplet evaporation.", (at_most(M.HUMIDITY_LOW, 40),)),
        ),
        Decision(S.CAUTION, "This window warrants a field check against the product label.",
                 "The modeled weather passes the general screen. Local measurements and label limits are needed to assess spraying suitability."),
    ),
    Rule(
        Category.FERTILIZER, "weather.fertilizer", 1, 24,
        (M.RAIN, M.RAIN_PEAK, M.RAIN_CHANCE, M.WIND_HIGH, M.AIR_HIGH), (M.SOIL_MOISTURE,), (IMD_RAIN, FAO_NUTRIENTS),
        ("Assess crop nutrient need, soil tests, field moisture and drainage, slope and application method.",
         "The soil moisture estimate is for the top 1 cm. Wind matters particularly for foliar or light materials."),
        (
            Decision(S.UNFAVORABLE, "Review timing after the forecast rain and inspect field drainage.",
                     "The forecast peak hourly rain crosses the runoff and leaching screen.", (at_least(M.RAIN_PEAK, 8),)),
            Decision(S.UNFAVORABLE, "Review timing after the forecast rain and inspect field drainage.",
                     "The forecast total crosses the runoff and leaching screen.", (at_least(M.RAIN, 15),)),
            Decision(S.CAUTION, "Recheck rainfall timing and inspect ground conditions.",
                     "Forecast rain reaches the caution screen.", (at_least(M.RAIN, 5),)),
            Decision(S.CAUTION, "Check wind at the field and the intended application method.",
                     "Sustained wind crosses the application screen.", (at_least(M.WIND_HIGH, 20),)),
            Decision(S.CAUTION, "Check product guidance and field moisture in warm conditions.",
                     "Air temperature crosses the heat screen.", (at_least(M.AIR_HIGH, 35),)),
            Decision(S.CAUTION, "Recheck the forecast before choosing an application time.",
                     "The peak hourly rain chance crosses the screening threshold.", (at_least(M.RAIN_CHANCE, 50),)),
        ),
        Decision(S.FAVORABLE, "Check soil and crop requirements for a possible weather window.",
                 "Rain, wind and heat are below the application screening thresholds for this period."),
    ),
)
