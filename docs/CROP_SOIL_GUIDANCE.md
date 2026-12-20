# Crop soil screening and fertilizer guidance

Crop comparison uses the existing suitability results in selection order. Scores are comparable only when every selected crop has a score covering the same weighted factors. A score of 100 reflects agreement with the reviewed factors. Coverage gaps, unmatched conditions, and unsupported areas remain visible.

## Soil test definitions

The [Government of India Methods Manual](https://agriculture.uk.gov.in/files/Soil_Testing_Method_by_Govt_of_India.pdf#page=34) describes national ratings as broad indicators and documents regional differences. Crop Intelligence compares compatible measurements from its reviewed states (Tamil Nadu, Punjab, and Haryana) with those broad ranges for screening. Local laboratory or Soil Health Card interpretation takes precedence for the field and crop. Use the lab report to verify the unit, reporting basis and extraction method.

| Reading | Accepted definition for screening | Reference |
| --- | --- | --- |
| pH | Confirmed laboratory pH with a 1:2 soil suspension in water or 0.01 M CaCl₂ | Neutral at 7, acidic below 7, alkaline above 7. This groups the reaction categories in [Table 14](https://agriculture.uk.gov.in/files/Soil_Testing_Method_by_Govt_of_India.pdf#page=78) into three families. |
| Available N | Alkaline permanganate, elemental N in kg/ha | Low below 280, medium 280–560 inclusive, high above 560. |
| Available P | Olsen bicarbonate extraction, elemental P in kg/ha, with compatible laboratory pH of at least 7.1 | Low below 10, medium 10–24.6 inclusive, high above 24.6. Table 1 applies this band to alkaline soil. The lab should confirm local applicability. |
| Available K | Neutral ammonium acetate extraction, elemental K in kg/ha | Low below 108, medium 108–280 inclusive, high above 280. Local thresholds can differ. |
| Soil type and drainage | Field observations or compatible profile/lab descriptions | Recorded with provenance. Reported poor drainage prompts field verification for the intended crop. [TNAU Soil Health Card](https://agritech.tnau.ac.in/agriculture/agri_soil_soilhealthcard.html) |

The service returns original values, units, methods and reporting bases. Values in mg/kg or ppm, oxide equivalents, other methods and unverified measurements remain unclassified. Saved NPK entries provide mg/kg with unspecified analytical definitions. The user can review them and enter the value and definitions from a verified report. Saved pH requires confirmation of its laboratory source. Batch 2 adds optional electrical conductivity (dS/m, reported saturated-paste or 1:2 water method) and organic carbon (percent, reported Walkley–Black or dry-combustion method). The readings remain unclassified. The [TNAU Soil Rating Chart](https://agritech.tnau.ac.in/agriculture/agri_soil_rating.html) supports qualitative explanations of soluble salts and carbon as an indicator of available nitrogen; its inconsistent carbon bands, conductivity unit notation and unspecified methods do not justify numerical thresholds. Confirm laboratory source, method, unit and applicable local range. Unknown or incompatible readings are retained without conversion. These properties do not alter NPK sufficiency checks, fertilizer quantities, or crop suitability scoring. These field checks cover individual soil properties. They cannot establish comprehensive soil health.

## Fertilizer reference coverage

| Crop and scope | Reviewed source and use |
| --- | --- |
| Rice, Tamil Nadu | [TNAU paddy nutrient management](https://agritech.tnau.ac.in/expert_system/paddy/nutrientmanagement.html), transplanted lowland rice and growth-stage timing. |
| Wheat, Punjab | [Punjab Agricultural University](https://pau.edu/content/ccil/pf/10.pdf#page=7), conventionally sown irrigated wheat timing and organic inputs. |
| Maize, Tamil Nadu | [TNAU irrigated maize guidance](https://agritech.tnau.ac.in/agriculture/millets_maize_irrigated_maize_fertilizer.html), soil tests and timing for irrigated maize. |
| Indian mustard, Haryana | [CCS Haryana Agricultural University trial at Hisar](https://epubs.icar.org.in/index.php/JSWC/article/view/180186), evidence for a local soil-testing discussion. |
| Potato, Tamil Nadu plains | [TNAU potato guidance](https://agritech.tnau.ac.in/horticulture/horti_vegetables_potato.html), plains context, field preparation and nutrient timing. |
| Cotton, Tamil Nadu | [TNAU cotton guidance](https://agritech.tnau.ac.in/agriculture/CropProduction/Fibre%20crops/fibrecrops_cotton.html), soil-test guidance and organic inputs for irrigated cotton. |
| Sugarcane, Tamil Nadu | [TNAU sugarcane nutrient management](https://agritech.tnau.ac.in/expert_system/sugar/nutrientmanagement.html), plant cane phosphorus and timing of split nutrient applications. |

The response identifies unsupported or missing region, incomplete compatible soil evidence, and missing growth stage. Crop-specific educational notes appear only within the regional reference scope and identify the cited production system. Soil evidence identifies priorities to discuss with a local adviser. The API supplies no product, mixture, quantity or application rate. The optional AgriWeather timing check reuses its existing fertilizer rule and identifies the forecast snapshot. Timing evidence cannot establish nutrient requirements. [AgriWeather rules](WEATHER_ADVISORIES.md)

## Weather and private farm inputs

The dashboard requests weather only after the user chooses a location. The shared selector supports search, manual coordinates, or the existing device-location consent flow. Applying the reviewed farm profile enables an explicit saved-coordinate forecast action. Removing or replacing the profile clears its forecast and requires choosing the location again. Forecast calls use the existing public API and provider cache. Current modeled temperature and humidity appear separately from up to three local dates of daily temperature range and precipitation total. Attribution, retrieval time and cache expiry accompany the readings. Missing readings stay unavailable and expired values are hidden until refreshed.

The current forecast has no readings that meet the catalog's time window and stage requirements for scoring. Cotton's vegetative daily-mean check remains a non-scoring contextual check for compatible observed or historical data via the existing API. Forecast rainfall has no seasonal equivalent. Modeled grid soil readings cannot stand in for laboratory input.

The saved-farm action reads the signed-in user's farm through the authenticated, owner-scoped profile endpoint. Reviewed data fills only blank fields and the flow performs no writes. Soil analysis and fertilizer guidance can use the current field entries before suitability is run. Editing field entries clears outdated results and requires a fresh submission. Public crop POST requests carry the selected field readings and provenance without account identity, farm name or coordinates. Public weather requests carry only the selected coordinates. Switching accounts or signing out discards the account's crop workspace and aborts its pending requests. Theme and language changes preserve forms, selections and results. [API contracts](API_CONTRACTS.md)
