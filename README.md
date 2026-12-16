# FutureCrop

FutureCrop is an AI-powered agricultural decision support platform for farmers. It is designed to help farmers select crops, plan around weather, interpret market prices, and understand government benefits. The modernization targets an independently hosted, free-tier portfolio deployment.

## Planned modules

| Module | Purpose |
|---|---|
| Crop Intelligence | Recommend crops and explain suitability using validated soil, climate, season, and location information. |
| AgriWeather Intelligence | Turn sourced weather forecasts into understandable farming recommendations and risk indicators. |
| Market Intelligence | Show verified mandi prices, historical patterns, and selling scenarios, with forecasts where the evidence supports them. |
| AI Farming Assistant | Provide source-grounded help in Hindi, English, and Hinglish and integrate the other four modules. |
| Government Schemes Advisor | Help farmers find verified schemes and screen for potential eligibility. |

## Current development state

The legacy audit, credential containment, and technical Git setup are complete. The React shell checks FastAPI readiness, the Dashboard reads the module registry, and each module page reads its status. AgriWeather Intelligence provides location search, current modeled conditions, and hourly and seven-day forecasts. Agricultural advisories, the remaining module features, and independent deployment are pending. The workspace retains disconnected legacy pages and services as migration references, and publication holds still apply. See the [progress tracker](docs/PROGRESS.md) for verification and open release requirements.

## Run the frontend

Use Node.js 24 LTS. The project pins Node.js 24.24.0 in [frontend/.nvmrc](frontend/.nvmrc), and verification used npm 11.21.3. Use `nvm install` from `frontend/` if the pinned version is missing.

From the repository root, install the locked dependencies and start Vite:

```sh
cd frontend
nvm use
npm ci
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open `http://127.0.0.1:5173` and use the backend command below in a second terminal for live metadata. With no local override, the API base setting defaults to `http://127.0.0.1:8000`. If the backend is unavailable, the shell and module links remain usable. The header and the page offer separate retry controls, and live counts are hidden until validated responses arrive. The development-only showcase runs without API requests.

| Path | Page |
|---|---|
| `/` | Dashboard |
| `/crop` | Crop Intelligence placeholder |
| `/weather` | AgriWeather dashboard with location selection, local forecasts, and rainfall, wind, soil, and ET₀ analysis |
| `/market` | Market Intelligence placeholder |
| `/schemes` | Government Schemes directory, eligibility screening, application guidance, and private bookmarks |
| `/assistant` | AI Farming Assistant placeholder |
| `/login`, `/register`, `/forgot-password` | Firebase email and password flows when configured |
| `/account` | Protected account identity verified by the backend |
| `/dev/design-system` | Design-system showcase on the Vite development server only |
| Other paths | Client-side Page not found |

From `frontend/`, run the checks and build:

```sh
npm run lint
npm run typecheck
npm test
npm run test:coverage
VITE_API_BASE_URL=https://api.example.com npm run build
```

The production build requires an explicit HTTPS API base URL and writes to `frontend/dist/`. The example URL is for build verification. Use the approved public API URL when building for deployment or testing live connectivity with `npm run preview`. Use the two local development servers to check connectivity without a hosted backend.

Future static hosting must serve `index.html` for client-side routes while serving existing assets normally. A client-side Page not found can appear on an HTTP 200 response when the host serves the SPA fallback. Hosted fallback and response status still need verification.

## Run the backend

Use uv and Python 3.11. The project requires Python 3.11 or newer and defaults to 3.11 through [backend/.python-version](backend/.python-version). Verification used Python 3.11.17 and uv 0.13.1. The locked dependencies install into `backend/.venv`.

From the repository root, install the dependencies and start the local server.

```sh
cd backend
uv sync --locked
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

To restart, stop the backend with Ctrl+C and rerun the Uvicorn command from `backend/`. The ignored `backend/.env` can reference the existing Firebase Admin credential file across terminal sessions. [Local Firebase configuration](docs/CONFIGURATION.md#owner-setup-for-firebase-authentication)

From another terminal, open [Swagger UI](http://127.0.0.1:8000/docs), [ReDoc](http://127.0.0.1:8000/redoc), or the [OpenAPI JSON](http://127.0.0.1:8000/openapi.json). FastAPI serves the documentation HTML and schema locally. The default interactive pages load their JavaScript and styles from CDNs when opened in a browser.

| Endpoint | Response |
|---|---|
| `GET /` | `{"name":"FutureCrop API","status":"running"}` |
| `GET /health/live` | `{"status":"alive"}` |
| `GET /health/ready` | `{"status":"ready"}` |
| `GET /api/v1/modules` | All five planned modules and the total of 64 planned features |
| `GET /api/v1/crop/status` | Crop Intelligence metadata |
| `GET /api/v1/weather/status` | AgriWeather Intelligence metadata |
| `GET /api/v1/weather/locations` | Indian place and postal-code search |
| `GET /api/v1/weather/forecast` | Current modeled conditions and 48-hour and seven-day forecasts |
| `GET /api/v1/market/status` | Market Intelligence metadata |
| `GET /api/v1/schemes/status` | Government Schemes Advisor metadata |
| `GET /api/v1/assistant/status` | AI Farming Assistant metadata |
| `GET /api/v1/auth/me` | Protected Firebase UID, email, and email verification status |

Liveness checks that the process responds. Readiness covers initialization of the current backend foundation. When a feature adds a required runtime dependency, extend readiness to check initialization of that dependency and return HTTP 503 while the service cannot accept requests. The current backend runs independently of credentials, legacy services, and data stores.

The module status routes report the full planned feature scope. For example, `GET /api/v1/weather/status` returns `{"id":"weather","name":"AgriWeather Intelligence","status":"planned","planned_features":23}`. Weather forecast data is available through the separate weather endpoints. See the [API contracts](docs/API_CONTRACTS.md) for fields, units, and attribution.

The frontend uses `/health/ready`, `/api/v1/modules`, and the selected module's status endpoint. The header shows the last readiness check for the backend foundation. A ready result leaves each metadata request independent. Failed requests use safe messages and show a support reference when the API supplies a valid `X-Request-ID`. See the [API contracts](docs/API_CONTRACTS.md).

Run the in-process tests from `backend/`.

```sh
uv run pytest -q
```

The backend's context-managed `TestClient` uses the supported `httpx2` test transport. Run `uv run pytest --cov=app --cov-report=term-missing --cov-report=html` from `backend/` to generate backend coverage. See the [testing guide](docs/TESTING.md) for both suites, watch mode, coverage baselines, and test isolation.

## Run integration tests

After `uv sync --locked` in `backend/` and `npm ci` in `frontend/`, run the browser suite from `frontend/` with Node.js 24 active.

```sh
npx playwright install chromium firefox webkit
npm run test:e2e
npm run test:e2e:production
npm run test:e2e:report
```

Playwright starts and stops its own loopback servers. The development suite reads actual FastAPI metadata and verifies offline recovery. The production suite runs the built SPA in local preview with controlled API responses. See the [testing guide](docs/TESTING.md) for ports and reports and the [foundation acceptance review](docs/FOUNDATION_ACCEPTANCE.md) for results and release limits.

## Target stack

The frontend uses React, TypeScript, Vite, Tailwind CSS, React Router, and Recharts for weather charts. ESLint, Vitest, and Testing Library support development. Frontend dependencies are locked in [package-lock.json](frontend/package-lock.json). The backend uses Python 3.11, FastAPI, Uvicorn, Pydantic, and Pydantic Settings, with pytest and pytest-cov for testing. Its environment is locked in [uv.lock](backend/uv.lock). Weather forecasts use Open-Meteo. The target includes i18next, Firebase Authentication and Firestore for private documents, a versioned SQLite or equivalent market read model, and server-side Gemini with curated retrieval. Vercel and Render are proposed hosts.

## Security and configuration

- Local development runs without dotenv files. See the [configuration guide](docs/CONFIGURATION.md) for environment precedence, production settings, and safe templates.
- Keep private credentials server-side in approved secret stores or ignored local environment files. The [weather template](backendWeather/.env.example) contains empty placeholders.
- [Legacy API configuration](legacy-config.js) and [Firebase web configuration](auth/firebase.js) are intentionally blank. Future integrations require accounts and services independently controlled by the owner.
- Keep unapproved source material, datasets, models, databases, and media on hold. Legacy serialized models require provenance review or replacement before use. See the [publication review](docs/publication-review.md).

## Project documentation

- [Development instructions](AGENTS.md)
- [Feature specification](docs/FEATURE_SPEC.md)
- [Target architecture](docs/ARCHITECTURE.md)
- [API contracts and shared client](docs/API_CONTRACTS.md)
- [Testing and coverage](docs/TESTING.md)
- [Foundation acceptance review](docs/FOUNDATION_ACCEPTANCE.md)
- [Frontend design system](docs/DESIGN_SYSTEM.md)
- [Roadmap](docs/ROADMAP.md)
- [Progress and blockers](docs/PROGRESS.md)
- [Decision log](docs/DECISIONS.md)
- [Publication review](docs/publication-review.md)
