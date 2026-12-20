# FutureCrop

FutureCrop is an AI-powered agricultural decision support platform for farmers. It is designed to help farmers select crops, plan around weather, interpret market prices, and understand government benefits. The modernization targets an independently hosted, free-tier portfolio deployment.

## Implemented modules and release boundaries

FutureCrop uses owner-controlled Vercel and Render services, Firebase Authentication and Firestore. The production knowledge release contains 43 sources and 86 bilingual chunks. The owner verified grounded answers and Gemini narration on the Batch 2 deployment.

| Module | Available implementation | Remaining release boundary |
|---|---|---|
| Crop Intelligence | Reviewed regional suitability and comparison, season/location screening, laboratory soil findings including EC and organic carbon, educational fertilizer guidance, and weather context. | Production classifier recommendations, ranked ML alternatives, model explanations and automatic model feature inputs require independently reviewed training provenance, units, target validation, calibration and release approval. Numeric EC/OC ratings require compatible method-specific evidence. |
| AgriWeather Intelligence | Open-Meteo place search, consented GPS, tab-scoped location, hourly/seven-day forecasts, rainfall, wind, soil estimates, ET₀, activity screening, crop guidance, disease and extreme-weather indicators. | Upstream coverage, freshness and free-tier cooldowns can limit live use. Forecast-based indicators require field checks and official warnings from the issuing authority. |
| Market Intelligence | Dated daily mandi reports with explicit price-unit evidence, deterministic scenarios and profit/expense calculations, and grounded AI-assisted report interpretation. | The production historical snapshot, seasonal comparisons, price forecasts and prediction ranges remain gated by historical provenance, units, licensing and validated forecast artifacts. Selling scenarios cannot substitute unverified units or forecast values. |
| Government Schemes Advisor | Reviewed central and selected state catalog, search, eligibility screening, document/application guidance, recommendations and private bookmarks. | Catalog/state coverage and fresh application windows vary. The administering authority determines eligibility. PM-KUSUM and AIF fresh intake remain unverified. |
| AI Farming Assistant | English/Hindi/Hinglish evidence-grounded chat, citations, context, saved/temporary conversations, optional farm context, approved module tools, browser dictation and consented Gemini narration. | Availability depends on the pinned knowledge release, configured Firebase/Gemini access, quota and each integrated module's evidence. Speech recognition varies by browser/device. |

The shared platform includes English/Hindi and Light/Dark preferences, responsive navigation, private farmer/farm profiles, and a personalized Dashboard. The [approved specification](docs/FEATURE_SPEC.md) retains 64 module features and 11 shared requirements. The release gates in [the roadmap](docs/ROADMAP.md) and [publication review](docs/publication-review.md) remain in force. The superseded tracked legacy application has been retired. Historical source is available in Git history; local held originals and research data remain excluded.

Current deployments (owner-managed): [Frontend](https://futurecrop.vercel.app) · [Backend health](https://futurecrop-api.onrender.com/health/ready). The final local Batch 3 changes require owner approval and deployment.

## Run the frontend

Use Node.js 24 LTS. The project pins Node.js 24.24.0 in [frontend/.nvmrc](frontend/.nvmrc), and verification used npm 11.21.3. Use `nvm install` from `frontend/` if the pinned version is missing.

From the repository root, install the locked dependencies and start Vite:

```sh
cd frontend
nvm use
npm ci
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open `http://127.0.0.1:5173` and use the backend command below in a second terminal for application data. With no local override, the API base setting defaults to `http://127.0.0.1:8000`. If the backend is unavailable, the shell and module links remain usable. The header and the page offer separate retry controls, and module capability badges reflect validated metadata. The development-only showcase runs without API requests.

| Path | Page |
|---|---|
| `/` | Dashboard |
| `/crop` | Regional suitability, soil analysis, comparison and fertilizer guidance |
| `/weather` | AgriWeather dashboard with location selection, local forecasts, and rainfall, wind, soil, and ET₀ analysis |
| `/market` | Mandi reports, calculators, insights and data-gated historical/forecast features |
| `/schemes` | Government Schemes directory, eligibility screening, application guidance, and private bookmarks |
| `/assistant` | Grounded chat, history, module context, dictation and Gemini narration |
| `/login`, `/register`, `/forgot-password` | Firebase email and password flows when configured |
| `/account`, `/profile`, `/farm-profile` | Protected account and editable farmer/farm profiles |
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

The checked-in Vercel configuration rewrites supported SPA routes and preserves static assets. Configure the frontend variables separately for Production and Preview builds. See the deployment checklist in [configuration](docs/CONFIGURATION.md#production-and-hosting).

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
| `GET /api/v1/modules` | Five registered modules and their 64 approved feature definitions |
| `GET /api/v1/crop/status` | Crop Intelligence metadata |
| `GET /api/v1/weather/status` | AgriWeather Intelligence metadata |
| `GET /api/v1/weather/locations` | Indian place and postal-code search |
| `GET /api/v1/weather/forecast` | Current modeled conditions and 48-hour and seven-day forecasts |
| `GET /api/v1/market/status` | Market Intelligence metadata |
| `GET /api/v1/schemes/status` | Government Schemes Advisor metadata |
| `GET /api/v1/assistant/status` | AI Farming Assistant metadata |
| `GET /api/v1/auth/me` | Protected Firebase UID, email, and email verification status |

Liveness checks that the process responds. Readiness covers initialization of the current backend foundation. When a feature adds a required runtime dependency, extend readiness to check initialization of that dependency and return HTTP 503 while the service cannot accept requests. Public startup and readiness remain independent of optional provider credentials and private storage. Individual endpoints validate service availability and enforce their own release gates.

The module status routes describe implemented capability and the approved feature scope. For example, `GET /api/v1/weather/status` returns `{"id":"weather","name":"AgriWeather Intelligence","status":"available","planned_features":23}`. Weather forecast data is available through the separate weather endpoints. See the [API contracts](docs/API_CONTRACTS.md) for fields, units, and attribution.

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

## Technology stack

The frontend uses React, TypeScript, Vite, Tailwind CSS, React Router, and Recharts for weather charts. ESLint, Vitest, and Testing Library support development. Frontend dependencies are locked in [package-lock.json](frontend/package-lock.json). The backend uses Python 3.11, FastAPI, Uvicorn, Pydantic, and Pydantic Settings, with pytest and pytest-cov for testing. Its environment is locked in [uv.lock](backend/uv.lock). Weather forecasts use Open-Meteo. The frontend also uses i18next and the Firebase Web SDK. Firestore stores owner-scoped private records through the backend Firebase Admin SDK. The Assistant uses the verified SQLite FTS5/BM25 knowledge index and server-side Gemini chat and speech through HTTPX. Data.gov.in supplies daily mandi prices. Deployment uses Vercel for the SPA and Render for the FastAPI service. Optional offline model training and data preparation are isolated from runtime inference.

## Security and configuration

- Public local startup runs without dotenv files. Configure independently owned credentials in the ignored local environment files for private and AI/market features. See the [configuration guide](docs/CONFIGURATION.md) for environment precedence, production settings, and safe templates.
- Keep private credentials server-side in approved secret stores or ignored local environment files. The [backend template](backend/.env.example) and [frontend template](frontend/.env.example) document the active settings.
- The current application uses only separately configured owner-controlled services. The retired legacy configuration is preserved in repository history.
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
