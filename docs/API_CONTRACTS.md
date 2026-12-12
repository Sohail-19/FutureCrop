# FutureCrop API contracts

The React application shell and placeholder pages use the modular FastAPI backend for readiness and module metadata. The development-only design-system showcase makes no API requests.

## Current routes

| Method and path | HTTP 200 response |
|---|---|
| `GET /` | `{"name":"FutureCrop API","status":"running"}` |
| `GET /health/live` | `{"status":"alive"}` |
| `GET /health/ready` | `{"status":"ready"}` |
| `GET /api/v1/modules` | `{"modules":[…],"total_planned_features":64}` with all five module entries and their combined feature count |
| `GET /api/v1/crop/status` | Crop Intelligence module metadata |
| `GET /api/v1/weather/status` | AgriWeather Intelligence module metadata |
| `GET /api/v1/weather/forecast` | Current conditions, 48 hourly samples, and seven daily forecasts for the requested coordinates |
| `GET /api/v1/market/status` | Market Intelligence module metadata |
| `GET /api/v1/schemes/status` | Government Schemes Advisor module metadata |
| `GET /api/v1/assistant/status` | AI Farming Assistant module metadata |

For example, AgriWeather Intelligence returns `{"id":"weather","name":"AgriWeather Intelligence","status":"planned","planned_features":23}`. Each module status agrees with discovery. The backend registry is authoritative for the planned feature counts. Readiness covers the local application and does not probe the forecast provider.

Swagger UI is at `/docs`, ReDoc is at `/redoc`, and the OpenAPI schema is at `/openapi.json`. The operation schemas retain their existing success models and document the shared 500 error response. Unknown routes and unsupported methods have no matching OpenAPI operation. The weather forecast operation documents its query parameters and the shared 422, 429, 502, 503, and 504 error models. Operations without validated inputs omit 422.

## Weather forecast

`GET /api/v1/weather/forecast?latitude=28.6139&longitude=77.209` requires finite decimal degrees. Latitude is in `[-90, 90]` and longitude in `[-180, 180]`. This public route sends those coordinates to the keyless Open-Meteo Forecast API. The frontend continues to use weather module status until its forecast integration lands.

| Field | Contents |
|---|---|
| `requested_coordinates`, `grid_coordinates` | Requested coordinates and provider-reported grid coordinates. The grid is `null` when unavailable. |
| `timezone`, `daily_utc_offset_seconds` | Provider-selected IANA timezone and the provider's fixed UTC offset for daily aggregation. |
| `provider` | Source name and URL, CC BY 4.0 and its URL, and a note describing the normalization. Retain the attribution and license link when displaying or redistributing forecasts. |
| `retrieved_at`, `model_updated_at` | UTC time FutureCrop received the provider response. Model update time is `null` because the combined forecast does not carry it. |
| `validity` | First and last hourly sample timestamps, inclusive, plus the first daily boundary and the exclusive end of the seventh provider day. |
| `cache` | `hit`, whole-second `age_seconds`, configured `ttl_seconds`, and UTC `expires_at`. Requests sharing the initial in-flight fetch are misses for this field. |
| `current` | Model-derived conditions at `time` with `interval_seconds`, temperature, apparent temperature, humidity, precipitation, WMO code, wind speed, direction and gusts, and the boolean `is_day`. |
| `hourly` | Exactly 48 consecutive hourly samples beginning at or after the current local hour. Includes temperature and humidity, precipitation and probability, WMO code, wind speed, direction and gusts, modeled soil temperature at 0 cm, modeled volumetric moisture at 0–1 cm, and reference ET₀. |
| `daily` | Exactly seven dates from today, inclusive. Includes minimum and maximum temperature, precipitation total and maximum probability, maximum wind and gusts, dominant wind direction, WMO code, sunrise/sunset, and daily reference ET₀. |

Weather values use °C, km/h, mm, percentage points on a 0–100 scale, wind direction in degrees, and m³/m³ for soil moisture. Hourly precipitation and ET₀ are for the preceding hour. Daily values use the provider's local-calendar aggregation. Offset-bearing hourly timestamps and sun events account for local UTC offset changes using the IANA zone. Open-Meteo computes the daily aggregates using a single fixed offset at request time, so an aggregate's boundary can differ from civil midnight across a daylight-saving change. See the [Open-Meteo forecast documentation](https://open-meteo.com/en/docs).

Missing observations and unavailable optional variables are `null`. A measured or forecast zero remains zero. Soil data are model grid estimates. ET₀ is reference evapotranspiration for the reported interval. Actual crop demand and irrigation decisions require additional inputs and separately reviewed advisory rules.

Each cache miss makes one request for the current conditions, 49 upstream hours including a one-hour cache buffer, and seven days. Successful results are reused by exact numeric coordinate pair, with a default ten-minute TTL and early expiry at local midnight or when forecast coverage is insufficient. The cache holds up to 128 entries per worker, merges concurrent misses for the same coordinates, and permits up to 12 unique in-flight misses. Workers and replicas maintain separate caches and cooldowns, and a restart clears both. Responses use no persisted or stale fallback. See [backend configuration](CONFIGURATION.md).

`422` covers invalid input, `429` covers provider quota and its per-worker cooldown with a normalized `Retry-After` in seconds, `502` covers unusable responses, upstream HTTP failures other than quota, or network failures, `503` covers local forecast request capacity, and `504` covers a provider timeout. The route uses the shared error envelope and request ID. Provider URLs, bodies, and raw exception details stay out of API errors.

The Open-Meteo free endpoint is for non-commercial use. Published limits are 600 calls per minute, 5,000 per hour, 10,000 per day, and 300,000 per month, subject to the provider's terms and earlier throttling on shared IPs. One HTTP request can consume multiple weighted calls. The bundled query requests more than ten variables, and Open-Meteo counts variables across the current, hourly, and daily sections. A cache reduces repeated reads but does not enforce a deployment-wide quota. Review egress and usage before any hosted release. [Terms](https://open-meteo.com/en/terms) · [Pricing and request accounting](https://open-meteo.com/en/pricing) · [Data license](https://open-meteo.com/en/licence) · [Provider variable counting](https://github.com/open-meteo/open-meteo/blob/main/Sources/App/Controllers/ForecastapiController.swift#L2716-L2733)

## Error responses

Application HTTP and request-validation failures now use an `error` envelope. This replaces the previous framework `detail` response for unknown routes and invalid methods. The HTTP status stays authoritative, and semantic headers such as `Allow`, `WWW-Authenticate`, and `Retry-After` are preserved where applicable. Code that sets exception headers should use trusted application values. HEAD and status codes that prohibit response bodies return headers with an empty body.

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

The weather integration uses the shared mappings. Authentication and application-wide caller rate limiting remain pending.

## Request correlation and CORS

The server generates a fresh 32-character lowercase hexadecimal request ID independently of incoming request headers. It returns the ID in `X-Request-ID` and repeats it in the error body when there is one. The application logger records the same ID for unexpected failures and omits the request body, target, credentials, and exception detail. Disable or sanitize access logs in the server and hosting infrastructure separately. The local Uvicorn command disables raw access logging.

The existing origin allowlist and GET preflight policy are unchanged. Allowed origins can read `X-Request-ID` on application responses, including handled 500 responses. The allowlist permits `Content-Type` and `Authorization` in addition to browser-safelisted headers. Credentialed CORS is disabled. Disallowed origins receive no origin permission. Starlette still returns its own plain-text preflight responses. Those responses carry a request ID when they pass through the app's request-ID middleware. See [environment configuration](CONFIGURATION.md).

Server or proxy failures outside the application boundary, malformed HTTP rejected before routing, and startup failures may have neither an envelope nor a request ID. If a response has already started when a failure occurs, the server cannot change its status or replace it with an envelope. The application records a sanitized failure and the transport can end the response.

## Shared frontend client

The client's native Fetch requests use the validated `VITE_API_BASE_URL`. Paths begin with one `/` and may use unreserved characters in each segment. Absolute URLs, protocol-relative URLs, traversal segments, and embedded queries are rejected. A configured base path is preserved. Use the `query` option for query parameters, including repeated values for arrays. The reusable `requestJson` function accepts an HTTP method, caller-provided headers and an optional JSON body. Requests omit cookies and other ambient browser credentials, refuse redirects, and run once. Private routes will need a separately implemented token provider and server-side authorization.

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
| `/crop`, `/weather`, `/market`, `/schemes`, `/assistant` | `GET /api/v1/{module}/status` | The selected module's status and planned feature count |

A valid `{"status":"ready"}` describes the foundation at the time of that check. The header uses **Backend not ready** for a 503 with a recognized API error envelope. The client verifies the code and request ID and checks that the ID agrees with the header when present. A generic 503 page, invalid success response, timeout, or failed connection leaves readiness unverified. The current backend checks only its own foundation. Its normal readiness response is HTTP 200. The frontend uses neither application info nor liveness for startup.

Each surface has its own loading and failure state. On failure, the Dashboard retains module links from local navigation metadata, and module pages retain their planned-capability descriptions. Counts and backend status appear only after validation. Retry restarts only the failed request. The client aborts obsolete requests and silently discards cancellation. Safe support references come from the validated API error envelope or exposed response header. User-facing messages never display response bodies.

## Reproduce the checks

Run `uv run pytest -q` from `backend/` to exercise application failures with test-only routes. Run `npm test -- tests/api.test.ts` from `frontend/` after activating Node 24 and running `npm ci` for the isolated mocked Fetch checks. Run `npm test` for the full Vitest suite. See the [testing guide](TESTING.md).
