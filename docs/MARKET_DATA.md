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

The legacy simulator generates backward random walks. The legacy trainer averages different varieties and grades and uses four lag features plus weekday and month, with a random split. Serving builds a padded value window from rows that can include synthetic data and supplies no calendar features. The trainer writes different artifact names to a different path from the serving code. The 15 retained joblib files stayed unopened, so the actual artifacts' fitted feature definitions and forecast performance remain unverified. [Legacy trainer](../backendPrice/train_contextual.py#L55) · [Legacy inference](../backendPrice/app.py#L224)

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
