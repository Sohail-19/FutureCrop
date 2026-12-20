# FutureCrop API contracts

The React application shell and module pages use the modular FastAPI backend for readiness and module metadata. The weather page also uses location search and forecasts. The development-only design-system showcase makes no API requests.

## Current routes

| Method and path | HTTP 200 response |
|---|---|
| `GET /` | `{"name":"FutureCrop API","status":"running"}` |
| `GET /health/live` | `{"status":"alive"}` |
| `GET /health/ready` | `{"status":"ready"}` |
| `GET /api/v1/modules` | `{"modules":[…],"total_planned_features":64}` with all five module entries and their combined feature count |
| `GET /api/v1/crop/status` | Crop Intelligence module metadata |
| `GET /api/v1/crop/catalog` | Versioned agronomic references for seven crops with local scope and source links |
| `POST /api/v1/crop/suitability` | Source-labeled factor assessments, evidence coverage, available scores and comparable ranked matches |
| `POST /api/v1/crop/soil-health` | Sourced checks for soil pH, available N, P and K, texture, and drainage |
| `POST /api/v1/crop/fertilizer-advice` | Regional nutrient management guidance and the evidence needed for local review |
| `GET /api/v1/crop/model/status` | Production eligibility, availability and unresolved blockers |
| `POST /api/v1/crop/predict` | Reserved production boundary. Valid requests return HTTP 503. |
| `GET /api/v1/weather/status` | AgriWeather Intelligence module metadata |
| `GET /api/v1/weather/locations` | Up to ten Indian place matches with attribution, or an empty results array |
| `GET /api/v1/weather/forecast` | Current conditions, 48 hourly samples, and seven daily forecasts for the requested coordinates |
| `GET /api/v1/weather/advisories` | Five public, versioned farm activity weather screens with local periods, evidence, and sources |
| `GET /api/v1/weather/intelligence` | Ranked activity windows, reviewed crop and stage guidance, disease scouting cues, and modeled hazard indicators |
| `GET /api/v1/auth/me` | Verified Firebase UID, nullable email, and email verification status |
| `GET /api/v1/profile`, `PUT /api/v1/profile` | Read or replace the signed-in user’s farmer profile |
| `GET /api/v1/farm`, `PUT /api/v1/farm`, `DELETE /api/v1/farm` | Read, replace, or delete the signed-in user’s single farm profile |
| `GET /api/v1/market/status` | Market Intelligence module metadata |
| `GET /api/v1/market/prices/latest` | One bounded page of official daily wholesale observations with source, reporting dates and cache age |
| `GET /api/v1/market/prices/history` | Chronological observed prices for one historical series with source identifiers and date-window gaps |
| `GET /api/v1/market/series` | Filtered historical series identities and per-series coverage |
| `GET /api/v1/market/filters` | Dependent combinations from one source and page, labeled as daily provider or historical snapshot |
| `GET /api/v1/market/data/status` | Last-known provider state, snapshot availability, coverage, eligibility and source-use policies |
| `GET /api/v1/schemes/status` | Government Schemes Advisor module metadata |
| `GET /api/v1/schemes/saved`, `PUT /api/v1/schemes/saved/{scheme_id}`, `DELETE /api/v1/schemes/saved/{scheme_id}` | Authenticated owner-only scheme bookmarks |
| `GET /api/v1/assistant/status` | AI Farming Assistant module metadata |
| `GET /api/v1/assistant/knowledge/status` | Public status of the approved knowledge release |
| `POST /api/v1/assistant/knowledge/retrieve` | Bearer-protected evidence retrieval for controlled integration |
| `GET /api/v1/assistant/chat/status` | Public configuration and approved knowledge availability |
| `POST /api/v1/assistant/chat` | Bearer-protected, evidence-grounded agricultural chat |

For example, AgriWeather Intelligence returns `{"id":"weather","name":"AgriWeather Intelligence","status":"available","planned_features":23}`. Crop Intelligence reports `partial`, shown as Partially available in the UI. Its regional screening, soil analysis, fertilizer guidance and comparison are available. Production model prediction stays blocked. Market Intelligence also reports `partial`. It offers official reports, evidence-based insights and financial calculators. Public price forecasts and uncertainty ranges remain gated. Government Schemes Advisor reports `partial` with the curated directory, deterministic screening and private bookmarks. Coverage, incomplete official guidance and live bookmark verification are documented separately. AI Farming Assistant reports `planned`. Each module status agrees with discovery. The backend registry is authoritative for the approved feature counts exposed under the existing `planned_features` field. Readiness covers the local application and does not probe the forecast provider.

Swagger UI is at `/docs`, ReDoc is at `/redoc`, and the OpenAPI schema is at `/openapi.json`. Each weather operation with query parameters documents the shared 422, 429, 502, 503, and 504 error models. Unknown routes and unsupported methods have no matching OpenAPI operation. Operations without validated inputs omit 422.

## Market Intelligence data

The data routes below use GET under `/api/v1/market`. The module registry reports `partial` and retains its eight approved features. Monetary amounts are JSON decimal strings. Price records are wholesale reports labeled with the source definition and original observation date. Unknown units are `null`. `price_unit_verified` is true only for a comparable, verified INR/quintal amount. Exclude prices with unverified units from comparisons, conversions and money calculations. The daily source reports INR. The retained legacy observations have unknown currency and denominator.

- `/prices/latest` calls the official daily provider with optional exact `state`, `district`, `market`, `commodity`, `variety`, and `grade` labels. Each record has its own date and `days_since_observed` in India. `freshness.retrieved_at` is UTC fetch time, and `cache` is `miss`, `hit` or `stale_fallback`. Sort options are `newest`, `oldest`, `market`, and `commodity`. Sorting is within the provider page. The official API does not document global sort or snapshot-consistent pagination. Consume `next_offset` to move through provider pages. The provider total can change, and an invalid or out-of-scope row is excluded from results without changing how much of the provider page is consumed.
- `/series` uses the same six label filters against canonical snapshot names and accepts exact lower-case hexadecimal `series_id`, `market_id`, and `commodity_id` values. Results include price definition, units and whole-series quality. Identity is stable across equivalent data imports. Provider codes are nullable. Roman spellings and known aliases in the offline normalizer carry over to snapshot selection.
- `/filters?scope=daily_provider` returns observed combinations from one daily provider page. It accepts the same source labels as latest prices and shares cached pages for identical selections. `scope=historical_snapshot` is the default and accepts the historical selectors. Each option carries its complete state/district/market/commodity/variety/grade combination and series ID. Daily provider totals refer to provider rows. Historical totals count matching series.
- `/prices/history` requires `start_date`, `end_date` and either `series_id` or both `market_id` and `commodity_id`. Use date strings such as `2023-07-27`. Dates are inclusive and limited to 3,660 calendar days per request. An ambiguous selection returns 409. An unknown series returns 404. A known series with no observation in the window returns 200 with an empty records array and measured gap counts. Responses include the dataset version, whole-series quality, window reporting fraction and longest gap including window edges, and source IDs referring to the response's source entries. Missing dates stay absent.
- `/data/status` reports whether the provider is configured and the outcome of recent requests in this process. It does not probe the provider. The provider date is the newest observation seen by this process since startup, if any. Available snapshot metadata includes the schema and dataset versions, build time, observation date range, counts, coverage screen outcomes and source-use restrictions.

All paginated endpoints default to `limit=50` with limits of 1–100 and an offset from 0 to 10,000. Omit the next request when `next_offset` is null. `truncated` indicates when the offset cap conceals additional matches. Standardized error envelopes retain their request IDs. Invalid queries return 422. Snapshot access can return 403 for nonlocal access to a development snapshot or 503 when unavailable. The official daily service can also return 429 for application or provider rate limits, 503 for local concurrency or provider overload, 502 for an unusable response, or 504 after a timeout. Rate limits and explicit provider overload carry `Retry-After`. A bounded stale fallback returns 200 with original dates and a clear cache marker. Unavailable history leaves health, discovery and other modules operational. [Market data provenance and configuration](MARKET_DATA.md#phase-83-market-api)

### Market forecasting and decision support

| Method and route under `/api/v1/market` | Request | Result |
| --- | --- | --- |
| `GET /forecast/status` | Optional exact `series_id` and, with it, optional `horizon_days` | Registry state, global research/evaluated/reviewed/eligible/forecastable counts, and scoped model summaries with blockers. Detailed unapproved research metadata is available only on direct loopback outside production. |
| `GET /forecast` | Exact `series_id` and `horizon_days` | `available` with the India-local forecast origin, latest observed date, modal price and publication/version times, target date, predicted modal price, units, model ID/version, held-out comparison, sources and limitations. `unavailable` contains reasons and no predicted price. |
| `GET /seasonality` | Exact `series_id`, optional paired `start_date` and `end_date` | `descriptive`, `monthly_only` or `unavailable`. Monthly records are observation-backed and include count, coverage, median, quartiles and extrema. Supported comparisons include matched-year median deviations and relative high/low month numbers. |
| `POST /decision` | JSON with optional paired `series_id` / `horizon_days`, plus `quantity_quintals`, `storage_inr`, `transport_inr`, `handling_inr`, `loss_percent`, and optional `entered_current_price` with `amount`, `currency`, `price_unit` | `outcome`, `explanation`, `limitations`, submitted `assumptions`, `amounts`, and an optional scoped `forecast`. Give each cost total for the chosen horizon, including explicit zero when appropriate. |

Forecasts target 1, 3 or 7 calendar days after midnight in India. The latest eligible report is at most 3, 4 or 7 days old, respectively. A well-formed unsupported horizon receives an `unavailable` result. The `interval` object independently reports `available` with `lower`, `upper`, nominal and observed independent coverage, and sample counts, or `unavailable` with reasons. Any bounds estimate price uncertainty. Actual prices can fall outside them.

Decision outcomes are `sell_now_preferable`, `wait_may_be_preferable`, `inconclusive`, `forecast_unavailable`, and `insufficient_inputs`. The first two require a released interval and consistent results across its bounds. An entered INR/quintal quote supports stand-alone calculations. An eligible comparison uses the verified observation's price. Missing calculation amounts are `null`. The route calculates on request, does not read account or farm records, and returns `Cache-Control: no-store`.

Evidence messages use `{\"key\":\"market.evidence.<code>\",\"params\":{},\"english\":\"…\",\"hindi\":\"…\"}`. The key and named parameters are stable for localization. Relevant suffixes include `registry_unconfigured`, `registry_invalid`, `model_unavailable`, `stale_observations`, `publication_timing_unverified`, `insufficient_calibration`, and `point_only`. Amounts, market names, dates and sources retain their original contract fields.

Forecast and decision availability states return HTTP 200. Malformed inputs use the shared 422 envelope. Seasonality uses the existing snapshot access rules, with 403 for nonlocal access to development data, 404 for an absent exact series in an accessible snapshot, and 503 for an unavailable snapshot. The legacy `/data/status` forecast and seasonal flags are retained for compatibility. Use `/forecast/status` and the specific series result to determine availability. [Evidence and refresh workflow](MARKET_MODEL_EVALUATION.md#phase-93-registry-and-release) · [Local verification](MARKET_DATA.md#phase-93-recent-data-verification)

## Crop suitability and model eligibility

The catalog covers rice, wheat, maize, mustard, potato, cotton and sugarcane. References are scoped to Punjab for wheat, Haryana for mustard, Tamil Nadu plains for potato, and Tamil Nadu for the other four crops. Rice has contextual guidance until the production system is known. Passing a regional check establishes the intended reference scope. It does not establish field suitability. The five-module registry and feature counts retain their established values.

`POST /api/v1/crop/suitability` accepts `site` and an optional list of one to seven unique `crops`. Omitting `crops` evaluates the catalog. Use `{"value": …, "source": …}` readings and a `location` with `state`, optional `zone` and `source`. A caller can explicitly pass location, soil type, and season from a signed-in user's previously fetched profile. The assessment itself reads no account or farm records, persists no payload, and returns `Cache-Control: no-store`.

```json
{
  "crops": ["wheat"],
  "site": {
    "location": {"state": "Punjab", "source": "farm_profile"},
    "season": {"value": "rabi", "source": "farm_profile"},
    "soil_ph": {"value": 7.2, "source": "laboratory_test"},
    "soil_type": {"value": "loamy", "source": "farm_profile"},
    "well_drained": {"value": false, "source": "field_observation"}
  }
}
```

The example returns **80.0** because drainage falls outside the reference and the other three scored factors match. The API reports each factor's status, reason, supplied value and source, plus matched and unmatched factors, missing inputs, evidence weights, crop references and limitations. State and optional plains/hills context are assessed before any scoring. Out-of-scope sites report `outside_reference_scope`. Missing or incompatible evidence leaves `score: null` and `status: "insufficient_information"` where evidence is required.

For a crop with at least two locally applicable weighted factors, evaluate every such factor before calculating `100 × matched weight / applicable weight`, rounded to one decimal. Weights are 2 for laboratory pH and 1 each for season, planting month, soil type and observed drainage. Unreviewed rules and non-scoring context carry zero weight. Regional scope is a prerequisite. A score measures agreement with the listed reference factors. It cannot establish crop performance or agricultural success.

`ranked_matches` contains up to three positive scores only when the scored candidates have identical evaluated factor lists under this rule version. Ties are ordered by crop ID. If scored candidates use different factors, `ranking_status` is `different_evidence_coverage` and the API returns individual assessments with an empty ranking. Weak or inapplicable evidence may produce no ranking.

For pH use `laboratory_test`, or explicitly confirm a manual/profile value with `laboratory_confirmed: true`. Weather-grid and unconfirmed profile pH are incompatible with laboratory rules. Temperature uses °C. Only the source-backed cotton vegetative-stage daily mean band is compared here, as a contextual check. A single instantaneous reading, a daily minimum/maximum, or a forecast does not supply that comparison. Rainfall is in mm with an explicit period. Seasonal or annual context may be described, and a short-range forecast cannot establish field water supply. The site contract takes no N/P/K readings or benchmark feature substitutions. A future approved model must define its independently reviewed measurement contract.

`GET /api/v1/crop/model/status` reports `prediction_available: false`, `production_eligible: false`, and `educational_benchmark: "offline_only"`. The reserved prediction POST accepts the shared `{"site": …}` envelope and returns the standard `503 SERVICE_UNAVAILABLE` error for valid requests. Invalid request bodies return the normal sanitized 422. There is no eligibility override or model-loading path. Offline SHAP and classifier results stay outside these routes. [Model evaluation](CROP_MODEL_EVALUATION.md)

The Crop Intelligence dashboard reads the catalog and model status. It submits manual field values and compatible saved values the user has reviewed. Guest access remains available. Suitability, soil health and fertilizer guidance reuse the current field inputs with their provenance. Each runs on explicit submission. Editing the field inputs invalidates associated results and cancels pending requests. The account-scoped workspace discards imported values and related results on sign-out or account changes.

### Soil health and fertilizer guidance

- `POST /api/v1/crop/soil-health` accepts `site`, optional `ph_method`, and optional `nutrients` keyed by `nitrogen`, `phosphorus` and `potassium`. Nutrient readings have `value`, `source`, `unit`, `method`, and `basis`. The response includes per-property findings with the submitted values and metadata, status, reason, reference ranges where applicable, next steps and sources.
- `POST /api/v1/crop/fertilizer-advice` uses the same soil input and adds a required `crop` and optional `stage`. It returns `scope`, `status` (`outside_reference_scope`, `insufficient_information` or `general_guidance`), educational guidance, missing evidence, soil findings and sources.
- Both endpoints validate payloads through the shared sanitized 422 contract. They accept public requests without credentials, preserve provenance and return `Cache-Control: no-store`. They access no profile storage. The frontend compares the existing suitability responses. [Measurement definitions and reference scope](CROP_SOIL_GUIDANCE.md)

`POST /api/v1/crop/soil-health` and `POST /api/v1/crop/fertilizer-advice` accept optional `electrical_conductivity` and `organic_carbon` laboratory readings (value, source, unit and method). The units are `ds_m` and `percent` respectively, or `unknown`. The method choices are `saturated_paste`, `water_1_2`, or `unknown` for conductivity and `walkley_black`, `dry_combustion`, or `unknown` for carbon. Sending either field, including null, opts into both additional soil findings. The earlier six-property response remains compatible when neither is supplied. Compatible measurements receive qualitative explanations while numerical ratings remain unclassified. No changes to suitability scores or ML release gates apply. [Reviewed limitations](CROP_SOIL_GUIDANCE.md#soil-test-definitions).

The catalog and assessments retain their English reference text. Localizable fields include an additive `translations` map whose entries carry stable `key` and `params` values. Factor reasons use structured parameters for such values as the pH limits and regional scope. The dashboard renders English or Hindi from the same response and keeps source titles and URLs unchanged.

## Weather location search

`GET /api/v1/weather/locations?q=Patna` accepts a place name or postal code of 2–100 characters. Searches are normalized for whitespace and Unicode composition. Open-Meteo receives `countryCode=IN` and requests at most ten results. Devanagari queries request Hindi names where available. Other queries use English, with provider fallbacks when a translation is unavailable. Cities, towns, villages, administrative areas, and postal codes are limited to the provider index. Search can include an exact first-level administrative qualifier such as `Kesaria, Bihar`. [Geocoding API and matching rules](https://open-meteo.com/en/docs/geocoding-api)

The response includes `results` and `attribution`. Each result has a provider ID, `name`, `latitude`, `longitude`, `country_code`, and nullable `country`, `timezone`, and `admin1` through `admin4`. Administrative levels follow the provider hierarchy. Retain the supplied GeoNames and Open-Meteo data credits and license link when displaying results or a selected place. Valid queries with no matches return `200` and `results: []`. The operation uses the same safe provider error status codes as forecasts. [GeoNames data terms](https://www.geonames.org/export/)

Location results, including empty results, are cached by normalized case-insensitive query for ten minutes, with up to 128 entries per worker. Each worker's location and forecast caches share the in-flight request cap and provider cooldown. Weather data endpoints return `Cache-Control: no-store` to clients, while bounded backend caches remain in memory.

## Weather forecast

`GET /api/v1/weather/forecast?latitude=28.6139&longitude=77.209` requires finite decimal degrees. Latitude is in `[-90, 90]` and longitude in `[-180, 180]`. The weather page requests a forecast only after a selection. A user can select a search result, manually enter coordinates, or request device location with an explicit click. The frontend forwards device coordinates at their original precision. Forecast requests go through the backend to the keyless Open-Meteo Forecast API. The dashboard warns when its displayed forecast expires and offers a refresh for the selected location.

For AgriWeather, Crop Intelligence and Farm Profile, the browser can optionally resolve a place name for its current device coordinates. After explicit consent, it sends those coordinates directly to BigDataCloud, which also processes the public IP address to improve IP geolocation. The request omits cookies and carries no account or farm data. Manual and saved locations bypass this lookup. Coordinates remain usable if the lookup fails or returns no place name. **Retry name lookup** asks for consent again and obtains a fresh device position. Farm Profile saves the selected coordinates only when the user submits the form. If the frontend host sets a Content Security Policy, its `connect-src` must allow `https://api.bigdatacloud.net` for the optional lookup. [BigDataCloud fair-use policy](https://www.bigdatacloud.com/docs/article/fair-use-policy-for-free-client-side-reverse-geocoding-api) · [BigDataCloud privacy policy](https://www.bigdatacloud.com/privacy-and-cookie-policy) · [CSP connect-src](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src)

For signed-in users, AgriWeather reads the owner’s farm profile and offers **Use saved farm location** when the validated profile contains coordinates. Selecting it sends only the coordinates to the public forecast API. The page uses a saved locality or farm name as the label. In the browser, the private lookup, saved selection, and displayed farm forecast belong to the active session. Signing out or changing accounts cancels obsolete requests and restores the last public selection if one exists. A missing farm or unavailable profile service leaves the public location controls usable.

| Field | Contents |
|---|---|
| `requested_coordinates`, `grid_coordinates` | Requested coordinates and provider-reported grid coordinates. The grid is `null` when unavailable. |
| `timezone`, `daily_utc_offset_seconds` | Provider-selected IANA timezone and the provider's fixed UTC offset for daily aggregation. |
| `provider` | Source name and URL, CC BY 4.0 and its URL, and a note describing the normalization. Retain the attribution and license link when displaying or redistributing forecasts. |
| `retrieved_at`, `model_updated_at` | UTC time FutureCrop received the provider response. Model update time is `null` because the combined forecast does not carry it. |
| `validity` | First and last hourly sample timestamps, inclusive, plus the first daily boundary and the exclusive end of the seventh provider day. |
| `cache` | `hit`, whole-second `age_seconds`, configured `ttl_seconds`, and UTC `expires_at`. Requests sharing the initial in-flight fetch are misses for this field. |
| `current` | Model-derived conditions at `time` with `interval_seconds`, temperature, apparent temperature, humidity, precipitation, WMO code, wind speed, direction and gusts, and the boolean `is_day`. |
| `hourly` | Exactly 48 consecutive hourly samples beginning at or after the current local hour. Includes temperature, apparent temperature when available (`apparent_temperature_c`), humidity, precipitation and probability, WMO code, wind speed, direction and gusts, modeled soil temperature at 0 cm, modeled volumetric moisture at 0–1 cm, and reference ET₀. |
| `daily` | Exactly seven dates from today, inclusive. Includes minimum and maximum temperature, precipitation total and maximum probability, maximum wind and gusts, dominant wind direction, WMO code, sunrise/sunset, and daily reference ET₀. |

Weather values use °C, km/h, mm, percentage points on a 0–100 scale, wind direction in degrees, and m³/m³ for soil moisture. Hourly precipitation and ET₀ are for the preceding hour. Daily values use the provider's local-calendar aggregation. Offset-bearing hourly timestamps and sun events account for local UTC offset changes using the IANA zone. Open-Meteo computes the daily aggregates using a single fixed offset at request time, so an aggregate's boundary can differ from civil midnight across a daylight-saving change. See the [Open-Meteo forecast documentation](https://open-meteo.com/en/docs).

The dashboard loads one forecast per location selection. Range, variable, and theme controls reuse that response. Each chart has a local-time data table. Missing readings remain unavailable, and the seven-day precipitation total requires all seven daily amounts. Wind bearings describe the direction the wind comes from. Soil readings describe the forecast grid. ET₀ estimates atmospheric water demand for well-watered grass.

## Smart Farming Advisories

`GET /api/v1/weather/advisories?latitude=25.5941&longitude=85.1376` uses the same coordinate validation, forecast cache, in-flight request deduplication, and provider errors as the forecast endpoint. The request needs only coordinates and uses no authentication, profile contents, or Firestore reads. `retrieved_at` identifies the provider snapshot and `evaluated_at` records the evaluation time. The response includes provider attribution, timezone, and cache expiry. The dashboard keeps the advisory request independent, hides expired advisory results, and identifies a different snapshot when the forecast and advisories come from separate retrievals.

Each advisory contains `category`, `status`, recommendation, explanation, an offset-bearing period (or `null`), forecast evidence and units, missing weather metrics, limitations, rule ID and version, source links, and the application screening thresholds that matched. A complete forecast with unavailable inputs can return `200` and `insufficient_data`. See the [weather advisory rules](WEATHER_ADVISORIES.md) for scope, thresholds, and interpretation.

`GET /api/v1/weather/intelligence` accepts the same coordinates and optional `activity` (default `harvesting`), `crop`, and `stage` identifiers. Unknown crop or stage identifiers produce general guidance. Invalid input returns the shared 422 envelope. The response includes `forecast_hours`, `planner`, `crop_catalog`, `crop_guidance`, `disease_indicators`, `hazards`, and `incomplete_hazards`, along with the shared forecast snapshot metadata. Planner entries add a rank and duration to the existing activity advisory contract. The forecast, advisories, and intelligence endpoints share the provider cache. The dashboard identifies snapshot differences and hides expired intelligence.

Signed-in users can explicitly select a recognized crop from their already loaded farm profile. Only the catalog identifier is used for a public intelligence request. Raw crop names, profile data, and authentication tokens are omitted from the weather request. The provider receives only the normal forecast inputs, including coordinates. Forecast hazard indicators carry no official warning status.

Advisories, source references, crop and growth-stage labels, disease indicators, and hazards retain their English text fields. Where available, an additive `translations` map associates a field name such as `explanation` or `limitations.0` with an ordered array of message parts. Each part has a stable `key` and a `params` object whose values are strings or numbers. For example, an unavailable forecast period can supply `{"key":"no_upcoming_period","params":{"hours":24}}`. The frontend translates these parts using bundled resources and falls back to the English field if a translation is unavailable. Evidence, thresholds, units, source URLs, and forecast timestamps retain their existing contracts. Switching display language reuses the current weather responses.

The shared language switch stores an explicit English or Hindi choice in the browser. When no explicit choice exists, the frontend can read the authenticated farmer's existing profile preference. The private profile lookup uses the current account token and is canceled when the account changes. Weather requests are independent of the display language and profile preference.

Missing observations and unavailable optional variables are `null`. A measured or forecast zero remains zero. Soil data are model grid estimates. ET₀ is reference evapotranspiration for the reported interval. Actual crop demand and irrigation decisions require additional inputs and separately reviewed advisory rules.

Each cache miss makes one request for current conditions, up to 49 upstream hours, and up to eight upstream days. The extra hour and day cover provider boundary offsets, including the previous-day start observed shortly after midnight in India. The public response still returns 48 hours and seven calendar days beginning today. Successful results are reused by exact numeric coordinate pair, with a default ten-minute TTL and early expiry at local midnight or when forecast coverage is insufficient. The forecast cache holds up to 128 entries per worker and merges concurrent misses for the same coordinates. The in-flight cap of 12 is shared with location search. Workers and replicas maintain separate caches and cooldowns, and a restart clears both. Responses use no persisted or stale fallback. See [backend configuration](CONFIGURATION.md).

`422` covers invalid input, `429` covers application request budgets, provider quota and its per-worker cooldown with a normalized `Retry-After` in seconds, `502` covers unusable responses, upstream HTTP failures without an applicable cooldown, or network failures, `503` covers local forecast request capacity or provider overload with explicit cooldown, and `504` covers a provider timeout. The route uses the shared error envelope and request ID. Provider URLs, bodies, and raw exception details stay out of API errors.

The Open-Meteo free endpoint is for non-commercial use. Published limits are 600 calls per minute, 5,000 per hour, 10,000 per day, and 300,000 per month, subject to the provider's terms and earlier throttling on shared IPs. One HTTP request can consume multiple weighted calls. The bundled query requests more than ten variables, and Open-Meteo counts variables across the current, hourly, and daily sections. A cache reduces repeated reads but does not enforce a deployment-wide quota. Review egress and usage before any hosted release. [Terms](https://open-meteo.com/en/terms) · [Pricing and request accounting](https://open-meteo.com/en/pricing) · [Data license](https://open-meteo.com/en/licence) · [Provider variable counting](https://github.com/open-meteo/open-meteo/blob/main/Sources/App/Controllers/ForecastapiController.swift#L2716-L2733)

## Error responses

Application HTTP and request-validation failures now use an `error` envelope. This replaces the previous framework `detail` response for unknown routes and invalid methods. The HTTP status stays authoritative, and semantic headers such as `Allow`, `WWW-Authenticate`, and `Retry-After` are preserved where applicable. Code that sets exception headers should use trusted application values. CORS exposes `Retry-After` and `X-Provider-Error` alongside request IDs. For weather and market, `X-Provider-Error` is allowlisted by status: `application-rate-limit` or `provider-rate-limit` on 429; `concurrency-limit` or `provider-overloaded` on 503. The JSON envelope remains unchanged. Configured rolling outbound attempt budgets apply only to new provider requests and retries, not cached or joined responses. Browser retry controls honor the deadline without scheduling automatic retries. HEAD and status codes that prohibit response bodies return headers with an empty body.

An unknown route returns HTTP 404 with a response like this.

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "The requested resource was not found.",
    "request_id": "ab12cd34ef5640ab8901cd23ef45ab67"
  }
}
```

Request validation returns HTTP 422. Optional `field_errors` entries contain only a coarse source and issue code. The allowed sources are `body`, `path`, `query`, `header`, `cookie`, and `request`. Codes are `REQUIRED` for a missing input and `INVALID` for other validation failures. The handler deduplicates identical entries and omits field paths, submitted values, and raw validation messages. A server-side response-validation failure returns HTTP 500.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request contains missing or invalid information.",
    "request_id": "4567ab89cd0142ef8345ab67cd89ef01",
    "field_errors": [
      { "source": "query", "code": "REQUIRED" },
      { "source": "body", "code": "INVALID" }
    ]
  }
}
```

| Status | Error code | Meaning |
|---|---|---|
| 400 | `BAD_REQUEST` | The request could not be processed. |
| 401 | `UNAUTHORIZED` | Authentication is required. |
| 403 | `FORBIDDEN` | The caller lacks permission. |
| 404 | `NOT_FOUND` | The route or resource does not exist. |
| 405 | `METHOD_NOT_ALLOWED` | The route does not support the method. |
| 409 | `CONFLICT` | The request conflicts with the resource state. |
| 422 | `VALIDATION_ERROR` | The request failed input validation. |
| 429 | `RATE_LIMITED` | A request or provider quota was reached. |
| 500 | `INTERNAL_ERROR` | An unexpected server failure occurred. |
| 502 | `BAD_GATEWAY` | An upstream service returned an invalid response. |
| 503 | `SERVICE_UNAVAILABLE` | The service is temporarily unavailable. |
| 504 | `GATEWAY_TIMEOUT` | An upstream service did not respond in time. |
| Other | `HTTP_ERROR` | The application preserves the status and uses a generic message. |

Weather and authentication use the shared mappings. Application-wide caller rate limiting remains pending.

### Verified identity

`GET /api/v1/auth/me` requires `Authorization: Bearer <Firebase ID token>`. A successful response contains `uid`, `email` (which may be `null`), and boolean `email_verified`, with `Cache-Control: no-store`. The backend checks the token with Firebase Admin for the configured project, including revocation and disabled-account status. Missing, malformed, expired, revoked, and rejected tokens return a generic HTTP 401 with a Bearer challenge. Production requests with an insecure scheme receive 403. Unavailable or unconfigured verification returns 503 for a well-formed Bearer credential. The account identity is derived from verified claims. Public routes require no token. [Firebase token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens)

### Private profiles

All profile operations require the same Firebase Bearer authentication as `/api/v1/auth/me`. Firestore paths use the verified UID and fixed document IDs. A client never chooses an owner or farm ID. Successful responses carry `Cache-Control: no-store`. GET returns HTTP 200 with a validated record or JSON `null` for a missing profile. PUT creates or replaces the record and returns its committed snapshot with Firestore-assigned `created_at` and `updated_at`. If the store fails, the response uses the standardized 503 envelope. A save whose readback fails may have been committed. Read the profile again to confirm. DELETE for the farm is idempotent and returns `{"deleted":true}` with HTTP 200. It leaves the farmer record in place.

| Resource | Required PUT fields | Optional PUT fields |
|---|---|---|
| Farmer profile | `full_name`, `preferred_language` (`en` or `hi`) | `state`, `district`, `phone`, `years_farming` (integer 0–100) |
| Farm profile | `farm_name`, positive `area`, `area_unit` (`ha`, `acre`, or `m2`) | `coordinates` (latitude and longitude in degrees), `state`, `district`, `locality`, `soil_type`, `soil_measurements`, `irrigation_method`, `current_crops` (up to 12), `growing_season` |

Read-only, ownership, and unknown fields in a PUT body return 422. Farm responses provide normalized `area_hectares` alongside the original area and unit. Soil measurements use `nitrogen_mg_kg`, `phosphorus_mg_kg`, `potassium_mg_kg`, and `ph` (0–14). Blank optional readings remain null. Values represent user-entered soil test readings. Use the OpenAPI schema for field bounds and allowed values. [Owner setup](CONFIGURATION.md#owner-setup-for-private-profiles)

## Request correlation and CORS

The server generates a fresh 32-character lowercase hexadecimal request ID independently of incoming request headers. It returns the ID in `X-Request-ID` and repeats it in the error body when there is one. The application logger records the same ID for unexpected failures and omits the request body, target, credentials, and exception detail. Disable or sanitize access logs in the server and hosting infrastructure separately. The local Uvicorn command disables raw access logging.

Configured origins may preflight GET, PUT and DELETE under the default policy, with `Content-Type` and `Authorization` in addition to browser-safelisted headers. PUT and DELETE are implemented only on the corresponding profile routes. Only the exact paths `/api/v1/crop/suitability`, `/api/v1/crop/soil-health`, `/api/v1/crop/fertilizer-advice` and `/api/v1/market/decision` permit preflight POST with `Content-Type` and browser-safelisted headers. The exact assistant knowledge retrieval and chat paths also allow POST with both `Content-Type` and `Authorization`. Allowed origins can read `X-Request-ID` on application responses, including handled 500 responses. Credentialed CORS is disabled. Disallowed origins receive no origin permission. Starlette returns plain-text preflight responses. Those responses carry a request ID when they pass through the app's request-ID middleware. [Environment configuration](CONFIGURATION.md) · [Starlette CORS middleware](https://starlette.dev/middleware/#corsmiddleware)

Server or proxy failures outside the application boundary, malformed HTTP rejected before routing, and startup failures may have neither an envelope nor a request ID. If a response has already started when a failure occurs, the server cannot change its status or replace it with an envelope. The application records a sanitized failure and the transport can end the response.

## Shared frontend client

The client's native Fetch requests use the validated `VITE_API_BASE_URL`. Paths begin with one `/` and may use unreserved characters in each segment. Absolute URLs, protocol-relative URLs, traversal segments, and embedded queries are rejected. A configured base path is preserved. Use the `query` option for query parameters, including repeated values for arrays. The reusable `requestJson` function accepts an HTTP method, caller-provided headers and an optional JSON body. Requests omit cookies and other ambient browser credentials, refuse redirects, and run once. Explicitly authenticated calls obtain an ID token through the provided Firebase SDK function immediately before sending it to the configured API. Token retrieval is covered by the request deadline.

Each successful result must have a JSON media type, a nonempty parseable body, and the expected shape. Empty successes such as 204 and non-JSON successes fail with `INVALID_RESPONSE` for this JSON client. The validators enforce the five known module IDs, one entry per ID, positive safe-integer feature counts, and a discovery total equal to the sum. Each individual status must match the requested module. The client derives no fixed feature counts from frontend constants.

`ApiError` distinguishes HTTP errors, validation errors, network failures, timeouts, cancellation, invalid responses, and unexpected client failures. It retains the real HTTP status when one was received. It prefers a valid response-header request ID and can use one from a recognized error envelope. Displayable messages come from fixed copy. Empty responses, malformed JSON, HTML, and proxy errors use safe fallbacks. A browser-blocked CORS response can appear as a network failure with no readable HTTP status. A 401 does not trigger a redirect.

The default timeout is 15 seconds and covers waiting for headers and consuming the response body. Pass `timeoutMs` for a specific request and an `AbortSignal` when the caller owns cancellation. The client releases its timer and caller listener after completion. Signals aborted before the request prevent any network call. Caller cancellation returns `CANCELLED`, while a deadline returns `TIMEOUT`.

Use `getApplicationInfo`, `getLiveness`, and `getReadiness` from `api/system`, and `getModules` and `getModuleStatus` from `api/modules`. This example is for future use in frontend code that owns request cancellation.

```ts
import { getModuleStatus } from './api/modules'

const controller = new AbortController()
const weatherRequest = getModuleStatus('weather', { signal: controller.signal, timeoutMs: 5_000 })
// Call controller.abort() if the requesting view goes away before weatherRequest settles.
// Await weatherRequest and handle ApiError in the requesting view.
```

## Connected frontend routes

| Frontend surface | Request | Visible result |
|---|---|---|
| Application header | `GET /health/ready` | Checking, foundation ready, backend not ready, or unable to connect |
| Dashboard at `/` | `GET /api/v1/modules` | Registry module count, total planned features, and each module's registry status and count |
| `/crop`, `/weather`, `/market`, `/schemes`, `/assistant` | `GET /api/v1/{module}/status` | The selected module's registry status and planned feature count |
| `/weather` location selector | `GET /api/v1/weather/locations` | Debounced place and postal-code matches, with administrative context and attribution |
| `/weather` selected location | `GET /api/v1/weather/forecast` | Current conditions, 48-hour and seven-day forecasts, and source and freshness information |

A valid `{"status":"ready"}` describes the foundation at the time of that check. The header uses **Backend not ready** for a 503 with a recognized API error envelope. The client verifies the code and request ID and checks that the ID agrees with the header when present. A generic 503 page, invalid success response, timeout, or failed connection leaves readiness unverified. Validated API traffic during the same incident can establish backend reachability even if the bounded readiness recheck fails, in which case the header says **Backend reachable; readiness unverified**. An explicit API 503 readiness failure retains its own status. The initial probe, one event-driven recovery attempt and manual retry remain bounded. The current backend checks only its own foundation. Its normal readiness response is HTTP 200. The frontend uses neither application info nor liveness for startup.

Each surface has its own loading and failure state. The Dashboard retains its module links on failure. The weather page keeps location controls available if its forecast fails, and other module pages retain their planned-capability descriptions. Counts and backend status appear only after validation. Retry restarts only the failed request. The client aborts obsolete requests and silently discards cancellation. Safe support references come from the validated API error envelope or exposed response header. User-facing messages never display response bodies. Forecast labels follow the provider's published WMO code mapping, and timestamps use the forecast location's timezone. [Weather codes](https://open-meteo.com/en/docs#weather_variable_documentation)

## Reproduce the checks

Run `uv run pytest -q` from `backend/` to exercise application failures with test-only routes. Run `npm test -- tests/api.test.ts` from `frontend/` after activating Node 24 and running `npm ci` for the isolated mocked Fetch checks. Run `npm test` for the full Vitest suite. See the [testing guide](TESTING.md).

## Government Schemes catalog

These public read-only routes extend the Partially available Government Schemes Advisor module. They need no bearer token and return both `en` and `hi` text. The catalog is bundled data and does not query administering authorities at runtime. [Catalog methodology and coverage](GOVERNMENT_SCHEMES.md)

| GET path under `/api/v1/schemes` | Contract |
| --- | --- |
| `/catalog` | Bilingual case-normalized token search via `q` (maximum 120 characters), plus optional `scope` (`central` or `state`), `state` (uppercase catalog code), `category`, and reviewed program `status`. Filters combine with AND. A state filter selects records explicitly covering that state. Search for central schemes separately. The page returns `catalog_version`, `items`, `total`, `limit` and `offset`, sorted by stable scheme ID. `limit` defaults to 10 and accepts 1–25. `offset` defaults to 0 and accepts 0–1000. No matches return an empty page. |
| `/catalog/{scheme_id}` | A complete `scheme` and computed `freshness`, including bilingual claims, eligibility rule data, document guidance, official links, per-claim source IDs and source metadata. An unknown valid ID returns 404. |
| `/filters` | Catalog-backed scopes, categories, program statuses, and bilingual state codes, with the catalog version. |
| `/data/status` | Health of this catalog only. Returns 200 with `available`, `missing` or `invalid`, schema and catalog versions when loaded, record count, covered states, earliest and latest verification dates, review-required count, and bilingual attribution and limitations. |

Catalog lists, details and filters return the shared 503 envelope for missing or invalid local data. Invalid request parameters use the shared 422 response. The source dates record actual verification. The response calculation uses India time and does not alter the recorded dates. Use `freshness.application_status` for the effective window state. Dates and approval still require official confirmation. [Review policy](GOVERNMENT_SCHEMES.md#catalog-service-and-review-policy)

The optional `application_status` filter compares the effective application state, including the freshness rules. The filter response exposes only states currently present in the catalog as `application_statuses`. Catalog cards include the primary benefit and beneficiary description. Detail and filter responses expose `assessment_fields` for the individual scheme and for the directory-wide screening form respectively.

Schema 2 detail records expose required and conditional documents with optional purpose, state or component context, and confirmed source IDs. `document_confirmation` describes outstanding evidence. Application guidance supplies `application_channels`, typed step stages and `application_links`. The link types are `registration`, `direct_application`, `portal`, and `status`. Each link points to a catalog source; `information_url` remains the fallback. Availability comes from `freshness.application_status`. Reachable destinations do not establish open intake.

### Transient scheme screening

| POST path under `/api/v1/schemes` | Contract |
| --- | --- |
| `/eligibility` | Accepts `{"scheme_id":"pm-kisan","facts":{"land_tenure":"owner","income_taxpayer":false}}`. Returns one assessment. An unknown valid ID returns 404. |
| `/recommendations` | Accepts `{"facts":{...}}` and returns the same assessment objects grouped by outcome in stable scheme ID order within each group. An empty facts object is allowed. |

Both endpoints are public, require no bearer token, and return `Cache-Control: no-store` on success. The configured-origin CORS policy permits `POST` and `Content-Type` for these exact paths. Facts are optional, with unknowns omitted or set to `null`. Landholding uses an object with numeric `amount` and `unit` of `ha`, `acre`, or `m2`. The response contains no submitted fact values. It provides bilingual condition texts and sources, role, alternative group, condition state, missing field names, verification date, effective application state and limitations. There are no approvals, scores, profile reads or writes, or external provider requests in this service. [Outcome and review policy](GOVERNMENT_SCHEMES.md#eligibility-rule-foundation)

An official condition or exclusion with `blocks_potential: true` withholds a potential match if it remains unresolved. An already established exclusion still takes precedence over favorable answers. [Outcome rules](GOVERNMENT_SCHEMES.md#eligibility-rule-foundation)

### Private saved schemes

All three routes require a Firebase ID token, select ownership from the server-verified UID, and send `Cache-Control: no-store` on success. Bookmark writes use no body. Configured-origin CORS allows `GET` and `Authorization` on the collection and `PUT` / `DELETE` and `Authorization` on item paths.

| Path | Response and behavior |
| --- | --- |
| `GET /api/v1/schemes/saved` | Returns `items` and `next_after`. The optional `limit` is 1–25 and defaults to 25. Pass `next_after` as `after` to continue in scheme ID order. Each item carries `scheme_id`, original `saved_at`, `catalog_state`, and a current bilingual summary when available. Catalog states are `current`, `removed`, and `catalog_unavailable`. |
| `PUT /api/v1/schemes/saved/{scheme_id}` | Saves one current catalog entry and returns it. Duplicate saves return the original timestamp. Unknown scheme IDs return 404. A concurrent deletion between a duplicate check and readback may return 409. |
| `DELETE /api/v1/schemes/saved/{scheme_id}` | Returns `{"deleted":true}`, including if the bookmark was already absent or the catalog record was removed. |

The backend uses `users/{uid}/saved_schemes/{scheme_id}` in the default Firestore database. The ID appears in the document path and the only stored field is the server-assigned `saved_at`. Stale catalog entries never prevent bookmark removal. Authentication or storage failures use the shared error envelope. The Firestore rules continue to deny browser database access. [Configuration](CONFIGURATION.md#owner-verification-for-private-scheme-bookmarks)

## Assistant knowledge retrieval

The registry reports Partially available. `GET /api/v1/assistant/knowledge/status` is public and returns HTTP 200 with `status: available` and the approved index version, schema, build timestamp, latest source verification date and coverage counts. An absent or unverified release returns `status: unavailable` with `index: null`. Internal paths, failed integrity values, and account status are outside this response.

`POST /api/v1/assistant/knowledge/retrieve` is for controlled integration. It requires a verified Firebase bearer token and a configured index. Use HTTPS in production. CORS is limited to the configured origins and POST with Content-Type and Authorization. Successful requests use `Cache-Control: no-store`. The application keeps the question transient and leaves it out of the HTTP response and application logs.

```json
{
  "question": "मक्का की सिंचाई तमिलनाडु में",
  "language": "hi",
  "crop": "maize",
  "region": {"country": "IN", "state": "IN-TN"},
  "evidence_limit": 2
}
```

Only the question is required. It can contain up to 512 characters, within a 4,096-byte request body. The language preference accepts `en`, `hi` or `hinglish`. Evidence remains in its English or Hindi summary edition. Optional crop context accepts the seven registered crop names. Optional country uses a two-letter code and Indian state context uses `IN-XX`. The evidence limit is a strict integer from 1 to 5 with a default of 5. Sensitive identifiers and extra fields are rejected. Malformed data returns the standard 422 envelope, excessive bodies return 413, failed authentication returns 401 or 403 as appropriate, and a disabled or unavailable index returns 503. Request and response validation use the shared safe error conventions.

| Outcome | Meaning |
| --- | --- |
| `evidence` | The index contains relevant published summaries. |
| `general_guidance_only` | Retrieved guidance lacks enough applicable detail for the requested crop or region. |
| `review_required` | The top evidence carries a source review requirement. |
| `additional_information_required` | A field-specific crop operation needs more inputs. |
| `live_data_required` | One or more validated future module operations are needed. Pure live requests contain no static observations. |
| `insufficient_evidence` | The approved corpus lacks adequate support or the request requires professional field assessment. |

The response carries an opaque `query_id`, detected and requested response languages, bounded evidence and citations, `requirements`, `missing_inputs`, safety flags, index version and the measured evidence budget. Evidence carries stable chunk and source IDs, applicability, crop and geography, stages, limitations, safety and verification metadata. Citation records consolidate publisher references by stable ID. Internal records link to official evidence without inventing a URL for a local file. Only verified locators are returned. Publisher-indexed excerpts omit page and section claims.

Each module requirement names a typed operation and unresolved inputs. Some operations need a fresh result even when their known fields are complete. Mixed requests may return separate educational evidence. Future orchestration needs to validate tool arguments before using them. Evidence and citation records together are limited to 12,288 UTF-8 JSON bytes. Generated agricultural answers, account data access and module tool calls are outside this endpoint's contract. [Retrieval verification](RAG_RETRIEVAL.md#phase-123-runtime-and-citation-integrity)

## Assistant chat

`GET /api/v1/assistant/chat/status` returns `status` (`disabled`, `unconfigured`, `knowledge_unavailable`, or `configured`), `max_input_chars`, and `timeout_seconds`. The public endpoint exposes neither audit details nor provider secrets. `GET /api/v1/assistant/status` continues to report the module registry status and 11 planned features.

`POST /api/v1/assistant/chat` requires the user's existing Firebase bearer token, a JSON body of at most 4 KiB, and HTTPS in production. Configured frontend origins may send `Content-Type` and `Authorization`. The server verifies identity and revocation. Successful responses use `Cache-Control: no-store`.

```json
{
  "question": "What is reference evapotranspiration?",
  "language": "en",
  "client_request_id": "96c11c04-1337-49bb-aaac-45a01e15ee54",
  "privacy_acknowledged": true
}
```

Use `auto` (default), `en`, `hi`, or `hinglish`, with optional known `crop` and coarse `region` as in evidence retrieval. Generate a new v4 request ID for a manual retry. The ID deduplicates requests for the authenticated user during the process-local minute window. The body rejects extra fields, including caller-supplied evidence, profiles, system prompts, model IDs or tool definitions.

A successful result includes `status`, `language`, a nullable localized `message`, `claims`, `citations`, `safety`, `requirements`, `missing_inputs`, `module_links`, and nullable provider token `usage`. Each claim carries an evidence ID, reviewed summary text, approved citation IDs, crop tags, applicability scope, safety flags and limitations. The server resolves both published claim text and citation metadata from the verified context. The message can identify information needed for field-specific follow-up. Safety flags reflect agricultural intent and the guidance shown. Numeric token metadata is optional.

| Outcome | Meaning |
|---|---|
| `answered`, `mixed` | Reviewed claims have context-scoped citations. Mixed results also retain missing current or field inputs and module links. |
| `live_data_required`, `additional_information_required` | Use the indicated module or supply the relevant context. |
| `limited_evidence` | Available evidence or provider output could not support a grounded answer. |
| `greeting`, `navigation` | Local responses for simple greetings or explicit module navigation. |
| `privacy`, `policy`, `safety`, `emergency` | Local boundary response. Revise private or unsupported requests, or seek the indicated help. |

The shared error envelope covers 401 for invalid sign-in, 409 for a duplicate or active request, 413 for an oversized body, 422 for invalid input, 429 for usage limits, 503 for unavailable knowledge or generation, and 504 for a timeout. Where available, quota responses include a bounded `Retry-After`. Server-observed disconnects cancel outstanding work. The browser permits manual retry and never silently retries provider calls. [Configuration](CONFIGURATION.md#gemini-developer-api)


### Conversation context and private history

Chat accepts an optional UUIDv4 `temporary_id` or `conversation_id`, and an explicit boolean `use_farm_context`. Omit both identifiers for a standalone turn. A temporary identifier is scoped to the authenticated UID. A saved identifier must resolve within that same owner's Firestore collection. `context` in the reply contains approved applied fields, origins (`current`, `conversation`, `farm`), missing fields and farm availability. `context_updated` acknowledges a context-setting statement. `clarification` asks the farmer to resolve an ambiguous reference.

`persistence` is `temporary`, `saved` or `not_saved`. A recoverable write failure also sets `save_retryable`. Retry saving with the same request ID and original body plus `save_only: true`. That mode returns the previously saved turn or attempts to finish the pending write. It never reissues generation. A provider 429 may return the safe `X-Assistant-Error: provider-quota` header. A history dependency 503 may return `X-Assistant-Error: history-unavailable`. Configured origins can read those headers.

| Method and route | Result |
|---|---|
| `GET /api/v1/assistant/conversations` | Title page with `items` and nullable `next_after`. Accepts `limit` (1–10) and `after` (the last returned UUID). |
| `POST /api/v1/assistant/conversations` | Creates an empty saved conversation. Returns HTTP 201 with UUID, nullable title, timestamps and turn count. |
| `GET /api/v1/assistant/conversations/{id}` | Returns metadata, up to ten chronological turn pairs, and nullable `next_before`. Use that value as `before` for earlier turns. Each stored turn includes a snapshot of its citations and any `review_citations` IDs. |
| `PATCH /api/v1/assistant/conversations/{id}` | Renames an owned conversation with a private `title` up to 80 characters. |
| `DELETE /api/v1/assistant/conversations/{id}` | Deletes the owned conversation and embedded messages atomically. Returns `{"deleted": true}`. |

All history routes require verified Firebase identity and Firestore Admin access. Successful private responses use `Cache-Control: no-store`. Unknown or non-owned conversations return 404. Active reservations, mismatched retry inputs and capacity limits return 409. History cannot be accessed from Firestore in the browser. [Storage and resource limits](AI_ASSISTANT.md#private-conversations-and-farm-context)

### Assistant speech

Each valid reply may include a short-lived, owner-scoped `narration_id`, generated without calling Gemini. Narration is requested only after the user selects Listen and has accepted the versioned Gemini acknowledgment. `POST /api/v1/assistant/chat/speech` accepts either that ephemeral reference or an owned `conversation_id` and `turn_id` for a saved answer. The client prefers the durable saved conversation and turn reference whenever a reply was saved. The server checks Firebase identity, resolves the answer from the owner's saved Firestore conversation when needed, and sends only validated answer content and fixed narration instructions to Gemini. It never accepts arbitrary text. Temporary chats remain non-persistent. The response is bounded `audio_base64` WAV with `Cache-Control: no-store`. HTTP 429 includes `Retry-After` for provider quota/cooldown. HTTP 422 can identify content exceeding the existing narration length budget (`speech-content-limit`). HTTP 502 indicates invalid provider audio, 503 indicates unavailable provider/configuration or saved-history access, and 504 indicates provider timeout. Provider overload responses include a bounded `Retry-After`. Error responses never include provider bodies. Gemini is the only Assistant read-aloud provider; the browser does not fall back to device speech. The frontend reuses up to three audio clips in memory during the current session.



### Read-only agricultural evidence in chat

`POST /api/v1/assistant/chat` accepts an optional `tools` object. It accepts one weather location input (`weather_location`, `coordinates`, or explicit `use_farm_location`), existing Crop `crop_site`, `soil`, and `fertilizer` bodies, exact Market `market` filters and optional `decision` inputs, and the reviewed `scheme_id`, `scheme_query`, `scheme_scope`, `scheme_category` and `eligibility` fields. Date ranges use the existing Market bounds. An eligibility payload requires a scheme identifier. The server chooses the operation from the allowlist. Unknown fields and invalid types are rejected. Selecting a saved farm location requires owner verification and does not imply consent to reuse it in another request.

Each answer may include `tool_results` with one result per operation, up to three results. `module_answer` represents an evidence-backed module response without reviewed prose claims. `mixed` includes approved static claims plus module results or remaining requirements. A result supplies `evidence_id`, `operation`, `status`, `title`, `facts`, `sources`, `observed_at`, `retrieved_at`, `valid_until`, `timezone`, `public_place`, `freshness`, and `limitations`. Weather results may carry a validated public city and state for follow-ups. Saved farm and coordinate inputs leave that field null. Weather results can include a short, localized `summary` derived from the validated forecast and advisory evidence. Facts carry a label, nullable value and nullable unit. Exact market decimals are strings. Null fields indicate unavailable information. `observed_at` carries a calendar date or offset-bearing timestamp. Stable result states are `available`, `missing_inputs`, `ambiguous`, `blocked`, `unavailable`, `no_data`, and `stale`. Partial results return HTTP 200 and retain individual statuses. Auth, request framing and hard request limits retain their existing HTTP errors.

### Grounded Market Insights

`POST /api/v1/assistant/market-insights` requires a verified Firebase bearer token, a fresh UUID4 `client_request_id`, `privacy_acknowledged: true`, `language` (`en` or `hi`), and `selection`. Selection accepts exact public market labels and a `series_id`, an optional paired `start_date` and `end_date`, and `horizon_days`. The request does not accept prices, source claims, personal expenses or profile data. It uses the shared 4 KiB framing limit and the existing narrow Assistant CORS policy.

Replies carry `status` (`generated`, `fallback`, or `no_evidence`), an optional safe `reason`, up to four evidence results, and `selected_evidence_ids`. A generated reply identifies the original server-validated results Gemini selected and ordered. Gemini does not author new price, forecast or decision claims. The client validates that selected IDs are unique and belong to the current market response. The reason distinguishes provider overload, transport or response failures, provider quota, shared application limits, server configuration, market feed availability, and insufficient evidence. An optional `retry_after_seconds` tells the UI when to allow a manual retry. A hard user quota can return HTTP 429 with `Retry-After`. The browser never automatically repeats an insights request. The backend can make one bounded retry after Gemini returns HTTP 503, using the same request deadline and counting both attempts against the shared limits. On provider rejection or insufficient evidence, deterministic Market Insights remain available.
