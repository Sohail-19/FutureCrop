from dataclasses import dataclass

from ...core.messages import message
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


FAO_ET0 = RuleSource(title=message("fao_56_reference_and_crop_evapotranspiration", "FAO 56 · Reference and crop evapotranspiration"), url="https://www.fao.org/4/x0490e/x0490e00.htm")
FAO_WATER = RuleSource(title=message("fao_effective_rainfall_and_irrigation_water_needs", "FAO · Effective rainfall and irrigation water needs"), url="https://www.fao.org/4/S2022E/s2022e08.htm")
IMD_RAIN = RuleSource(title=message("imd_agricultural_precautions_during_heavy_rain", "IMD · Agricultural precautions during heavy rain"), url="https://mausam.imd.gov.in/backend/assets/aiwfb_pdf/393887b2dbc6139ae6118600940deb26.pdf#page=14")
IMD_HARVEST = RuleSource(title=message("imd_harvesting_mature_crops_in_clear_weather", "IMD · Harvesting mature crops in clear weather"), url="https://mausam.imd.gov.in/backend/assets/aiwfb_pdf/4c0c6c82964a3976471c9020cd8af856.pdf#page=16")
ICAR_SOW = RuleSource(title=message("icar_kharif_guidance_on_root_zone_moisture", "ICAR · Kharif guidance on root-zone moisture for sowing"), url="https://icar.gov.in/sites/default/files/Circulars/ICAR-En-Kharif-Agro-Advisories-for-Farmers-2025.pdf#page=126")
TNAU_SOIL = RuleSource(title=message("tnau_soil_temperature_and_crop_germination", "TNAU · Soil temperature and crop germination"), url="https://agritech.tnau.ac.in/agriculture/agri_agrometeorology_microclimate.html")
TNAU_SPRAY = RuleSource(title=message("tnau_pesticide_label_and_weather_precautions", "TNAU · Pesticide label and weather precautions"), url="https://agritech.tnau.ac.in/crop_protection/crop_prot_pesticides_safe%20use%20of%20pesticides.html")
FAO_SPRAY = RuleSource(title=message("fao_ground_spraying_drift_and_rainfastness", "FAO · Ground spraying, drift and rainfastness"), url="https://www.fao.org/fileadmin/templates/agphome/documents/Pests_Pesticides/Code/Old_guidelines/Ground_application.pdf#page=30")
FAO_NUTRIENTS = RuleSource(title=message("fao_fertilizer_runoff_and_leaching", "FAO · Fertilizer runoff and leaching"), url="https://www.fao.org/4/W2598e/W2598E06.htm")

# Numeric cutoffs below are FutureCrop screening thresholds. The sources establish which
# conditions matter and why, with their own crop, place and field-specific context.
RULES = (
    Rule(
        Category.IRRIGATION, "weather.irrigation", 1, 24,
        (M.RAIN, M.RAIN_CHANCE, M.ET0, M.AIR_HIGH), (M.SOIL_MOISTURE,), (FAO_ET0, FAO_WATER, IMD_RAIN),
        (message("check_root_zone_moisture_crop_stage_drainage", "Check root-zone moisture, crop stage, drainage and irrigation efficiency at the field."),
         message("the_soil_moisture_estimate_is_for_the", "The soil moisture estimate is for the top 1 cm. Reference ET₀ is for a well-watered reference surface.")),
        (
            Decision(S.CAUTION, message("consider_postponing_a_routine_irrigation_after_checking", "Consider postponing a routine irrigation after checking field moisture."),
                     message("the_forecast_amount_and_peak_hourly_chance", "The forecast amount and peak hourly chance both cross the rain screen. Only part of the expected rain may reach the root zone."),
                     (at_least(M.RAIN, 5), at_least(M.RAIN_CHANCE, 50))),
            Decision(S.CAUTION, message("recheck_the_rain_forecast_and_inspect_soil", "Recheck the rain forecast and inspect soil before deciding on irrigation."),
                     message("the_peak_hourly_rain_chance_is_elevated", "The peak hourly rain chance is elevated even though the forecast total may be small."),
                     (at_least(M.RAIN_CHANCE, 50),)),
            Decision(S.CAUTION, message("inspect_root_zone_moisture_before_the_next", "Inspect root-zone moisture before the next scheduled irrigation."),
                     message("the_modeled_total_shows_rain_but_the", "The modeled total shows rain, but the peak hourly probability is below the rain screen."),
                     (at_least(M.RAIN, 5),)),
            Decision(S.CAUTION, message("review_irrigation_needs_and_check_the_root", "Review irrigation needs and check the root zone."),
                     message("the_reference_evapotranspiration_crosses_the_screening_threshold", "The reference evapotranspiration crosses the screening threshold over this period."),
                     (at_least(M.ET0, 4),)),
            Decision(S.CAUTION, message("check_field_moisture_during_the_warmer_hours", "Check field moisture during the warmer hours."),
                     message("the_maximum_air_temperature_crosses_the_heat", "The maximum air temperature crosses the heat screen. Field water needs depend on the crop and soil."),
                     (at_least(M.AIR_HIGH, 35),)),
        ),
        Decision(S.FAVORABLE, message("check_field_moisture_before_keeping_your_usual", "Check field moisture before keeping your usual irrigation schedule."),
                 message("forecast_rain_heat_and_reference_evapotranspiration_are", "Forecast rain, heat and reference evapotranspiration are below the screening thresholds.")),
    ),
    Rule(
        Category.SOWING, "weather.sowing", 1, 24,
        (M.RAIN, M.RAIN_CHANCE, M.AIR_LOW, M.AIR_HIGH, M.SOIL_LOW, M.SOIL_HIGH), (), (ICAR_SOW, TNAU_SOIL, IMD_RAIN),
        (message("confirm_the_crop_variety_season_seed_depth", "Confirm the crop, variety, season, seed-depth temperature and seedbed moisture."),
         message("soil_temperature_is_modeled_at_the_surface", "Soil temperature is modeled at the surface. Seed depth can differ substantially.")),
        (
            Decision(S.UNFAVORABLE, message("wait_to_assess_seedbed_workability_after_the", "Wait to assess seedbed workability after the forecast rain."),
                     message("the_rain_total_crosses_the_screening_threshold", "The rain total crosses the screening threshold for a potentially wet seedbed."), (at_least(M.RAIN, 15),)),
            Decision(S.CAUTION, message("check_seedbed_conditions_before_choosing_a_sowing", "Check seedbed conditions before choosing a sowing time."),
                     message("the_peak_hourly_rain_chance_crosses_the", "The peak hourly rain chance crosses the screening threshold."), (at_least(M.RAIN_CHANCE, 60),)),
            Decision(S.CAUTION, message("check_the_crop_s_germination_requirements_and", "Check the crop’s germination requirements and field temperature."),
                     message("the_modeled_soil_surface_reaches_the_cold", "The modeled soil surface reaches the cold screening threshold."), (at_most(M.SOIL_LOW, 5),)),
            Decision(S.CAUTION, message("check_the_crop_s_germination_requirements_and", "Check the crop’s germination requirements and field temperature."),
                     message("the_modeled_soil_surface_reaches_the_heat", "The modeled soil surface reaches the heat screening threshold."), (at_least(M.SOIL_HIGH, 35),)),
            Decision(S.CAUTION, message("check_the_crop_s_temperature_requirements_before", "Check the crop’s temperature requirements before sowing."),
                     message("air_temperature_reaches_the_cold_screening_threshold", "Air temperature reaches the cold screening threshold."), (at_most(M.AIR_LOW, 5),)),
            Decision(S.CAUTION, message("check_the_crop_s_temperature_requirements_before", "Check the crop’s temperature requirements before sowing."),
                     message("air_temperature_reaches_the_heat_screening_threshold", "Air temperature reaches the heat screening threshold."), (at_least(M.AIR_HIGH, 35),)),
        ),
        Decision(S.FAVORABLE, message("inspect_the_seedbed_for_a_possible_weather", "Inspect the seedbed for a possible weather opportunity."),
                 message("rain_and_temperature_stay_within_the_general", "Rain and temperature stay within the general weather screen for this period.")),
    ),
    Rule(
        Category.HARVESTING, "weather.harvesting", 1, 3,
        (M.RAIN, M.RAIN_CHANCE, M.HUMIDITY_HIGH, M.WIND_HIGH), (), (IMD_HARVEST,),
        (message("confirm_crop_maturity_surface_moisture_field_access", "Confirm crop maturity, surface moisture, field access, daylight and drying or storage capacity."),
         message("the_humidity_screen_flags_slower_drying_it", "The humidity screen flags slower drying. It does not measure crop or grain moisture.")),
        (
            Decision(S.UNFAVORABLE, message("look_for_a_dry_period_for_harvesting", "Look for a dry period for harvesting mature crops."),
                     message("precipitation_is_forecast_in_this_period", "Precipitation is forecast in this period."), (above(M.RAIN, 0),)),
            Decision(S.UNFAVORABLE, message("check_field_access_and_wait_for_lower", "Check field access and wait for lower wind."),
                     message("sustained_wind_reaches_the_high_wind_screen", "Sustained wind reaches the high-wind screen for field operations."), (at_least(M.WIND_HIGH, 35),)),
            Decision(S.CAUTION, message("recheck_the_chance_of_rain_and_field", "Recheck the chance of rain and field conditions."),
                     message("the_total_is_dry_in_the_forecast", "The total is dry in the forecast, but the peak hourly rain chance remains elevated."), (at_least(M.RAIN_CHANCE, 40),)),
            Decision(S.CAUTION, message("check_crop_surface_moisture_and_plan_for", "Check crop surface moisture and plan for drying."),
                     message("peak_humidity_reaches_the_drying_screen", "Peak humidity reaches the drying screen."), (at_least(M.HUMIDITY_HIGH, 85),)),
            Decision(S.CAUTION, message("check_wind_at_the_field_before_planning", "Check wind at the field before planning the harvest."),
                     message("sustained_wind_reaches_the_caution_screen_for", "Sustained wind reaches the caution screen for field operations."), (at_least(M.WIND_HIGH, 25),)),
        ),
        Decision(S.FAVORABLE, message("check_crop_maturity_and_field_access_for", "Check crop maturity and field access for this dry window."),
                 message("the_forecast_window_is_dry_with_peak", "The forecast window is dry, with peak rain chance, humidity and wind below their screening thresholds.")),
    ),
    Rule(
        Category.SPRAYING, "weather.pesticide_spraying", 1, 3,
        (M.RAIN, M.RAIN_CHANCE, M.WIND_LOW, M.WIND_HIGH, M.GUST, M.AIR_HIGH, M.HUMIDITY_LOW), (), (TNAU_SPRAY, FAO_SPRAY),
        (message("check_the_product_label_local_rules_near", "Check the product label, local rules, near-field wind direction, inversions, sensitive areas and expert guidance."),
         message("grid_wind_and_humidity_are_estimates_label", "Grid wind and humidity are estimates. Label-specific wind, drift and rainfastness limits are unavailable.")),
        (
            Decision(S.UNFAVORABLE, message("avoid_planning_a_spray_around_this_forecast", "Avoid planning a spray around this forecast window."),
                     message("precipitation_is_forecast_check_the_label_s", "Precipitation is forecast. Check the label’s required rain-free interval."), (above(M.RAIN, 0),)),
            Decision(S.UNFAVORABLE, message("look_for_lower_winds_before_checking_label", "Look for lower winds before checking label restrictions."),
                     message("peak_gusts_reach_the_drift_screening_threshold", "Peak gusts reach the drift screening threshold."), (at_least(M.GUST, 20),)),
            Decision(S.UNFAVORABLE, message("look_for_lower_winds_before_checking_label", "Look for lower winds before checking label restrictions."),
                     message("sustained_wind_reaches_the_drift_screening_threshold", "Sustained wind reaches the drift screening threshold."), (at_least(M.WIND_HIGH, 15),)),
            Decision(S.CAUTION, message("check_for_calm_conditions_and_temperature_inversions", "Check for calm conditions and temperature inversions at the field."),
                     message("the_lowest_sustained_wind_crosses_the_calm", "The lowest sustained wind crosses the calm-air screen. Calm weather can still carry drift risk."), (at_most(M.WIND_LOW, 3),)),
            Decision(S.CAUTION, message("recheck_rain_timing_and_the_product_s", "Recheck rain timing and the product’s rainfastness requirements."),
                     message("the_peak_hourly_rain_chance_crosses_the", "The peak hourly rain chance crosses the screening threshold."), (at_least(M.RAIN_CHANCE, 30),)),
            Decision(S.CAUTION, message("check_heat_and_humidity_against_label_limits", "Check heat and humidity against label limits."),
                     message("the_maximum_air_temperature_crosses_the_heat_63", "The maximum air temperature crosses the heat screen."), (at_least(M.AIR_HIGH, 30),)),
            Decision(S.CAUTION, message("check_heat_and_humidity_against_label_limits", "Check heat and humidity against label limits."),
                     message("low_forecast_humidity_may_increase_droplet_evaporation", "Low forecast humidity may increase droplet evaporation."), (at_most(M.HUMIDITY_LOW, 40),)),
        ),
        Decision(S.CAUTION, message("this_window_warrants_a_field_check_against", "This window warrants a field check against the product label."),
                 message("the_modeled_weather_passes_the_general_screen", "The modeled weather passes the general screen. Local measurements and label limits are needed to assess spraying suitability.")),
    ),
    Rule(
        Category.FERTILIZER, "weather.fertilizer", 1, 24,
        (M.RAIN, M.RAIN_PEAK, M.RAIN_CHANCE, M.WIND_HIGH, M.AIR_HIGH), (M.SOIL_MOISTURE,), (IMD_RAIN, FAO_NUTRIENTS),
        (message("assess_crop_nutrient_need_soil_tests_field", "Assess crop nutrient need, soil tests, field moisture and drainage, slope and application method."),
         message("the_soil_moisture_estimate_is_for_the_68", "The soil moisture estimate is for the top 1 cm. Wind matters particularly for foliar or light materials.")),
        (
            Decision(S.UNFAVORABLE, message("review_timing_after_the_forecast_rain_and", "Review timing after the forecast rain and inspect field drainage."),
                     message("the_forecast_peak_hourly_rain_crosses_the", "The forecast peak hourly rain crosses the runoff and leaching screen."), (at_least(M.RAIN_PEAK, 8),)),
            Decision(S.UNFAVORABLE, message("review_timing_after_the_forecast_rain_and", "Review timing after the forecast rain and inspect field drainage."),
                     message("the_forecast_total_crosses_the_runoff_and", "The forecast total crosses the runoff and leaching screen."), (at_least(M.RAIN, 15),)),
            Decision(S.CAUTION, message("recheck_rainfall_timing_and_inspect_ground_conditions", "Recheck rainfall timing and inspect ground conditions."),
                     message("forecast_rain_reaches_the_caution_screen", "Forecast rain reaches the caution screen."), (at_least(M.RAIN, 5),)),
            Decision(S.CAUTION, message("check_wind_at_the_field_and_the", "Check wind at the field and the intended application method."),
                     message("sustained_wind_crosses_the_application_screen", "Sustained wind crosses the application screen."), (at_least(M.WIND_HIGH, 20),)),
            Decision(S.CAUTION, message("check_product_guidance_and_field_moisture_in", "Check product guidance and field moisture in warm conditions."),
                     message("air_temperature_crosses_the_heat_screen", "Air temperature crosses the heat screen."), (at_least(M.AIR_HIGH, 35),)),
            Decision(S.CAUTION, message("recheck_the_forecast_before_choosing_an_application", "Recheck the forecast before choosing an application time."),
                     message("the_peak_hourly_rain_chance_crosses_the", "The peak hourly rain chance crosses the screening threshold."), (at_least(M.RAIN_CHANCE, 50),)),
        ),
        Decision(S.FAVORABLE, message("check_soil_and_crop_requirements_for_a", "Check soil and crop requirements for a possible weather window."),
                 message("rain_wind_and_heat_are_below_the", "Rain, wind and heat are below the application screening thresholds for this period.")),
    ),
)
