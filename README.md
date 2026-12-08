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

The legacy audit, credential containment, and technical Git setup are complete. The standalone React frontend runs a temporary design-system preview with shared UI examples and the five planned modules. The unified API, product features, and independent deployment are pending. The workspace retains disconnected legacy pages and services as migration references, and publication holds still apply. See the [progress tracker](docs/PROGRESS.md) for verification and open release requirements.

## Run the frontend

Use a maintained Node.js LTS release, preferably Node.js 24, with npm. The initial checks ran with Node.js 20.20.2 and npm 10.8.2. Node.js 20 is end-of-life.

From the repository root, install the locked dependencies and start Vite:

```sh
cd frontend
npm ci
npm run dev
```

Open the local URL Vite prints. The development preview runs independently of the legacy services and external application accounts.

From `frontend/`, run the checks and build:

```sh
npm run lint
npm run typecheck
npm run build
```

The production build is written to `frontend/dist/`.

## Target stack

The frontend foundation uses React, TypeScript, Vite, Tailwind CSS, and ESLint, with versions locked in [package-lock.json](frontend/package-lock.json). React Router, Recharts, i18next, and Vitest are planned. Python 3.11 is the proposed backend baseline, with FastAPI, Pydantic, HTTPX, uv, and Pytest. The target uses Firebase Authentication and Firestore for private documents, a versioned SQLite or equivalent market read model, Open-Meteo for forecasts, and server-side Gemini with curated retrieval. Vercel and Render are proposed hosts.

## Security and configuration

- Keep private credentials server-side in approved secret stores or ignored local environment files. The [weather template](backendWeather/.env.example) contains empty placeholders.
- [Legacy API configuration](legacy-config.js) and [Firebase web configuration](auth/firebase.js) are intentionally blank. Future integrations require accounts and services independently controlled by the owner.
- Keep unapproved source material, datasets, models, databases, and media on hold. Legacy serialized models require provenance review or replacement before use. See the [publication review](docs/publication-review.md).

## Project documentation

- [Development instructions](AGENTS.md)
- [Feature specification](docs/FEATURE_SPEC.md)
- [Target architecture](docs/ARCHITECTURE.md)
- [Frontend design system](docs/DESIGN_SYSTEM.md)
- [Roadmap](docs/ROADMAP.md)
- [Progress and blockers](docs/PROGRESS.md)
- [Decision log](docs/DECISIONS.md)
- [Publication review](docs/publication-review.md)
