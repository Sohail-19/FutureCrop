# Market data acquisition

Phase 8.1 captures and checks source-attributed wholesale mandi data outside FastAPI. The runtime registry remains planned for Market Intelligence. Price capture, a queryable market store, and forecasting have separate acceptance requirements.

## Official sources

| Source | Documented access and coverage | Phase 8.1 decision |
| --- | --- | --- |
| Data.gov.in current daily mandi prices | DMI publishes AGMARKNET wholesale minimum, maximum and modal prices. The official resource documents an HTTPS API with JSON, CSV and XML. The API exposes state, district, market, commodity, variety and grade filters. No historical date-range parameter is documented. [Resource](https://data.gov.in/resource/current-daily-price-various-commodities-various-markets-mandi) · [Official API contract](https://www.data.gov.in/backend/dataapi/v1/swagger/9ef84268-d588-465a-a308-a864a43d0070) | Primary source for latest snapshots. Archive each acquisition to retain its observed dates. |
| Data.gov.in variety-wise resource | DMI lists daily granularity and identifies the current-price web service as its source. The metadata reviewed gives no file size or verified historical range. The interactive resource returned Access Denied in the local browser. [Variety-wise resource](https://data.gov.in/resource/variety-wise-daily-market-prices-data-commodity) | Secondary discovery path. A separately usable multi-year extract was not established. |
| AGMARKNET official reports | DMI reports describe free public access to historical mandi prices and arrivals, including date-wise and market-wise queries. The public pages loaded, but their state, market and commodity selectors did not populate in the browser. No historical export could be verified from this environment. [Date-wise commodity report](https://agmarknet.gov.in/datewisespeccommdodityinput) · [Market-wise daily report](https://agmarknet.gov.in/marketwisedailyreportinput) · [DA&FW annual report](https://www.agriwelfare.gov.in/Documents/AR_Eng_2024_25.pdf#page=151) | Preferred historical path. A bounded CSV import accepts reports obtained through the official export workflow. Obtain the report file and confirm its date range, fields and reuse terms before release. |
| e-NAM live prices and trade details | The public e-NAM interface covers participating mandis and has distinct trading and arrivals measures. No supported bulk history/API contract or reuse grant for this feed was verified. The requested www host failed certificate validation in the local probe. [Live price interface](https://enam.gov.in/web/dashboard/live_price) · [Trade report](https://www.enam.gov.in/web/trading-details) · [Portal manual](https://enam.gov.in/web/docs/eNAM%20Portal.pdf#page=9) | Reference only. Keep these records separate from DMI daily wholesale series. |

The daily resource ID is `9ef84268-d588-465a-a308-a864a43d0070`. The contract documents a maximum of **1,000 records per request**, `offset` and `limit`, `filters[state.keyword]`, and `filters[district]`, `filters[market]`, `filters[commodity]`, `filters[variety]` and `filters[grade]`. The public test key is documented for up to 10 rows. A persistent per-account request quota and a guaranteed refresh hour were not published in the reviewed contract. Expect market-level reporting gaps and possible corrections within a daily snapshot.

The daily API declares the Government Open Data License – India. Redistribution of that resource is subject to its terms. Include the DMI provider, Data.gov.in resource title and URL, retrieval date, the license link, and a description of any filtering or transformation. Avoid any implication of government endorsement. AGMARKNET’s website policy permits free, accurate reproduction with acknowledgment, subject to restrictions on misleading or derogatory use. Third-party material requires permission from its copyright holder. Review each exported report for its applicable terms and any third-party material. The presence of legacy files or matching field names establishes no release rights. [Government Open Data License – India](https://data.gov.in/Godl) · [AGMARKNET website policy](https://agmarknet.gov.in/websitepolicy) · [Publication review](publication-review.md)

## Owner setup and commands

1. Sign in or register on the production [Data.gov.in portal](https://data.gov.in/). Open **My Account** and choose **Generate API Key**. The [official OGD help](https://data.gov.in/help) links to registration and API-key instructions.
2. Store the owner key as `FUTURECROP_OGD_API_KEY` in the ignored `backend/.env`, using [the example](../backend/.env.example) for the variable name, or supply it through a process secret. The offline CLI and FastAPI daily market routes read it. FastAPI startup and frontend builds work without it.
3. From `backend/`, run a focused capture. Use the provider's exact text labels. Public test access can be used for a single explicitly incomplete sample. Keep routine collection on the owner's key.

```sh
uv run --locked python -m offline.market_data daily \
  --state Punjab --commodity Wheat --page-size 250 --max-pages 20
```

For historical work, start with one pilot series at a time. Use the AGMARKNET price-and-arrival report UI to request date ranges or individually dated exports. Prioritize wheat in Punjab/Haryana, paddy in Uttar Pradesh/Bihar, soybean in Madhya Pradesh and onion in Maharashtra as collection targets. Keep rice and paddy separate and retain observed variety and grade. These are collection priorities with unverified historical depth. Aim for three to five years and measure actual coverage before expanding the collection.

Import an original official CSV after confirming the report location, dates, and retrieval time. The command below shows the argument format. Use the dates and timestamp for the actual export. The input file must be an official UTF-8 CSV with the required headers.

```sh
uv run --locked python -m offline.market_data import-export /path/to/official-report.csv \
  --report-url https://agmarknet.gov.in/datewisespeccommdodityinput \
  --from-date 2024-10-01 --to-date 2024-10-31 \
  --retrieved-at 2026-12-14T02:00:00+05:30 --commodity Wheat
```

Files are kept under the ignored `backend/offline/market_data_raw/` directory. The archive records the official source and publisher, governing license status, secret-free parameters, UTC retrieval time, count and status for each fetched page, SHA-256 of the original files and generated outputs, and whether the API pagination completed. Manual exports have no verified pagination total. An identical capture with the same acquisition parameters reuses its immutable bundle after verifying checksums. Failed downloads and capped incomplete queries leave no published bundle. The explicit sample option keeps one page and labels it incomplete. Acquisition uses sequential HTTPX requests, bounded bodies and deadlines, at most two retries for transient errors, and bounded handling of `Retry-After`.

```sh
uv run --locked python -m offline.market_data verify offline/market_data_raw/<bundle-id>
```

## Observation contract and screening

The raw files preserve original values and headers. The serialized observations preserve the reported date, state, district, market/APMC and its identifier if present, commodity, variety, grade, minimum/modal/maximum price, currency, price unit when known, arrival quantity and arrival unit when reported, provider, and retrieval timestamp. Each observation points to the original data file and its one-based data-record position, excluding the CSV header. Decimal prices are encoded as strings to avoid floating-point rounding.

DMI describes its standard prices as rupees per quintal and standard arrivals in tons, while its operations manual also specifies that some varieties use a per-number price. The daily payload has no per-row unit field. Accordingly, the sample records carry INR with an unknown denominator. Explicit units in source fields or price headers can be preserved by the importer. Phase 8.1 applies no price conversions. Modal price is the reported wholesale mode, not an arithmetic mean, retail price, MSP or guaranteed transaction price. [AGMARKNET data entry SOP](https://www.agmarknet.gov.in/DailyDataEntry/Docs/SOP_DEO.pdf#page=6) · [NIC AGMARKNET manual](https://www.agmarknet.gov.in/DailyDataEntry/UserManual.pdf#page=11)

Coverage reports include invalid or inconsistent prices, missing fields, exact duplicate rows and conflicting values for the same series and date. A series retains state, district, market, commodity, variety, grade, currency and price unit, including market code when supplied. The report counts calendar days without a report between a series' first and last observations and the longest such gap. Market closures may contribute to those gaps. Missing reports stay absent; a reported zero arrival remains zero. No averaging, interpolation or forward-filling is performed. The candidate screen flags complete series identities with at least 300 reporting dates over at least 730 elapsed days, no conflicting dates, and no internal gap over 45 days. This is an initial review threshold. Source access and chronological evaluation still determine eventual forecasting eligibility.

## Measured coverage

The implemented daily adapter received **HTTP 200** on 14 December 2026 IST using the explicitly documented public test access. Its first-page sample captured **10 valid rows**, all dated **13 December 2026**, covering 8 commodities, 4 states, 4 state/district pairs, 4 markets, 6 varieties, 5 grades and 10 series. The original JSON was **6,790 bytes**. The provider reported **9,237 in total** for the unfiltered query. The captured sample has zero exact duplicates, conflicting series dates, invalid prices or order violations. All ten rows lacked a market code, price denominator and both arrival fields. A separate Punjab wheat probe returned HTTP 200 with zero rows for that query. This evidence concerns the daily snapshot rather than total historical coverage. No forecasting candidate passed the coverage screen. Acquiring a usable multi-year export remains blocked on supported access to the official reports or a publisher-provided extract with documented terms.

### Retained legacy files

Read-only inspection of `backendPrice/data/prices.db` (11,317,248 bytes) found **71,169** records, of which **48,076** are synthetic and **23,093** are flagged observed. The flagged rows match the retained CSV (1,878,859 bytes) after parsing dates and prices. The supplier, original export and rights for this particular copy remain unresolved. The schema has names and variety/grade fields but no market IDs, currency, price units or arrivals. The flagged rows cover 27 states, 407 state/district pairs, 1,301 state/district/market combinations, 234 commodities and 12,279 labeled series over seven dates from 27 July to 2 August 2023. Exactly one series spans all seven dates. The flagged rows contain no missing schema fields or invalid dates. There are 34 flagged rows with a non-positive price and 28 with misordered price triplets. Neither flag group contains exact duplicates or conflicting series-date keys on its own. Combining both groups yields **7,076 conflicting series-date keys** after normalizing dates, which is another reason to keep the synthetic rows excluded.

The legacy simulator generates backward random walks. The legacy trainer averages different varieties and grades and uses four lag features plus weekday and month, with a random split. Serving builds a padded value window from rows that can include synthetic data and supplies no calendar features. The trainer writes different artifact names to a different path from the serving code. The 15 retained joblib files stayed unopened, so the actual artifacts' fitted feature definitions and forecast performance remain unverified. [Legacy trainer](https://github.com/Sohail-19/FutureCrop/blob/58219d39523292030cd47684cc5f216f6244cc59/backendPrice/train_contextual.py#L55) · [Legacy inference](https://github.com/Sohail-19/FutureCrop/blob/58219d39523292030cd47684cc5f216f6244cc59/backendPrice/app.py#L224)

## Phase 8.2 market read model

### Historical access and reuse

The owner confirmed they personally downloaded the retained datasets from sources they considered reliable. Read-only comparison found exact normalized multiset parity between the **23,093** original CSV rows and the SQLite records marked observed. The original publisher, export identifier, price currency and denominator, and redistribution terms remain unverified. The importer accepts only the retained CSV's exact SHA-256 and header. It never reads the mixed legacy database. All **48,076** simulated rows are excluded from processing, evaluation, and serving. Thirty-four original rows have a non-positive price, including all 28 rows that also violate price order. The importer retains their source evidence in quarantine and accepts **23,059** legacy rows. Both originals remained unchanged.

| Historical source | Access and measurement evidence | Result |
| --- | --- | --- |
| CEDA Agri Market Data | CEDA attributes the underlying wholesale market data to DMI and describes national coverage since 2000/2001 with monthly updates. The API documents a bearer token, commodity IDs, census state/district IDs, market IDs, and date inputs for daily market observations. Its market response has separate min, modal, and max values. It supplies no variety, grade, currency, unit, or arrivals in the documented market-price response. The dashboard labels its displayed price in rupees per quintal. That label alone cannot establish a denominator for all API rows. A numeric quota was unavailable in the reviewed documents. | The documented API returned HTTP 401 without an owner token. The public dashboard loaded and accepted a Punjab/Ludhiana wheat query from 1 January 2022 through 30 October 2025, though the export control did not render for that selection. A follow-up browser load saw HTTP 500 on data requests. The portal's linked methodology README returned HTTP 404. No authorized historical file was obtained from CEDA. [Portal](https://ceda.ashoka.edu.in/data-portal/) · [Dashboard](https://ceda.ashoka.edu.in/agmarknet) · [API contract](https://api.ceda.ashoka.edu.in/documentation/) |
| DMI/AGMARKNET fallback | The official date-wise commodity report is a separate avenue to primary observations. | The page returned HTTP 200 and kept the state selector in its loading state. Its data requests to the official API failed in the browser, so a date-range export could not be obtained. [Official date-wise commodity report](https://agmarknet.gov.in/datewisespeccommdodityinput) |
| Retained original CSV | One owner-retained week of labeled wholesale price records. Known dates and prices are preserved. | Seven historic reporting dates, from 27 July to 2 August 2023, with 23,059 validated rows. Currency and unit remain unknown. |

The owner-authorized Data.gov.in capture on 14 December 2026 IST returned **HTTP 200** with **100 valid rows** for 13 December 2026, across 9 states, 22 state/district pairs, 25 markets and 53 commodities. The original JSON is 41,061 bytes, and the response reported 9,237 total records for the unfiltered query. The single-page capture is deliberately incomplete. All 100 rows lacked market identifiers, price denominators and arrival values/units. INR is supported by DMI reporting documentation. The denominator remains unknown for both retained OGD bundles. No prices in the local snapshot were converted. The recommended next historical query, once access is available, is the same bounded CEDA wheat pilot. Expand to priority crops and markets only after measuring completeness.

### Normalization and quarantine rules

States, districts, markets, commodities, varieties and grades use stable SHA-256 identifiers. Labels are normalized for case, whitespace and Unicode NFC, with explicit Orissa/Odisha, Uttaranchal or Uttrakhand/Uttarakhand, and Soyabean or Soya Bean/Soybean aliases. The pipeline preserves the original recognized provider fields and their labels with a checksum, file name and one-based record position. It uses exact administrative paths for name-based markets and namespaces provider market and commodity IDs where available. Paddy, rice, varieties, grades and different price definitions remain distinct. Unknown or nonspecific varieties and grades stay visibly unresolved, and ambiguous series are isolated by source kind. Legacy and CEDA price definitions stay separate from the official DMI reporting series.

INR prices with a verified kilogram, tonne or quintal denominator can be represented exactly as INR per quintal. Kilogram amounts are multiplied by 100 and tonne amounts by 0.1. Values with an unknown denominator or currency retain their original prices. Unsupported units stay separate with a quality finding. Unsupported explicit currencies enter quarantine. Original arrivals and their units stay paired. Zero remains an observed zero, and absent arrival quantities remain null.

An observation's identity is its canonical series plus its ISO date. The series includes market, commodity, variety, grade, currency, price denominator and price definition. Equivalent min/modal/max and arrival tuples share one observation with links to all original records. Different tuples for the same identity are all quarantined. Invalid dates, missing identity fields, invalid prices and order violations remain distinguishable from market prices through the quality findings and source records. Coverage counts dates without a validated price inside each series' reporting span. These gaps can include absent reports, quarantined records and non-reporting days. The pilot supplied no verified closure calendar. The importer makes no inferences about closures and creates no prices for missing dates.

### Building and checking a snapshot

Run from `backend/` using the locally retained Phase 8.1 and 8.2 captures.

```sh
uv run --locked --offline --no-sync python -m offline.market_data build \
  --legacy-csv ../backendPrice/models/Price_Agriculture_commodities_Week.csv \
  --bundle offline/market_data_raw/dacb33b24c957887259ae68ec4f0ef852b1e2fa3b9b7d1890a5f37c08fe545ae \
  --bundle offline/market_data_raw/bc65fab40662379b169cdc79f4f2ee6d743ce3afa52a54c196dafdb8efcc357d
```

For a future CEDA pilot, obtain owner-authorized access through the published API. Save the documented `commodities`, `geographies`, `markets` and `prices` response bodies in `offline/market_data_raw/<pilot>/` as `commodities.json`, `geographies.json`, `markets.json`, and `prices.json`. Use one commodity and district per capture, with price queries restricted to selected market IDs. Add a `capture.json` with `commodity_id`, `state_id`, `district_id`, `from_date`, `to_date`, and a timezone-aware `retrieved_at`. Keep keys, authorization headers and request URLs out of the files. Pass the directory as `--ceda-capture offline/market_data_raw/<pilot>`. Parsing was verified against offline fixtures derived from the published schema. An authenticated live response fixture is still needed to verify exact contract parity.

Dataset IDs include the schema version, normalization recipe version and sorted input IDs. Each source entry holds its source checksums, terms, attribution and relevant acquisition metadata. The output records the build timestamp and reports freshness as of the newest evidence date. Pass the same timezone-aware `--built-at` to compare two independent builds byte for byte with the same inputs and SQLite version. Existing content-addressed snapshots pass integrity checks before reuse. New builds are verified with SQLite quick and foreign-key checks before atomic publication to their local path. Readers open snapshots in immutable read-only mode.

| Tables | Purpose |
| --- | --- |
| `dataset_versions`, `data_sources` | Dataset and schema versions, build time, evidence date, checksums, acquisition metadata, and source-use controls |
| `locations`, `markets`, `commodities`, `varieties`, `grades`, `series` | Canonical dimensions and comparable market series |
| `market_prices`, `source_records`, `observation_provenance` | Deduplicated prices, original labels and source record pointers |
| `quality_findings`, `series_coverage` | Validation, duplicate and conflict evidence, and per-series statistics and eligibility |

Indexes cover dates, state and district, market names, commodity, variety and grade, and market/commodity/variety/grade lookup. The price primary key supports date-ordered reads of a single series. Stable relational keys use compact binary hashes. Prices are stored as exact decimal strings.

### Measured snapshot and forecasting screen

The SQLite build from the retained week and the two OGD captures is **37,085,184 bytes** (35.37 MiB), schema version 1. It contains **23,203 source records**, **23,167 canonical prices**, **23,169 provenance links**, **12,368 series**, **1,325 market identities**, **418 locations**, and **245 commodity identities**. There were 34 invalid original legacy rows, two equivalent observations across the two OGD captures, and zero conflicting series dates. The snapshot has eight distinct dates across its sources, with **no verified price-unit observations**. Across all series there are 10,258 dates without a validated price inside their individual spans. The longest within-series gap is five days. There were no verified closures.

The sample snapshot passed integrity checks, an independent byte-identical rebuild and repeat-ingestion verification. The complete backend and offline suite passed 356 tests, including 15 focused read-model tests.

Per-series statistics include date bounds, observation count, reporting proportion, missing days, longest gap, duplicates, conflicting dates, unit coverage, min/median/max modal price, median absolute deviation (MAD), month-by-year coverage and chronological holdout counts. For at least 20 observations and nonzero MAD, potential outliers exceed six MADs from the median. These flags retain the observation.

| Use | Technical screen | Eligible in the current snapshot |
| --- | --- | ---: |
| Latest price display | Verified INR/quintal denominator and most recent observation within seven days of the evidence date. Use rights are checked separately. | 0 |
| Historical visualization | Verified comparable unit, at least 30 reports over a span of 90 calendar days. | 0 |
| Seasonal analysis | Verified comparable unit, at least 730 calendar days, at least 40% reporting density, a gap of at most 90 days, and evidence in every calendar month across at least two years. | 0 |
| Forecast evaluation | Verified comparable unit, resolved variety and grade, at least 1,095 calendar days and 550 reports, at least 55% reporting density, no gap over 45 days, no unresolved conflicts, and at least 365 training and 90 held-out observations with the last 180 calendar days held out. Source rights and agronomic suitability remain separate checks. | 0 |

The most complete legacy series is Roorkee, Haridwar, Uttarakhand, Potato / Other / FAQ, with seven consecutive reports and original modal values from 1,200 to 1,500 in an unknown unit. Sixty-three series have six reports. The full week is useful for checking ingestion and indexing. Multi-year daily data with verified measurement definitions is required before selecting a Phase 9 forecasting candidate.

### Source rights and deployment

| Source | Local processing | Public display | Raw or snapshot redistribution | Model training and publication |
| --- | --- | --- | --- | --- |
| Owner-retained CSV | Authorized by owner for local review and ingestion | Hold | Hold pending exact source and rights | Hold pending provenance, measurements and eligibility |
| Data.gov.in daily source | Permitted under GODL–India | Conditional on verified units, attribution and owner approval | Conditional on GODL–India and owner approval | Review source attribution and measurement suitability before training or publication |
| Official AGMARKNET CSV | Review the specific report and its terms | Conditional on valid measurements, acknowledgment, accuracy and applicable rights | Verify the report and third-party permissions | Review exact source rights and measurements |
| CEDA API | Non-commercial use under CEDA's terms | Non-commercial use with required written credit and bottom-right CEDA logo, subject to verified measurements | Confirm standalone redistribution before sharing a database | Review methodology and obtain confirmation on publication of model outputs and artifacts |

CEDA requires its prescribed dataset citation, a textual attribution to the Centre for Economic Data & Analysis at Ashoka University, the visualization credit, and no implied endorsement. Any proposed logo use goes through the publication asset review. [CEDA API terms](https://ceda.ashoka.edu.in/api-terms-conditions/) · [Government Open Data License – India](https://data.gov.in/Godl) · [AGMARKNET website policy](https://agmarknet.gov.in/websitepolicy)

Raw captures, the mixed local snapshot and any derived reports stay Git-ignored. For a future release, build a separate snapshot exclusively from individually approved sources, bundle the frozen database and notice with the backend deployment, and verify its digest and schema during build or startup. Refresh by deploying a newer artifact. The backend can open it read-only on ephemeral free-tier storage without a writable persistent volume. Host image size, memory, startup and query latency still require measurement on the selected tier. Market Intelligence remains Planned.

## Phase 8.3 market API

The runtime market module serves the official daily feed and a separately configured immutable history snapshot. The provider protocol, observation validation, normalization and SQLite checks are shared with the offline tools. Acquisition, archival, signing off sources and database creation stay outside the request path. Running the backend requires only the application source and its existing dependencies.

### Daily price measurements and freshness

The exact Data.gov.in contract for resource `9ef84268-d588-465a-a308-a864a43d0070` documents the daily wholesale series, filters and pagination. It provides no denominator for the price fields. The DMI reference describes standard prices in rupees per quintal and exceptions for varieties priced by number. Those references establish INR reporting and leave the exact daily rows' denominator unverified. Live observations keep the original amounts and an unknown price unit unless the record explicitly supplies a compatible unit. Legacy observations retain unknown currency and denominator. No cross-market comparisons or conversions use the unverified values. [Exact Data.gov.in contract](https://www.data.gov.in/backend/dataapi/v1/swagger/9ef84268-d588-465a-a308-a864a43d0070) · [DMI data entry SOP](https://www.agmarknet.gov.in/DailyDataEntry/Docs/SOP_DEO.pdf#page=6) · [NIC reporting manual](https://www.agmarknet.gov.in/DailyDataEntry/UserManual.pdf#page=11)

One process stores up to 64 successful pages in least-recently-used order and permits up to six distinct concurrent provider fetches. Matching requests share work even when one caller disconnects. The cache includes filters, provider offset and page size. The default reuse duration is 300 seconds. On failure, an otherwise expired page with observations can be returned for up to an additional hour with `cache: "stale_fallback"` and its original reporting and retrieval timestamps. Genuine empty successes can be cached during the normal TTL. Upstream failures never create successful entries. A bounded retry handles transient failures, and rate limits honor a parsed provider `Retry-After` when available. The application does not persist live query results or call Data.gov.in at startup.

### Local verification and deployment gates

Run from `backend/` with the owner key already in the ignored dotenv file. Replace the snapshot path with your approved local file for inspection.

```sh
export FUTURECROP_MARKET_SNAPSHOT_PATH=offline/market_store/113fd9721af8b9053053a5674e821637acafbda4dbf02527237ed752498327fa.sqlite3
uv run --locked --offline --no-sync uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-proxy-headers --no-access-log
```

1. Request `http://127.0.0.1:8000/api/v1/market/prices/latest?limit=20` twice. Expect HTTP 200 with source attribution, the actual reporting date and a stable `retrieved_at` across a cache hit. The page can legitimately contain fewer records than its limit.
2. Request `/api/v1/market/series?state=Uttarakhand&market=Roorkee&commodity=Potato`. Copy its series ID. With that ID, query `/api/v1/market/prices/history` using `start_date=2023-07-26`, `end_date=2023-08-03` and `limit=3`. Expect seven total reports across the window, two missing dates, and a page of three observations in chronological order.
3. Query `/api/v1/market/data/status`. The mixed snapshot shows `local_only`, 23,167 prices, 12,368 series, and zero seasonal or forecasting candidates. Daily results do not update the versioned snapshot.
4. In production configuration, a correct checksum for the mixed snapshot still yields `production_blocked` and HTTP 503 from history, historical filters and series. A deployable snapshot needs explicit approval, its own pinned SHA-256, and only supported public sources and verified INR/quintal observations. Verify that `/health/ready` still succeeds. See [production settings](CONFIGURATION.md#market-data).

The 14 December 2026 IST smoke test used the configured owner credential. A daily page returned 20 observations for 14 December. A repeat used the cache. A second exact-label query returned one matching observation. The distinct provider and snapshot scopes stayed separate. Local history returned the seven observed Roorkee potato dates with two unfilled boundary days. The production smoke rejected the actual restricted snapshot with its correct digest. No authorized CEDA token or permitted CEDA capture was available. The historical depth, measurement verification, source permissions and eligible deployment snapshot remain open requirements. [API routes and response details](API_CONTRACTS.md#market-intelligence-data)

## Phase 9.1 historical resolution

The retained 23,093-row legacy CSV matches Ansh Tanwar's public Kaggle v12 archive byte for byte after normalizing CRLF to LF. The original CRLF member has SHA-256 `e0e57f428b4bb2a5e10d3df5e2204ee1279624bb4ca7c113b7cd8ef291f57e8a`. The retained LF copy has SHA-256 `6cb065ec7df3a08c10d4267827d88b02753ddc26654ffd51531349f38d6a43c3`. This identifies the published copy the owner retained. The upload describes daily wholesale minimum, maximum and modal prices in INR per quintal and cites GODL–India. Keep the original seven reporting dates in the local snapshot. The original DMI export details and publication approval remain unresolved. The 34 invalid original records remain quarantined and the 48,076 synthetic SQLite rows remain excluded. The crop training CSV and weather CSV contain no additional historical market-price records. [Tanwar dataset v12](https://www.kaggle.com/datasets/anshtanwar/current-daily-price-of-various-commodities-india/versions/12)

| Historical route | Phase 9.1 evidence |
| --- | --- |
| CEDA at Ashoka University | Its documented commodities endpoint returned HTTP 401 without a token. No owner token or permitted capture was present. Owners can enter their email and organization on the registration page, select **Request OTP**, enter the six-digit email code, and select **Verify & Generate Key**. Authorize the bearer token privately in the published Swagger UI, then save only the documented response bodies and the capture metadata described in Phase 8.2. Keep the token and request headers out of the capture. [Registration](https://api.ceda.ashoka.edu.in/) · [API contract](https://api.ceda.ashoka.edu.in/documentation/) · [Use terms](https://ceda.ashoka.edu.in/api-terms-conditions/) |
| AGMARKNET official date-wise report | The public report returned HTTP 200. Its browser data requests failed and the state selector stayed in its loading state. No historical export was obtained through that interface. [Date-wise commodity report](https://agmarknet.gov.in/datewisespeccommdodityinput) |
| Data.gov.in | The reviewed production API exposes current daily rows and exact market filters. The related variety-wise catalog entry establishes daily granularity, with no usable multi-year date-range interface verified in this check. [Current API contract](https://www.data.gov.in/backend/dataapi/v1/swagger/9ef84268-d588-465a-a308-a864a43d0070) · [Variety-wise catalog](https://data.gov.in/resource/variety-wise-daily-market-prices-data-commodity) |
| NABARD and IISc research files | The study documents original AGMARKNET CSVs and a separate dataset with spline-imputed series. Its published raw-file folder returned HTTP 404. No imputed rows entered the pilot. [NABARD study, data extraction appendix](https://www.nabard.org/Hindi/auth/writereaddata/tender/0402254006NRS%2045_Enabling%20Farmers%20with%20Game%20Theory%20%26%20AI%20Based%20Services%201.pdf#page=115) |
| Khandelwal historical compilation | The publisher's versioned release identifies the Government of India Open Data Platform as the source, declares GODL–India, and documents cleaned, deduplicated daily wholesale minimum, maximum and modal prices in INR per quintal. The downloaded files retain exact locality, mandi, commodity, variety, grade and commodity code. They contain no arrivals or publication timestamps. Five overlapping Agra and Samsabad potato records matched the retained genuine week on exact series/day and all three price values. The pilot uses the documented units for these selected source series, with no unit conversion. [Khandelwal v134 data release](https://www.kaggle.com/datasets/khandelwalmanas/daily-commodity-prices-india/versions/134) · [DMI modal-price reporting guidance](https://www.agmarknet.gov.in/DailyDataEntry/Docs/SOP_DEO.pdf#page=7) · [GODL–India](https://data.gov.in/government-open-data-license-india) |

The v134 excerpt is for attributed local research evaluation. Public serving and redistribution remain subject to source and artifact approval. The excerpt retains raw field strings and original file row positions. Source-defined price series remain independent of the separately acquired legacy week and live official feed. The original file checksums and reviewed excerpt checksums are pinned by the importer. [Dataset preparation and evaluation contract](MARKET_FORECASTING_DATASET.md)

### Verified pilot coverage

Three official Kaggle file downloads for v134 supplied 15,779,672 source rows across the 2023–2025 annual files. Exact pilot filters retained **6,338** source rows across **11 series**. The normalizer accepted **6,297** and quarantined **41** invalid price triplets. It accepted no duplicate or conflicting pilot dates. The dated pilot observations run from **1 January 2023 to 5 November 2025**. The roughly 1.51 GB of annual CSVs were acquisition inputs. The retained local excerpt is about 555 KiB and includes a source manifest.

The rebuilt local SQLite artifact, `15fff95b8cfa7d397655fa46ad041f86dd3a42beefd177ba4e2130add7662569.sqlite3`, contains **29,464 canonical observations and 12,379 series** in 41,742,336 bytes. It retains the Phase 8 legacy and Data.gov.in observations. The production repository rejected this snapshot even with its correct SHA-256. The Phase 8 inventory screen still returns zero under its original three-year screening rules. The Phase 9.1 offline screen returns the horizon-specific eligibility below. An independent rebuild was byte-identical. The snapshot SHA-256 is `e86e57df861d68eda96fccc9fa669983b9b444748138d759db03632d8d0dc501`. The complete backend and offline suites passed 400 tests.

| Published state, district and market | Commodity / variety / grade | Observations | First through last report | Reporting / longest gap | Eligible local horizons |
| --- | --- | ---: | --- | --- | --- |
| Maharashtra, Pune, Pune (Pimpri) | Tomato / Local / FAQ | 710 | 2023-01-01–2025-01-26 | 93.8% / 3 days | 1, 3, 7 days |
| Uttar Pradesh, Agra, Agra | Potato / Desi / FAQ | 904 | 2023-01-02–2025-11-04 | 87.1% / 6 days | 1, 3, 7 days |
| Uttar Pradesh, Agra, Samsabad | Potato / Potato / FAQ | 858 | 2023-01-05–2025-11-05 | 82.8% / 10 days | 1, 3, 7 days |
| Uttar Pradesh, Kanpur, Kanpur (Grain) | Potato / Desi / FAQ | 835 | 2023-01-02–2025-11-04 | 80.4% / 5 days | 1, 3, 7 days |
| Maharashtra, Pune, Pune (Pimpri) | Onion / Local / FAQ | 655 | 2023-01-07–2025-01-26 | 87.2% / 8 days | 1, 3, 7 days |
| Maharashtra, Pune, Pune (Khadiki) | Onion / Local / FAQ | 632 | 2023-01-01–2025-01-24 | 83.7% / 5 days | 1, 3, 7 days |
| Maharashtra, Pune, Junnar (Narayangaon) | Tomato / Local / FAQ | 598 | 2023-01-01–2025-01-25 | 79.1% / 6 days | 1, 3, 7 days |
| Madhya Pradesh, Indore, Indore | Soyabean / Yellow / FAQ | 463 | 2023-01-02–2025-11-04 | 44.6% / 42 days | None |
| Madhya Pradesh, Indore, Sanwer | Soyabean / Yellow / FAQ | 297 | 2023-01-02–2025-09-09 | 30.2% / 89 days | None |
| Maharashtra, Nashik, Lasalgaon | Onion / Red / FAQ | 273 | 2023-01-02–2025-01-25 | 36.2% / 201 days | None |
| Punjab, Gurdaspur, Kahnuwan | Wheat / 147 Average / FAQ | 72 | 2023-04-17–2024-05-29 | 17.6% / 329 days | None |

All seven eligible series pass the offline seasonal-data screen. Their one-day cohorts meet the interval data screen. Agra potato also meets the three-day interval data screen. No seven-day cohort provides enough separate calibration and held-out origins. No intervals or seasonal forecast values were produced. Pune (Pimpri) tomato was selected for the baseline smoke test because it had the highest reporting frequency among the eligible series. Agra potato has the longest eligible series by observation count.

### Measured validation baselines

Pune (Pimpri) Tomato / Local / FAQ. Errors are in INR per quintal. The horizons use their own fixed sets of non-overlapping validation origins. The held-out test contained 143, 49 and 21 origins respectively and remained unused. The exact prior-year date was missing for at least one validation origin at each horizon, so the seasonal-naive baseline was unavailable for these fixed cohorts.

| Horizon | Validation origins | Last-observed MAE / RMSE | Trailing seven-day mean MAE / RMSE |
| --- | ---: | --- | --- |
| 1 day | 136 | 291.54 / 525.93 | 342.06 / 563.74 |
| 3 days | 48 | 373.96 / 659.51 | 332.32 / 548.52 |
| 7 days | 21 | 302.38 / 542.81 | 381.96 / 637.15 |

These are retrospective baseline measurements. The pilot reports end in 2025 and have no publication or revision timestamps that could establish real-time availability. Current production prediction requires more recent comparable history, time-of-availability evidence, final model and interval validation, and owner approval of the deployment artifact and release terms.

### Reproduce the pilot locally

From `backend/`, download only the `csv/2023.csv`, `csv/2024.csv` and `csv/2025.csv` files from the [versioned Kaggle release](https://www.kaggle.com/datasets/khandelwalmanas/daily-commodity-prices-india/versions/134) into a temporary directory with names `2023.csv`, `2024.csv` and `2025.csv`. Save the table's published labels as a JSON array of six-element lists ordered state, district, market, commodity, variety and grade. The existing local `research-capture.json` supplies those exact selectors under `series`.

```sh
uv run --locked --offline --no-sync python -m offline.market_data.research \
  --input "$ANNUAL_CSV_DIR" --selection "$PILOT_SELECTORS" \
  --output offline/market_data_raw/khandelwal-v134-pilot \
  --year 2023 --year 2024 --year 2025 --retrieved-at 2026-12-14T11:12:23Z
```

Reuse the reviewed excerpt if the destination already exists. The pinned timestamp reproduces the original acquisition manifest for this local pilot. To build a new dataset from a later authorized acquisition, record its actual retrieval time.

```sh
uv run --locked --offline --no-sync python -m offline.market_data build \
  --legacy-csv ../backendPrice/models/Price_Agriculture_commodities_Week.csv \
  --bundle offline/market_data_raw/dacb33b24c957887259ae68ec4f0ef852b1e2fa3b9b7d1890a5f37c08fe545ae \
  --bundle offline/market_data_raw/bc65fab40662379b169cdc79f4f2ee6d743ce3afa52a54c196dafdb8efcc357d \
  --research-capture offline/market_data_raw/khandelwal-v134-pilot \
  --built-at 2026-12-14T11:13:19Z
export SNAPSHOT=offline/market_store/15fff95b8cfa7d397655fa46ad041f86dd3a42beefd177ba4e2130add7662569.sqlite3
export SERIES_ID=5b21ba539601cd7838c87e7dbc09e4d2707e4b7cef6f74b9920a6b93d4ed2f46
```

Assess and prepare the chosen series with the [forecasting dataset commands](MARKET_FORECASTING_DATASET.md#reproduction). The Agra potato series ID is `0db9659fa9d045f1eb6aa708f32179ae25c4a2c95250c338e85c1ee41692e831`. The pilot capture, versioned snapshot, prepared datasets and detailed assessment stay ignored by Git.

## Phase 9.3 recent data verification

A focused check on 14 December 2026 IST acquired no comparable recent observations for the evaluated historical series. The versioned Khandelwal publication was still at v134, last updated 23 April 2026. The configured official Data.gov.in resource returned HTTP 200 with zero results for both exact queries.

| State | District | Market | Commodity | Variety | Grade |
| --- | --- | --- | --- | --- | --- |
| Uttar Pradesh | Agra | Agra | Potato | Desi | FAQ |
| Maharashtra | Pune | Pune (Khadiki) | Onion | Local | FAQ |

The ignored captures retain the exact filters, retrieval timestamps and response checksums. Zero results apply to those daily resource queries. Historical coverage remains unresolved. The documented CEDA commodities endpoint returned HTTP 401 without authorized access. The existing AGMARKNET historical-report browser check remains unresolved. The daily Data.gov.in schema supplies neither original publication and revision timestamps nor row-level measurement units. Verify both against source evidence before joining observations. Retrieval time does not establish when a price was first available. Keep DMI's standard quintal measurement and its per-number exceptions separate. [Khandelwal v134](https://www.kaggle.com/datasets/khandelwalmanas/daily-commodity-prices-india/versions/134) · [Data.gov.in resource contract](https://www.data.gov.in/backend/dataapi/v1/swagger/9ef84268-d588-465a-a308-a864a43d0070) · [CEDA API](https://api.ceda.ashoka.edu.in/documentation/) · [DMI reporting SOP](https://www.agmarknet.gov.in/DailyDataEntry/Docs/SOP_DEO.pdf#page=6) · [AGMARKNET user manual](https://agmarknet.gov.in/DailyDataEntry/UserManual.pdf#page=11)

The existing mixed snapshot was retained. Local inspection of Agra Desi/FAQ potato used 904 observed reports across 1,038 calendar days (87.09% coverage). The comparable years were 2023 and 2024. July–October medians were above each year's reference median and January–April medians were below it in both years. This descriptive finding has no validated recurrence. Other series and date windows can have monthly results without comparable years. Historic prices and gaps are left as reported. The mixed snapshot stays limited to local development inspection.

### Check the APIs locally

From `backend/`, export the research registry using the [offline workflow](MARKET_MODEL_EVALUATION.md#phase-93-registry-and-release), then set `FUTURECROP_MARKET_SNAPSHOT_PATH` to the mixed snapshot, `FUTURECROP_MARKET_FORECAST_REGISTRY_PATH` to that registry and both SHA-256 settings to their measured values. Use development mode on loopback and run `uv run --locked uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-proxy-headers --no-access-log`. The following local requests use the exact Agra potato series.

```sh
base=http://127.0.0.1:8000/api/v1/market
series=0db9659fa9d045f1eb6aa708f32179ae25c4a2c95250c338e85c1ee41692e831
curl -fsS "$base/forecast/status?series_id=$series&horizon_days=7"
curl -fsS "$base/forecast?series_id=$series&horizon_days=7"
curl -fsS "$base/seasonality?series_id=$series"
curl -fsS -H 'Content-Type: application/json' \
  --data "{\"series_id\":\"$series\",\"horizon_days\":7}" "$base/decision"
```

Expect 21 evaluated research entries globally and zero currently forecastable, a forecast blocked by the release and stale evidence gates, descriptive seasonality, and a `forecast_unavailable` decision. The decision request above supplies no costs or quantity. To verify stand-alone calculator arithmetic, enter a personal quote explicitly marked INR/quintal, quantity and all waiting costs and losses. This yields only the applicable arithmetic until an eligible price and interval exist. The mixed snapshot receives HTTP 503 on the production seasonality route. [API contracts](API_CONTRACTS.md#market-forecasting-and-decision-support)

## Market dashboard verification

The Market Intelligence dashboard at `/market` reads the official daily feed and the separately configured historical snapshot. Open it with the usual frontend development server and the backend configured as described in [Phase 8.3](#phase-83-market-api). Set the owner-controlled OGD key only in the backend. For development-only history, bind the backend to loopback with proxy headers disabled and use the approved local snapshot settings. Keep the mixed research database out of public deployments.

1. Open Latest mandi prices. Check a report's observation date, page retrieval time, and source. Reported minimum, modal, and maximum values describe the same wholesale report. Missing provider units are visibly unverified.
2. Pick a state and check that the district and downstream controls use the page's observed combinations. Apply the filters, browse pages and change the sort order. The total comes from the provider. Sorting and daily filter discovery are scoped to the provider page.
3. Inspect a report. A history link appears only after an exact compatible series lookup. To verify local history independently, search for the reported labels `Potato` and `Agra`, select the Desi/FAQ series in Uttar Pradesh, and choose a date range. The chart and accessible table use the current report page. Coverage statistics describe the complete date window. Gaps remain gaps.
4. Switch to Hindi and Dark mode, then resize the browser. The selected report and historical series should remain in place without additional market requests. The daily table changes to cards at narrow widths.
5. For a blocked or unconfigured deployment, verify that the historical unavailable state appears and chart requests are withheld. Forecast readiness remains informational.

The automated market fixtures are isolated from Data.gov.in. The Playwright backend explicitly disables the daily key and configured market artifacts. [API contracts](API_CONTRACTS.md#market-intelligence-data)

## Advanced Market dashboard verification

Use the same localhost setup with the verified snapshot and registry pins. The Market page checks registry availability and requests a point forecast only for a currently forecastable series and horizon. An installed research registry can provide evaluation metadata and blockers. Current forecast prices and calibrated bounds require separate release checks. Public history and seasonality retain the snapshot's serving policy. [Forecast release workflow](MARKET_MODEL_EVALUATION.md#phase-93-registry-and-release) · [API contracts](API_CONTRACTS.md#market-forecasting-and-decision-support)

1. Find the Agra Desi/FAQ potato series in Historical price analysis. The date presets end on the last observed date and stay within the series coverage. Load Seasonal price patterns. The permitted research snapshot shows July–October above each year's reference median across the two comparable years, 2023 and 2024. The table exposes counts, coverage and quartiles. Future recurrence remains unverified.
2. With the research registry configured, check 1-, 3- and 7-day horizons. The interface reports unavailable forecasts and does not call the prediction endpoint for a blocked selection. Fixture tests verify the rendering of a released point and its separately reviewed interval.
3. In Sell Now or Wait, enter a manual price of INR 2,000 per quintal, 10 quintals, three days, storage of INR 500, transport of INR 200, handling of INR 100 and 5% quantity loss. Confirm the price unit and submit. Expect INR 20,000 gross, INR 800 waiting expenses, 9.5 remaining quintals and INR 2,189.47 per quintal break-even. The server withholds a selling recommendation when forecasts are unavailable. Enter costs for the entire waiting period. The analysis remains conditional on those inputs. [Storage costs and physical losses](https://www.extension.iastate.edu/AGDM/crops/html/a2-33.html)
4. For the independent Profit and Expense Calculator, use 500 kg at INR 2,000 per quintal with INR 1,000 in seed expenses. Expect INR 10,000 estimated revenue, INR 9,000 net and a partial-estimate notice when the other expenses are blank. Enter zero for expenses known to be zero. The calculator uses 100 kg per quintal and 1,000 kg per tonne, keeps intermediate arithmetic exact, and rounds monetary results to paise. Division by zero leaves the corresponding metric unavailable. [Metric conversion factors](https://rb.indianrailways.gov.in/uploads/codesmanual/EngCode/chapter-vii.htm)
5. Select a verified historical report and use the import action inside either calculator. The price, date and source should stay visible. A populated price field must be cleared before importing. An unverified daily denominator keeps its import action disabled. Try editing an input, then switch English/Hindi and Light/Dark. Edits invalidate the previous result. Presentation changes preserve inputs, results and opened explanations without another data request.

The Profit and Expense Calculator performs no API calls and does not persist inputs. The Sell Now or Wait form sends the explicitly submitted values to the existing calculator endpoint. Account and farm profile storage are outside both flows.

## Market Insights and feature availability

The module registry reports Partially available. It exposes all eight approved feature slots and contributes to the same 64-feature total. Availability of any data-dependent action is determined by its source and release status.

| Feature | Classification | Verified scope |
| --- | --- | --- |
| M1 Latest Mandi Prices | Implemented within approved scope | Official current reports with observation dates, source attribution, exact filters, freshness and explicit unknown-unit labels. |
| M2 Crop Price Forecasting | Blocked | The interface follows backend eligibility. No current public model is approved, so fixture forecasts establish only contract and presentation behavior. |
| M3 Historical Price Analysis | Partially implemented | Observed series, inclusive dates, gaps and table alternatives work with the permitted mixed snapshot on loopback. Public history still requires a separately approved snapshot. |
| M6 Sell Now or Wait Advisor | Partially implemented | The decision endpoint verifies storage losses, expenses and break-even from submitted scenarios. Actual selling guidance awaits a released forecast with acceptable uncertainty. |
| M7 Price Forecast Range | Blocked | The interface displays eligible bounds from the contract. No independently approved live interval is available. |
| M11 Profit and Expense Calculator | Implemented within approved scope | Local metric-unit calculations, expenses, zero handling and conditional profit or loss. |
| M14 Seasonal Price Patterns | Partially implemented | Local historical charts and matched-year findings are available. The Agra potato evidence describes two comparable years. Recurrence and public data approval remain unverified. |
| M18 AI Market Insights | Implemented for available public evidence | Explicit authenticated Gemini selection and ordering of server-authored facts. Deterministic fallback remains available. Public historical data and forecasts retain their release gates. |

### Market Insights evidence rules

Expand an insight to see its scope, dates, source, measurement unit and limitations. Coverage counts describe the loaded daily page. A single report cannot identify price direction. Price movement and variability use the actual first, last and extrema of the visible historical modal prices for one compatible, verified series. Coverage counts describe the full requested date window. Missing dates have no implied prices or closures. Seasonal observations use backend matched-year evidence. Forecast insights report exact-series and horizon availability. The personal break-even insight appears only for a submitted independent calculation and disappears when inputs change.

The Assistant and AI Market Insights use `build_market_context` from `app.modules.market.context`. Supply results from the existing validated daily, historical, seasonal and forecast status services for an exact series and horizon. The context contains up to five matching daily observations, attributed summaries, coverage and release status. Research-only evidence stays outside this public-safe context, and a request without eligible evidence does not echo a restricted series identity. Financial calculations and account data are outside the contract.

### Local acceptance steps

Repeat the [advanced workflow](#advanced-market-dashboard-verification). Apply one daily state filter and confirm that the result matches the state. Select a daily report and a permitted historical series, load seasonality, and expand the evidence cards. Submit a manual selling scenario and verify that the break-even insight disappears when any cost or loss assumption changes. Switch language and theme with a card open. Keep the actual screenshots and mixed research snapshot outside publication.


### AI-assisted interpretation

Select a dated report or a public exact series, sign in, acknowledge the Gemini unpaid-service terms and choose **Generate AI insights**. FutureCrop re-reads bounded evidence for the exact market, commodity, variety and grade. Gemini selects and orders eligible statements. The UI displays the original bounded facts, source dates, attribution and limitations. Unknown denominators remain unknown and are excluded from comparisons. Historical shifts use comparable approved rows, and seasonal patterns do not project future prices. Model availability is checked with research mode disabled. The deterministic cards, price tables, charts, forecast status and calculators retain independent state.

The action is manual and shares the Assistant's provider quota. Changing the selected series clears the previous result and cancels an in-flight request. Theme and language switches produce no requests. Refresh respects the same limits and never sends calculator figures. The browser obtains the bearer token by calling Firebase’s token method on the signed-in user. The live Bitter gourd check for Tiruchengode RM, Namakkal, Tamil Nadu returned the December 15, 2026 observation with a modal value of 5700 and an unverified price unit. Gemini successfully selected the attributed observation in the localhost browser flow. A separate reproduction received HTTP 503 from Gemini after evidence validation. Market Insights can retry that response once within the original deadline. Other failures and quota limits have distinct messages and preserve deterministic insights. The verification environment had no public historical snapshot, and no public forecast was available. The live browser check used an isolated test identity with real provider responses. Repeatable browser tests use controlled identities and evidence.

## Phase 13.5.3 historical resolution and readiness

The read-only audit of the Phase 9 artifacts reproduced 29,464 canonical observations, the 6,297 accepted Khandelwal pilot reports and 41 quarantined pilot rows. The legacy database contains 48,076 rows flagged synthetic. The pipeline still uses only the digest-pinned original CSV and excludes that database. The sealed selection and registry records contain 21 historical selections across 7 series and 1-, 3-, and 7-day horizons. Last observed or moving-average baselines account for 17 selections. All 21 registry releases are null. Their last observations were 404–689 days old at the 14 December benchmark. No fitted model was opened or retrained.

| Source | Actual access and coverage | Price basis and rights |
| --- | --- | --- |
| DMI through Data.gov.in, resource `9ef84268-d588-465a-a308-a864a43d0070` | Owner-authorized HTTP 200 capture at `2026-12-16T22:24:27Z`. The first 100 valid records from a reported total of 19,191 all have observation date 16 December 2026. The bounded sample covers 16 state labels, 37 state/district pairs, 39 markets and 55 commodities, with zero rejections or conflicts. The exact Agra Desi/FAQ potato and Pune (Khadiki) Local/FAQ onion queries both returned HTTP 200 with zero records. The documented API is a daily view. The counts do not measure historical coverage. | The resource declares GODL–India and requires attribution. Original wholesale min, modal and max amounts are retained in INR. All 100 sampled denominators, market IDs and arrival fields were absent. The source did not supply report-version publication times. [Official resource](https://data.gov.in/resource/current-daily-price-various-commodities-various-markets-mandi) · [API contract](https://www.data.gov.in/backend/dataapi/v1/swagger/9ef84268-d588-465a-a308-a864a43d0070) · [GODL–India](https://data.gov.in/Godl) |
| AGMARKNET and DMI historical reports | The date-wise report returned HTTP 200 with a 1,003-byte application shell. It delivered no selectable form or CSV through the public terminal request. No historical export was acquired. | DMI's previously reviewed guidance describes standard INR/quintal pricing and exceptions priced per number. It cannot establish row-specific units for this capture. Obtain an official export with units for all price fields, date window, market identifiers and original/revision metadata. Review the applicable reuse terms for the exact export. [Official historical report](https://agmarknet.gov.in/datewisespeccommdodityinput) · [DMI SOP](https://www.agmarknet.gov.in/DailyDataEntry/Docs/SOP_DEO.pdf#page=6) · [Website policy](https://agmarknet.gov.in/websitepolicy) |
| CEDA Agri Market Data | The official Swagger document specifies `/v1`. Its documented `/v1/agmarknet/commodities` route returned HTTP 401 without a bearer token. No authorized capture was supplied. No latest date or pilot measurements were verified. | The published route requires legitimate access and source term review. The documented price response describes min, modal and max and omits variety, grade and row units. Obtain the published catalog and permitted price capture and confirm these fields, timing and non-commercial reuse terms before comparison. [Registration](https://api.ceda.ashoka.edu.in/) · [API contract](https://api.ceda.ashoka.edu.in/documentation/) · [Use terms](https://ceda.ashoka.edu.in/api-terms-conditions/) |
| Manas Khandelwal v134 | The public catalog still lists v134, updated 23 April 2026. No higher version was listed. Its paginated file inventory includes `csv/2026.csv`. A bounded HTTP 200 download returned 62,701,768 bytes. The CSV contains 593,539 source rows from **30 December 2025 through 21 April 2026**, across 30 state labels, 3,056 published market-name strings and 316 commodity labels. The 2026 file label is not an observation-year boundary. None of the 11 older pilot tuples matched exactly. | The release description declares GODL–India and documents INR/quintal min, modal and max for the described 2001–2025 coverage. A partition-specific denominator or DMI crosswalk for the changed 2026 APMC, variety and grade labels was not established. Original 2026 triplets are retained in INR with unknown denominator. The file contains observation dates and no publication or revision audit trail. [Versioned publication](https://www.kaggle.com/datasets/khandelwalmanas/daily-commodity-prices-india/versions/134) · [Versioned 2026 asset](https://www.kaggle.com/api/v1/datasets/download/khandelwalmanas/daily-commodity-prices-india/csv%2F2026.csv?datasetVersionNumber=134) |
| e-NAM trade details | The published HTTPS trade interface did not complete TLS certificate verification. No price records or reusable archive were acquired. | The trade report would require independent alignment to the exact wholesale modal-price definition before it could be compared. [Trade details](https://www.enam.gov.in/web/trading-details) |

The 2026 capture is a fixed, checksum-pinned selection of related exact identities. All 148 selected rows passed structural validation. They had no duplicate or conflicting series dates and no verified denominators. The substantially changed `APMC` names and the `Local`, `FAQ` and `Other` grade/variety distinctions are retained without aliasing. Other raw rows are outside the selected scope and are not counted as quarantined. The exact selection for replay is the state, district, market, commodity, variety, and grade tuple in each row below, in that order.

| State | District | Market | Commodity | Variety | Grade | Reports | First through last |
| --- | --- | --- | --- | --- | --- | ---: | --- |
| Madhya Pradesh | Indore | Indore APMC | Soyabean | Yellow | FAQ | 5 | 2025-12-30–2026-04-14 |
| Madhya Pradesh | Indore | Sanwer APMC | Soyabean | Yellow | FAQ | 1 | 2026-03-14 |
| Maharashtra | Nashik | Lasalgaon APMC | Onion | Red | Local | 11 | 2025-12-30–2026-04-15 |
| Maharashtra | Pune | Junnar (Narayangaon) APMC | Tomato | Local | Local | 17 | 2026-01-22–2026-04-13 |
| Maharashtra | Pune | Pune (Khadiki) APMC | Onion | Local | Local | 26 | 2026-01-07–2026-04-20 |
| Maharashtra | Pune | Pune (Pimpri) APMC | Onion | Local | Local | 39 | 2025-12-31–2026-04-14 |
| Maharashtra | Pune | Pune (Pimpri) APMC | Tomato | Local | Local | 38 | 2025-12-30–2026-04-14 |
| Punjab | Gurdaspur | Kahnuwan APMC | Wheat | Other | FAQ | 2 | 2026-04-17–2026-04-19 |
| Uttar Pradesh | Agra | Agra APMC | Potato | Desi | FAQ | 3 | 2025-12-31–2026-01-05 |
| Uttar Pradesh | Agra | Samsabad APMC | Potato | Potato | Local | 1 | 2026-01-28 |
| Uttar Pradesh | Kanpur | Kanpur (Grain) APMC | Potato | Other | FAQ | 5 | 2026-04-01–2026-04-18 |

### Exact pilot readiness on 17 December 2026 IST

All series below come from the reviewed 2023–2025 Khandelwal v134 capture, with publisher-declared INR/quintal min, modal and max. Each uses its original exact market key and lacks original report/version timing. Gap counts are unobserved calendar dates between the first and last reports. No exchange holiday calendar was verified for these series. Validation/test origin counts use the existing disjoint chronological windows for 1, 3, and 7 days respectively. Actual date bounds for each partition are exported by `readiness`. No horizon is eligible for **new point-in-time evaluation**. Seven series retain their older retrospective eligibility at all three horizons.

| Exact state / district / market · commodity / variety / grade | Reports | Observed dates | Span / missing / longest gap days | Reporting | Latest age days | Historical validation/test origins, 1 · 3 · 7 days | Retrospective horizons |
| --- | ---: | --- | --- | ---: | ---: | --- | --- |
| Uttar Pradesh / Agra / Agra · Potato / Desi / FAQ | 904 | 2023-01-02–2025-11-04 | 1038 / 134 / 6 | 87.09% | 408 | 197/191 · 68/67 · 29/29 | 1, 3, 7 |
| Uttar Pradesh / Agra / Samsabad · Potato / Potato / FAQ | 858 | 2023-01-05–2025-11-05 | 1036 / 178 / 10 | 82.82% | 407 | 147/127 · 55/54 · 27/27 | 1, 3, 7 |
| Uttar Pradesh / Kanpur / Kanpur (Grain) · Potato / Desi / FAQ | 835 | 2023-01-02–2025-11-04 | 1038 / 203 / 5 | 80.44% | 408 | 163/151 · 58/57 · 29/28 | 1, 3, 7 |
| Maharashtra / Pune / Pune (Pimpri) · Tomato / Local / FAQ | 710 | 2023-01-01–2025-01-26 | 757 / 47 / 3 | 93.79% | 690 | 136/143 · 48/49 · 21/21 | 1, 3, 7 |
| Maharashtra / Pune / Pune (Pimpri) · Onion / Local / FAQ | 655 | 2023-01-07–2025-01-26 | 751 / 96 / 8 | 87.22% | 690 | 134/140 · 47/49 · 21/21 | 1, 3, 7 |
| Maharashtra / Pune / Pune (Khadiki) · Onion / Local / FAQ | 632 | 2023-01-01–2025-01-24 | 755 / 123 / 5 | 83.71% | 692 | 105/118 · 43/44 · 21/20 | 1, 3, 7 |
| Maharashtra / Pune / Junnar (Narayangaon) · Tomato / Local / FAQ | 598 | 2023-01-01–2025-01-25 | 756 / 158 / 6 | 79.10% | 691 | 94/107 · 41/43 · 20/20 | 1, 3, 7 |
| Madhya Pradesh / Indore / Indore · Soyabean / Yellow / FAQ | 463 | 2023-01-02–2025-11-04 | 1038 / 575 / 42 | 44.61% | 408 | 16/19 · 13/21 · 8/14 | None |
| Madhya Pradesh / Indore / Sanwer · Soyabean / Yellow / FAQ | 297 | 2023-01-02–2025-09-09 | 982 / 685 / 89 | 30.24% | 464 | 7/2 · 6/1 · 4/2 | None |
| Maharashtra / Nashik / Lasalgaon · Onion / Red / FAQ | 273 | 2023-01-02–2025-01-25 | 755 / 482 / 201 | 36.16% | 691 | 0/76 · 0/27 · 0/14 | None |
| Punjab / Gurdaspur / Kahnuwan · Wheat / 147 Average / FAQ | 72 | 2023-04-17–2024-05-29 | 409 / 337 / 329 | 17.60% | 932 | 0/35 · 0/12 · 0/5 | None |

Prioritize Agra Desi/FAQ potato for the next authorized acquisition because it has 904 comparable observations with 87% reporting across 1,038 days. Pune (Pimpri) Local/FAQ tomato had the highest historical reporting fraction and is a second candidate if a current grade crosswalk can be verified. The newest selected 2026 research identities are at least 241 days old. Their history is too short, their units are unknown and their timing is unverified. The one-day-current Data.gov.in sample also fails the verified-unit and depth checks. Its local capture occurred after midnight in India on 17 December. It was unavailable to that origin through the observed capture path. [Readiness and chronology protocol](MARKET_FORECASTING_DATASET.md#point-in-time-readiness)

### Local refresh and reproducibility

The rebuilt SQLite snapshot holds **29,712 observations and 12,490 series**, adding 248 restricted records. It has 75 inherited invalid rows, 2 inherited duplicate source records, zero conflicting dates, and the same 6,297 verified-unit observations. The legacy synthetic table was excluded. Independent builds with the recorded build time were byte-identical. Snapshot ID is `1979e78db24af997d6ec076134b8539b3c8587f75373fe1d09ea23846c3a4abf` and SHA-256 is `98284fb7951bcc51187599a53698421b226e01f9d95ef4ac6374e3e1b9db8a92`. Local history and descriptive seasonality still work on existing supported series. The mixed snapshot remains blocked in production, and no new series qualifies for historical trends or seasonality. Live prices, Dashboard, Assistant and AI Market Insights retain their existing data and unit limitations.

The v134 2026 original SHA-256 is `881de61a36fbcd00cc992f0f98abf67e980a0011daea255383a596305f875da5`. The selected CSV SHA-256 is `43ddfc922ba3df7b17ecf367cd2050e373a6e91ddb95520e9d3cd6e7ad9de63a`. From `backend/`, save the 2026 table's identity tuples in `$PILOT_SELECTORS` and obtain `2026.csv` using the versioned file link. Retain the original ignored Data.gov.in capture receipts and both research receipts to reproduce this exact snapshot. A fresh acquisition uses its actual capture time. `--daily-archive` replays verified completed official bundles. It ignores staging folders, keeps provenance behind deduplicated rows, and sends conflicting prices to quarantine. It can accrue future reports from regular bounded `daily` calls made with the owner key, without reconstructing missed reports. Historical export validation requires the price headers to establish a shared denominator for the supplied min, modal and max columns, or an explicit compatible row-level unit. A unit on only the modal header does not verify the triplet.

```sh
uv run --locked --offline --no-sync python -m offline.market_data.research \
  --input offline/market_data_raw/khandelwal-v134-2026-source --selection "$PILOT_SELECTORS" \
  --output offline/market_data_raw/khandelwal-v134-pilot-2026 --year 2026 \
  --retrieved-at 2026-12-16T22:29:01.717385Z
uv run --locked --offline --no-sync python -m offline.market_data build \
  --daily-archive offline/market_data_raw \
  --legacy-csv ../backendPrice/models/Price_Agriculture_commodities_Week.csv \
  --research-capture offline/market_data_raw/khandelwal-v134-pilot \
  --research-capture offline/market_data_raw/khandelwal-v134-pilot-2026 \
  --built-at 2026-12-16T22:31:52Z
```

Phase 13.5.4 remains blocked. Request from DMI or the participating APMC a recent export for the priority exact series with market IDs, variety/grade codes or a documented crosswalk, explicit currency and denominator for the three prices, the applicable terms, and original publication/revision history. CEDA requires an owner-authorized bearer token, an allowed export and equivalent evidence before it could help. Keep credentials out of source and archive files. Retain fresh qualified inputs and independent chronological holdouts before any model evaluation for release.
