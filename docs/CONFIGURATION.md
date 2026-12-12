# FutureCrop environment configuration

The frontend and backend start independently. The frontend validates its public API base URL, uses the backend for readiness and module metadata, and keeps navigation available if the backend is offline. Authentication remains planned.

## Backend settings

The backend uses process environment variables first, then the optional `backend/.env`, then code defaults. The dotenv path is anchored to the backend project regardless of where Uvicorn starts. Use the [backend dotenv template](../backend/.env.example) when you need local overrides.

| Variable | Default | Supported values |
|---|---|---|
| `FUTURECROP_ENVIRONMENT` | `development` | `development`, `test`, or `production` |
| `FUTURECROP_DEBUG` | `false` | Boolean. Use `true` only for trusted local debugging. Production requires `false`. |
| `FUTURECROP_LOG_LEVEL` | `INFO` | `DEBUG`, `INFO`, `WARNING`, `ERROR`, or `CRITICAL` |
| `FUTURECROP_CORS_ORIGINS` | `["http://localhost:5173","http://127.0.0.1:5173"]` | JSON array of HTTP(S) origins. Production requires an explicit, nonempty HTTPS allowlist. |
| `FUTURECROP_WEATHER_CACHE_TTL_SECONDS` | `600` | Whole seconds in `1–3600`. Forecasts also expire when their calendar or hourly window stops covering the request. |

Use origins such as `https://frontend.example.com` with an optional port. Exclude paths, trailing slashes, query strings, fragments, embedded credentials, and wildcards. Origins are normalized to lowercase hosts with default ports omitted. Production rejects localhost names, literal loopback addresses including IPv4-mapped IPv6, and unspecified addresses. Production origins should be explicitly approved by the operator. Validation checks syntax and policy without network access.

Settings are validated before the app begins serving requests. Errors identify the setting or production rule without displaying the rejected value. The configured log level applies to the `futurecrop` application logger. Uvicorn manages its own server and access logging. The local command uses `--no-access-log` to avoid recording raw request targets. Apply the same protection or sanitize access logs in hosting infrastructure.

Weather uses the keyless non-commercial Open-Meteo endpoints. A runtime serving forecasts and place search needs HTTPS egress to `api.open-meteo.com` and `geocoding-api.open-meteo.com`, and an IANA timezone database for Python's `zoneinfo`. Startup and readiness do not require provider access. Coordinates and search terms are sent to Open-Meteo on cache misses. Keep raw query strings out of access logs. Device location requires a browser secure context and permission. Search and manual coordinates remain available if device access fails. [Weather API contracts](API_CONTRACTS.md#weather-location-search) · [Browser geolocation requirements](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/getCurrentPosition)

## Frontend setting

| Variable | Development fallback | Production builds |
|---|---|---|
| `VITE_API_BASE_URL` | `http://127.0.0.1:8000` | An explicit valid HTTPS URL is required. |

Use an absolute HTTP(S) base URL and keep the `/api/v1` route namespace separate. Optional unversioned deployment paths are preserved. Trailing slashes are removed. Credentials, query strings, fragments, and malformed URLs are rejected. The development server and the build validate the setting through Vite, and browser startup uses the same validator.

Vite uses its standard precedence. Process environment variables win. Within the frontend directory, `.env.[mode].local` and `.env.[mode]` take priority over the general `.env.local` and `.env` files. The value is embedded into a production build. Changing it requires rebuilding that artifact.

## Local development and testing

Start the backend with its safe defaults.

```sh
cd backend
uv sync --locked
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

In a separate terminal, start the frontend from the repository root.

```sh
cd frontend
nvm use
npm ci
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Both services can start without a dotenv file. The frontend defaults to `http://127.0.0.1:8000` and both localhost frontend origins on port 5173 are allowed. For local overrides, use [backend/.env.example](../backend/.env.example) as the starting point for `backend/.env`. Use [frontend/.env.example](../frontend/.env.example) as the starting point for `frontend/.env.development.local`, which keeps local HTTP settings out of production builds. If you use a different Vite port, set `FUTURECROP_CORS_ORIGINS` to a JSON array including the exact frontend origin you open. For example, `["http://127.0.0.1:5174"]` permits only that frontend origin. Restart the backend after changing its settings.

Run `uv run pytest -q` from `backend/` for configuration and CORS tests. The test suite isolates inherited FutureCrop settings and uses temporary dotenv files or injected settings. For a separate local test process, select `FUTURECROP_ENVIRONMENT=test` and set `FUTURECROP_CORS_ORIGINS=[]` if it needs no cross-origin browser access.

Run `npm test` under the Node.js 24 runtime pinned in `frontend/.nvmrc`. Vitest uses a separate configuration with a fixed fixture URL and dotenv loading disabled, so tests require neither local secrets nor a running backend. See the [testing guide](TESTING.md).

Run `npm run lint` and `npm run typecheck` from `frontend/`. To verify a production build, pass an illustrative HTTPS URL inline.

```sh
VITE_API_BASE_URL=https://api.example.com npm run build
```

The example domains are reserved for documentation. They do not represent a running FutureCrop deployment.

## Production and hosting

Configure these values in the backend hosting environment. Replace the illustrative frontend origin with the exact approved origin of the deployed frontend.

```dotenv
FUTURECROP_ENVIRONMENT=production
FUTURECROP_DEBUG=false
FUTURECROP_LOG_LEVEL=INFO
FUTURECROP_CORS_ORIGINS=["https://frontend.example.com"]
```

Set the real public HTTPS API base URL in the frontend host's build environment. Provide the backend and frontend values in their respective hosting configuration. Production validation is one release requirement. Hosting, authorization, data provenance, and publication review still have their own release gates.

## CORS and credentials

CORS permits configured origins to read responses to cross-origin GET requests. Preflight requests may request `Content-Type` and `Authorization`, along with browser-safelisted headers. A disallowed origin receives no origin permission on a normal request. Preflights with an unapproved origin, method, or header return HTTP 400. Credentialed and cookie-based CORS are disabled.

Allowed origins can read the response's `X-Request-ID`, including on handled application errors. Starlette preflight responses retain their plain-text format. See [API contracts](API_CONTRACTS.md) for the request ID and error behavior at middleware and hosting boundaries.

CORS is a browser response policy. Clients can still send requests directly, so private operations must verify identity and permissions on the server when authentication is implemented.

Every variable prefixed with `VITE_` is public and can appear in the browser bundle. Keep provider credentials in the backend host's secret store when those integrations are implemented. Server-side requests protect credentials from browser inspection and make provider usage controls enforceable. Commit only the safe templates. Keep real dotenv files and private credential files ignored.

## Troubleshooting

- If the backend exits at startup, check the setting named in the error, its supported value, and the JSON array syntax for CORS. An inherited process variable overrides the dotenv file.
- If the header shows that it cannot connect, confirm the backend is listening at the configured URL and that `curl -i http://127.0.0.1:8000/health/ready` returns the expected local response. Compare the browser's full origin, including scheme and port, with the backend allowlist if curl works but the browser cannot read the API response. The allowlist expects origins without a final slash.
- After restarting the backend, use **Retry connection** and the page's retry control to refresh their independent requests. The header reflects the most recent readiness check, and a page can show a metadata failure even after readiness succeeds.
- If the frontend stops on configuration, supply a valid absolute base URL for the selected mode. For a build, confirm that an HTTPS value is explicitly available to Vite and contains no `/api/v1` suffix.
