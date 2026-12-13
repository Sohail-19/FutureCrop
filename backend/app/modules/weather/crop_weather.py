from dataclasses import dataclass
from math import fsum
from zoneinfo import ZoneInfo

from ...core.messages import join_messages, message
from .advisories import candidate_windows, window_period
from .advisory_rules import FAO_WATER, IMD_HARVEST, IMD_RAIN
from .advisory_schemas import RuleSource
from .intelligence_schemas import CropGuidance, CropOption, CropStage, DiseaseIndicator, WeatherReading
from .schemas import HourlyConditions

TNAU_CRITICAL = RuleSource(title=message("tnau_critical_moisture_stages", "TNAU · Critical moisture stages"), url="https://www.agritech.tnau.ac.in/agriculture/agri_irrigationmgt_criticalstage.html")
TNAU_MOISTURE = RuleSource(title=message("tnau_crop_response_to_moisture_stress", "TNAU · Crop response to moisture stress"), url="https://agritech.tnau.ac.in/agriculture/agri_drought_effect_on_crops.html")
RICE_WATER = RuleSource(title=message("tnau_paddy_water_management_by_stage", "TNAU · Paddy water management by stage"), url="https://www.agritech.tnau.ac.in/expert_system/paddy/cultivationpractices3.html")
WHEAT_HEAT = RuleSource(title=message("fao_wheat_heat_stress_at_flowering_and", "FAO · Wheat heat stress at flowering and grain filling"), url="https://www.fao.org/4/x8234e/x8234e08.htm")
MAIZE_WATER = RuleSource(title=message("icar_maize_establishment_and_critical_moisture_stages", "ICAR · Maize establishment and critical moisture stages"), url="https://icar.gov.in/sites/default/files/2025-10/ICAR-En-Kharif-Agro-Advisories-for-Farmers-2025.pdf#page=272")
MUSTARD_WATER = RuleSource(title=message("icar_journal_mustard_moisture_management_at_flowering", "ICAR journal · Mustard moisture management at flowering"), url="https://epubs.icar.org.in/index.php/IJAgS/article/view/123417")
POTATO_CPRI = RuleSource(title=message("icar_cpri_potato_growing_conditions", "ICAR–CPRI · Potato growing conditions"), url="https://www.icar.gov.in/sites/default/files/2022-06/IH-November-December-2019.pdf#page=77")
POTATO_SCOUTING = RuleSource(title=message("tnau_potato_field_scouting_in_damp_weather", "TNAU · Potato field scouting in damp weather"), url="https://agritech.tnau.ac.in/crop_protection/crop_pdf/potato.pdf#page=8")
POTATO_LOCAL_MODEL = RuleSource(title=message("icar_region_specific_potato_late_blight_forecasting", "ICAR · Region-specific potato late blight forecasting"), url="https://epubs.icar.org.in/index.php/PotatoJ/article/view/45813")
SUGARCANE_WATER = RuleSource(title=message("tnau_sugarcane_water_and_drainage_management", "TNAU · Sugarcane water and drainage management"), url="https://agritech.tnau.ac.in/expert_system/sugar/irrigationmanagement.html")


@dataclass(frozen=True)
class StageRule:
    label: str
    guidance: str
    sources: tuple[RuleSource, ...]


_CROPS = {
    "rice": (message("crop_rice", "Rice"), {
        "flowering": StageRule(message("flowering", "Flowering"), message("check_water_availability_during_flowering_inspect_the", "Check water availability during flowering. Inspect the field before changing irrigation or drainage."), (RICE_WATER,)),
        "maturity": StageRule(message("maturity", "Maturity"), message("confirm_grain_maturity_and_field_access_check", "Confirm grain maturity and field access. Check drainage and choose a dry harvest period."), (RICE_WATER, IMD_HARVEST)),
    }),
    "wheat": (message("crop_wheat", "Wheat"), {
        "crown-root-initiation": StageRule(message("crown_root_initiation", "Crown root initiation"), message("check_soil_moisture_around_the_roots_this", "Check soil moisture around the roots. This stage is sensitive to a moisture shortage."), (TNAU_CRITICAL,)),
        "grain-filling": StageRule(message("grain_filling", "Grain filling"), message("watch_for_hot_afternoons_and_check_soil", "Watch for hot afternoons and check soil moisture. Heat during grain filling can shorten this stage."), (WHEAT_HEAT, TNAU_CRITICAL)),
    }),
    "maize": (message("crop_maize", "Maize"), {
        "establishment": StageRule(message("establishment", "Establishment"), message("check_seedbed_moisture_and_drainage_before_field", "Check seedbed moisture and drainage before field operations. Avoid working wet soil."), (MAIZE_WATER,)),
        "tasseling-silking": StageRule(message("tasseling_and_silking", "Tasseling and silking"), message("check_for_moisture_stress_at_flowering_and", "Check for moisture stress at flowering and clear field drainage before forecast rain."), (MAIZE_WATER, TNAU_CRITICAL)),
    }),
    "mustard": (message("crop_mustard", "Mustard"), {
        "flowering": StageRule(message("flowering", "Flowering"), message("check_whether_the_root_zone_has_enough", "Check whether the root zone has enough moisture during flowering, taking recent effective rain into account."), (MUSTARD_WATER,)),
    }),
    "potato": (message("crop_potato", "Potato"), {
        "tuber-initiation": StageRule(message("tuber_initiation", "Tuber initiation"), message("check_warm_nights_and_seedbed_moisture_with", "Check warm nights and seedbed moisture with local guidance. Tuber initiation is sensitive to warm nights."), (POTATO_CPRI,)),
        "tuber-bulking": StageRule(message("tuber_bulking", "Tuber bulking"), message("inspect_ridges_field_drainage_and_soil_moisture", "Inspect ridges, field drainage and soil moisture. Check foliage during damp weather."), (POTATO_CPRI, POTATO_SCOUTING)),
    }),
    "cotton": (message("crop_cotton", "Cotton"), {
        "square-boll-formation": StageRule(message("square_and_boll_formation", "Square and boll formation"), message("check_root_zone_moisture_and_drainage_around", "Check root-zone moisture and drainage around square and boll formation before changing irrigation."), (TNAU_MOISTURE,)),
    }),
    "sugarcane": (message("crop_sugarcane", "Sugarcane"), {
        "cane-formation": StageRule(message("cane_formation", "Cane formation"), message("check_root_zone_moisture_during_cane_formation", "Check root-zone moisture during cane formation and keep field drainage clear ahead of rain."), (SUGARCANE_WATER, TNAU_MOISTURE)),
    }),
}
CROP_CATALOG = tuple(CropOption(
    id=crop, label=label, stages=tuple(CropStage(id=key, label=rule.label) for key, rule in stages.items()),
) for crop, (label, stages) in _CROPS.items())


def crop_guidance(crop: str | None, stage: str | None, hours: tuple[HourlyConditions, ...], zone: ZoneInfo) -> CropGuidance:
    rule = _CROPS[crop][1].get(stage) if crop in _CROPS and stage else None
    window = next(candidate_windows(hours, 24), ())
    rain = [row.precipitation_mm for row in window if row.precipitation_mm is not None]
    temperatures = [row.temperature_c for row in window if row.temperature_c is not None]
    soil = [row.soil_moisture_0_to_1cm_m3_m3 for row in window if row.soil_moisture_0_to_1cm_m3_m3 is not None]
    readings = []
    missing = []
    if len(rain) == 24:
        readings.append(WeatherReading(label=message("24_hour_forecast_precipitation", "24-hour forecast precipitation"), value=fsum(rain), unit="mm"))
    else:
        missing.append(message("complete_24_hour_precipitation", "Complete 24-hour precipitation"))
    if len(temperatures) == 24:
        readings.extend((
            WeatherReading(label=message("lowest_air_temperature", "Lowest air temperature"), value=min(temperatures), unit="°C"),
            WeatherReading(label=message("highest_air_temperature", "Highest air temperature"), value=max(temperatures), unit="°C"),
        ))
    else:
        missing.append(message("complete_24_hour_air_temperature", "Complete 24-hour air temperature"))
    if len(soil) == 24:
        readings.append(WeatherReading(label=message("lowest_modeled_soil_moisture_0_1_cm", "Lowest modeled soil moisture (0–1 cm)"), value=min(soil), unit="m³/m³"))
    else:
        missing.append(message("modeled_shallow_soil_moisture", "Modeled shallow soil moisture"))

    if len(rain) == 24 and fsum(rain) >= 5:
        context = message("the_24_hour_precipitation_total_reaches_the", "The 24-hour precipitation total reaches the general 5 mm review screen. Check drainage and actual field moisture.")
    elif len(temperatures) == 24 and (max(temperatures) >= 35 or min(temperatures) <= 5):
        context = message("the_forecast_reaches_the_general_temperature_review", "The forecast reaches the general temperature review screen. Confirm field conditions and crop-specific guidance.")
    elif len(rain) == 24 and len(temperatures) == 24:
        context = message("review_the_forecast_temperature_range_and_field", "Review the forecast temperature range and field moisture before deciding when to work.")
    else:
        context = message("the_available_forecast_does_not_give_complete", "The available forecast does not give complete 24-hour rain and temperature evidence.")

    if rule is None:
        title = message("general_crop_weather_guidance", "General crop-weather guidance")
        reason = message("no_reviewed_crop_rule_is_available_for", "No reviewed crop rule is available for this selection.") if crop not in _CROPS else message("select_a_listed_growth_stage_for_crop", "Select a listed growth stage for crop-specific guidance.")
        recommendation = message("check_soil_moisture_recent_rain_and_local", "Check soil moisture, recent rain and local crop guidance before scheduling field work.")
        status = "general_weather"
    else:
        title = join_messages(_CROPS[crop][0], message("stage_separator", "·"), rule.label)
        reason = ""
        recommendation = rule.guidance
        status = "stage_guidance" if len(rain) == len(temperatures) == 24 else "insufficient_data"

    return CropGuidance(
        crop=crop, stage=stage, title=title, status=status, recommendation=recommendation,
        explanation=join_messages(reason, context), evidence=tuple(readings),
        period=window_period(window, zone) if window else None, missing_inputs=tuple(missing),
        limitations=(message("confirm_crop_stage_variety_local_season_soil", "Confirm crop stage, variety, local season, soil and field water status."),
                     message("the_gridded_soil_reading_is_a_shallow", "The gridded soil reading is a shallow estimate. It cannot describe root-zone moisture.")),
        rule_id=f"weather.crop.{crop}.{stage}" if rule else "weather.crop.general",
        sources=(*rule.sources, IMD_RAIN) if rule else (FAO_WATER, IMD_RAIN),
    )


def potato_disease(stage: str | None, hours: tuple[HourlyConditions, ...], zone: ZoneInfo) -> DiseaseIndicator:
    # A scouting prompt based on forecast damp conditions, separate from any regional disease model.
    reviewed = best = ()
    for window in candidate_windows(hours, 6):
        if any(row.precipitation_mm is None or row.relative_humidity_percent is None or row.temperature_c is None for row in window):
            continue
        if not reviewed:
            reviewed = window
        if all(row.relative_humidity_percent >= 85 and 10 <= row.temperature_c <= 25 for row in window) and any(
            row.precipitation_mm > 0 for row in window
        ):
            best = window
            break

    missing = []
    if not reviewed or (not best and (len(hours) < 6 or any(
        row.precipitation_mm is None or row.relative_humidity_percent is None or row.temperature_c is None for row in hours
    ))):
        missing.append(message("complete_hourly_precipitation_temperature_and_humidity_coverage", "Complete hourly precipitation, temperature and humidity coverage"))
    if stage not in _CROPS["potato"][1]:
        missing.append(message("a_listed_standing_potato_growth_stage", "A listed standing potato growth stage"))

    selected = best or reviewed
    readings = () if not selected else (
        WeatherReading(label=message("hours_assessed", "Hours assessed"), value=6, unit="h"),
        WeatherReading(label=message("lowest_relative_humidity", "Lowest relative humidity"), value=min(row.relative_humidity_percent for row in selected), unit="%"),
        WeatherReading(label=message("lowest_air_temperature", "Lowest air temperature"), value=min(row.temperature_c for row in selected), unit="°C"),
        WeatherReading(label=message("highest_air_temperature", "Highest air temperature"), value=max(row.temperature_c for row in selected), unit="°C"),
        WeatherReading(label=message("total_forecast_precipitation", "Total forecast precipitation"), value=fsum(row.precipitation_mm for row in selected), unit="mm"),
    )
    if missing:
        status = "insufficient_data"
        explanation = message("the_short_range_weather_cue_needs_a", "The short-range weather cue needs a standing crop stage and a sufficiently complete forecast.")
    elif best:
        status = "conditions_conducive"
        explanation = message("this_forecast_period_crosses_futurecrop_s_cool", "This forecast period crosses FutureCrop’s cool, humid and rainy scouting screen.")
    else:
        status = "screen_not_met"
        explanation = message("the_available_forecast_did_not_meet_the", "The available forecast did not meet the short-range scouting screen. Continue routine field checks.")

    return DiseaseIndicator(
        title=message("potato_late_blight", "Potato late blight"), status=status,
        recommendation=message("inspect_foliage_when_field_access_is_safe", "Inspect foliage when field access is safe. Ask local agricultural extension to assess suspicious patches."),
        explanation=explanation, evidence=readings, period=window_period(selected, zone) if selected else None,
        missing_inputs=(*missing, message("measured_leaf_wetness_for_the_canopy", "Measured leaf wetness for the canopy"), message("longer_local_weather_records_for_regional_modeling", "Longer local weather records for regional modeling")),
        rule_id="weather.disease.potato_late_blight.scouting",
        limitations=(message("weather_can_prompt_scouting_disease_presence_requires", "Weather can prompt scouting. Disease presence requires field assessment."),
                     message("the_screen_uses_grid_humidity_and_rain", "The screen uses grid humidity and rain as damp-weather cues. Leaf wetness is unmeasured."),
                     message("regional_disease_models_need_longer_local_weather", "Regional disease models need longer local weather records and calibration.")),
        sources=(POTATO_SCOUTING, POTATO_LOCAL_MODEL),
    )
