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
2. Store the owner key as `FUTURECROP_OGD_API_KEY` in the ignored `backend/.env`, using [the example](../backend/.env.example) for the variable name, or supply it through a process secret. The CLI reads it. FastAPI routes and frontend builds need no key.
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
