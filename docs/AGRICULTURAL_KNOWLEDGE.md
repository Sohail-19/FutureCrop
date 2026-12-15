# FutureCrop agricultural knowledge corpus

Phase 12.1 establishes a reviewed reference manifest for the planned AI Farming Assistant. It ships original bilingual summaries, citation metadata and links to reviewed FutureCrop references. Acquisition runs separately from the backend request path. The Assistant remains **Planned** and FutureCrop retains five modules and 64 approved features. [Manifest](../backend/app/modules/assistant/knowledge_records/sources.json) · [Feature specification](FEATURE_SPEC.md)

## Selection and coverage

Start with the issuing agency, statutory body, university or extension program. Review the publication where available and record when evidence comes from a publisher-indexed extract. Record the exact source and heading or verified PDF page. Check jurisdiction, crop, season, production system, crop stage and usage rights before writing an original summary. This corpus was reviewed on **15 December 2026 IST**.

| Area | Initial coverage and evidence |
| --- | --- |
| Cultivation | Rice and maize establishment, regional wheat and mustard sowing, hill and plains potato production, irrigated cotton harvesting, and sugarcane land preparation and seasons. November wheat guidance applies to Punjab. The historical rabi handbook section covers Haryana and Delhi. [PAU November operations](https://pau.edu/content/extserv/fo/111e.pdf#page=1) · [ICAR rabi handbook](https://www.icar.gov.in/sites/default/files/2022-09/Rabi-Agro-Advisory-2021-22_0.pdf#page=126) · [TNAU sugarcane cultivation](https://agritech.tnau.ac.in/expert_system/sugar/cultivationpractices.html) |
| Soil and nutrients | Test methods, pH and other measurements, visual nutrient symptoms, organic matter and erosion. Visible symptoms are a prompt for investigation. Confirm the cause using compatible soil or plant tests and local guidance. [India soil testing manual](https://agriculture.uk.gov.in/files/Soil_Testing_Method_by_Govt_of_India.pdf#page=34) · [TNAU nutrient symptoms](https://agritech.tnau.ac.in/agriculture/agri_min_nutri_def_symptoms.html) · [FAO sustainable soil guidelines](https://www.fao.org/land-water/home/voluntary-guidelines-for-sustainable-soil-management/) |
| Water and weather | Stage-aware watering, root-zone and drainage checks, contour farming, irrigation system comparison and official agromet advice. Report reference ET₀ in millimetres over the stated period. Field water decisions also require crop, soil and system conditions. [TNAU rice water management](https://agritech.tnau.ac.in/expert_system/paddy/cultivationpractices3.html) · [FAO reference ET₀](https://www.fao.org/4/x0490e/x0490e00.htm) · [IMD advisories](https://mausam.imd.gov.in/responsive/agromet_adv_ser_block_current_en.php) |
| Crop health | Scouting, prevention, integrated pest management, potato damp-weather scouting context and referral to local extension. [NIPHM rice scouting](https://niphm.gov.in/IPMPackages/Rice.pdf#page=14) · [FAO IPM](https://www.fao.org/pest-and-pesticide-management/integrated-pest-management/en) · [ICAR extension](https://www.icar.gov.in/en/agricultural-extension-division/activities) |
| Markets | Dated mandi reporting, minimum/modal/maximum prices, matching market and commodity definitions, checking units, grain condition and financial scenarios with storage, transport, handling and quantity loss. Iowa Extension's dollar, bushel and shrinkage examples remain specific to its own setting. [AGMARKNET overview](https://ies.gov.in/arthapedia/concept/agricultural-marketing-information-network-agmarknet) · [Iowa State storage cost principles](https://www.extension.iastate.edu/AGDM/crops/html/a2-33.html) |
| Government support | Soil Health Card, PM-KISAN and lender-confirmed Kisan Credit Card guidance. The 19 June 2026 RBI commercial-bank directions apply to loans sanctioned from 1 January 2027. Earlier loans follow the earlier applicable guidance until maturity or renewal. Use the current scheme catalog and the administering authority for individual checks. [PM-KISAN](https://pmkisan.gov.in/) · [RBI directions](https://rbi.org.in/ScriptS/BS_ViewMasDirections.aspx?id=13522) |

### Reuse and legacy material

| Existing FutureCrop material | Reuse boundary |
| --- | --- |
| Crop reference catalog and soil/fertilizer guide | Reference reviewed criteria and soil definitions. Preserve laboratory method, units and elemental reporting basis. The published screening bands require compatible elemental kg/ha readings. [Crop catalog](../backend/app/modules/crop/references.py) · [Soil guidance](CROP_SOIL_GUIDANCE.md) |
| Weather rules, crop stage guidance and potato scouting | Reference rule interpretation and evidence. Use AgriWeather for current forecasts and distinguish product screening thresholds and modeled values from official warnings. [Weather rule register](WEATHER_ADVISORIES.md) |
| Market measures and financial scenarios | Reuse report and cost definitions. Use the market service for latest observations and its model registry for current forecast availability. The exact daily feed can lack a verified price denominator. [Market data](MARKET_DATA.md) |
| Government scheme evidence | Link to the current catalog for program and application information and the deterministic assessment engine for individual screening. Keep the existing review intervals and authority checks. [Scheme catalog](GOVERNMENT_SCHEMES.md) |

The owner reported personally downloading the original datasets from sources considered reliable. The 147,833-byte crop CSV matches Kaggle v1 after line-ending normalization. The uploader's Apache 2.0 declaration leaves upstream lineage and suitability labels unresolved. Soil methods and climate windows remain unknown. The 1,878,859-byte mandi CSV supports local ingestion research. Exact download provenance, rights and the price denominator remain unresolved. The 12,169-byte weather CSV lacks sufficient location, dates and collection metadata for guidance. Existing publication holds continue to apply to these files and restricted derivatives. Model predictions and private account or farm records are outside this corpus. No eligible retained third-party manual was identified among the legacy data files. [Crop benchmark](CROP_DATASET.md) · [Market permissions](MARKET_DATA.md#source-rights-and-deployment) · [Publication review](publication-review.md)

## Metadata and publication

Each stable source ID identifies one document or one attributable FutureCrop reference. The manifest records title, publisher, original HTTPS URL or reviewed project path with official evidence IDs, document type, actual review date and method, publication date or year where established, edition, original language, geography, crop, season, stage and limitations. Locators support a one-based PDF file page, section or heading. Unknown metadata is omitted. The date of source review stays fixed when files are reacquired. No authoritative English/Hindi translated pair was verified in this phase. The bilingual summaries are independently written FutureCrop text.

Citation, original summary, local research, whole-document redistribution and public passages have separate rights fields. Conditional, unclear and withheld document and passage rights remain closed to public use. The FAO PDFs have reviewed SHA-256 pins. A local receipt records the original URL, UTC retrieval timestamp, digest, byte count and relative file reference. The Hindi webpage can change with publisher rendering, so its checksum is recorded in the receipt. [FAO rights](https://www.fao.org/publications/about-fao-publishing/permissions/en) · [PIB copyright](https://www.pib.gov.in/content/102_2_Copyright-Policy.aspx?lang=1&reg=17) · [ICAR copyright](https://www.icar.gov.in/en/node/15449/)

| Local research copy | Format and size | Rights basis |
| --- | --- | --- |
| `fao-small-farm-irrigation` | PDF, 1,703,795 bytes | The publication notice permits private research downloads with attribution and no implied endorsement. Examples concern Southern Africa. [FAO irrigation guide](https://www.fao.org/4/i3765e/i3765e.pdf#page=2) |
| `fao-small-farm-storage` | PDF, 1,910,665 bytes | The publication has its own private research permission and a Southern Africa scope. [FAO storage guide](https://www.fao.org/4/i3769e/i3769e.pdf#page=2) |
| `pib-soil-health-hindi` | HTML, 196,286 bytes | PIB permits accurate, attributed reuse of its content and excludes third-party material. The full page stays local. [Hindi release](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2104471&lang=2&reg=48) |

All three downloads returned HTTP 200. The PDFs passed format and checksum checks. The HTML contained the expected Hindi release heading. A sandboxed import of the pinned irrigation PDF reproduced its SHA-256, and repeat acquisition reused verified copies. A FAO soil guideline PDF alias returned HTTP 301 during discovery. The manifest cites the verified landing page for that guideline.

## Reproduce

From `backend/`, use the existing Python environment and locked dependencies.

```sh
uv run --locked --offline --no-sync python -m offline.agri_knowledge audit
uv run --locked --offline --no-sync python -m offline.agri_knowledge acquire fao-small-farm-irrigation
uv run --locked --offline --no-sync python -m offline.agri_knowledge acquire fao-small-farm-storage
uv run --locked --offline --no-sync python -m offline.agri_knowledge acquire pib-soil-health-hindi
```

Audit is local-only. Each acquire command requests the registered publisher URL when its copy is absent. uv's offline flag controls dependency resolution. To import a reviewed copy, use `python -m offline.agri_knowledge import fao-small-farm-irrigation /path/to/reviewed.pdf` in the same environment. Local import requires a matching digest already in the reviewed manifest. To register a source, use `python -m offline.agri_knowledge register /path/to/reviewed-record.json`. Registration validates the revised manifest and saves it in stable ID order. The optional `--manifest` argument precedes the subcommand.

The tool uses approved HTTPS publisher hosts, public query parameters, a 16 MiB file cap, an eight-second network inactivity timeout and a 35-second streaming deadline. It accepts complete PDF and HTML responses. Redirects, unexpected content and permissions failures stop acquisition. Only validated data and its receipt become visible after the temporary download. Repeat runs verify the stored copy and return the original receipt. A mismatch requires review before publishing a new digest. Registration rejects duplicate IDs, URLs and pinned checksums, and audit reports identical acquired bytes across distinct URLs. Original copies and receipts stay in the ignored `backend/offline/agri_knowledge/.local/` directory. Treat all downloads as untrusted documents.

## Corpus audit

| Measure | Result |
| --- | --- |
| Reviewed records | 39 total, 30 external sources and nine reused FutureCrop references |
| Evidence access | 22 direct publisher pages or documents, eight publisher-indexed extracts |
| Crops | Rice 6, wheat 5, maize 5, mustard 5, potato 6, cotton 4, sugarcane 5 |
| Categories | Cultivation 10, soil/nutrients 12, water/weather 11, crop health 7, markets 8, government support 5. Some records support several categories. |
| Geography | National India evidence and explicit scope for Tamil Nadu, Punjab, Haryana and Delhi. Includes south-west Haryana and dryland slopes. International material includes Southern Africa and a US storage-cost example. One general symptom source has no verified geographic scope. |
| Language | 29 external English sources, one external Hindi source, and 39 original bilingual summaries |
| Date coverage | All 30 external sources have a verification date. Two have an exact publication date, five have a publication year only, and 23 are undated. Twenty-four lack a confirmed edition or revision. |
| Publication boundary | 30 public external citations and 39 original summaries. Zero third-party originals or extracted passages cleared for public distribution. Three locally usable documents. |
| Local corpus | Three source copies, 3,810,746 bytes, approximately 3.63 MiB. Zero duplicate IDs, URLs, pinned checksums or acquired bytes. |

## Safety and later integration

Preserve the source's applicability, limitations and safety class in future retrieval. Scouting and forecast signals identify conditions to check. Disease confirmation requires local assessment. Chemical selection, mixing and fertilizer dosage require independent local and current product-label evidence. For severe weather, direct users to current official IMD warnings. Financial scenarios depend on the farmer's inputs and verified reporting units. Government screening depends on verified criteria and current official processes. The administering authority makes the decision.

Future integration can read weather from AgriWeather, scoped suitability and soil rules from Crop Intelligence, mandi observations and current forecast availability from Market Intelligence, and deterministic eligibility from the Schemes Advisor. Private profiles, saved schemes, locations, calculator inputs and research datasets remain outside the shared knowledge layer.

Priority gaps include authoritative Hindi editions, current wheat and mustard protocols outside the reviewed regions, crop and stage-specific guidance, local pest referral, and verified postharvest and transport sources for non-grain crops. Indexed extracts, historical material and undated editions require fresh direct evidence before operational recommendations. The 78-chunk public index can now be served by the controlled Phase 12.3 API. It verifies the same reviewed manifest and source dates at startup. Extracted research text remains local. The Assistant remains Planned. [Runtime retrieval and citation integrity](RAG_RETRIEVAL.md#phase-123-runtime-and-citation-integrity)
