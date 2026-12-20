# FutureCrop architecture

The [feature specification](FEATURE_SPEC.md) defines approved behavior, the [decision log](DECISIONS.md) records rationale and conditions, and the [roadmap](ROADMAP.md) sequences implementation.

## Implemented backend foundation

The backend foundation runs one FastAPI application in one Uvicorn process. The system routes are unversioned. Module metadata routes share the `/api/v1` prefix.

| Location | Responsibility |
|---|---|
| [backend/app/main.py](../backend/app/main.py) | Exposes `app.main:app` for Uvicorn. FastAPI serves `/docs`, `/redoc`, and `/openapi.json`. |
| [backend/app/factory.py](../backend/app/factory.py) | Creates the FastAPI application, registers shared middleware and error handlers, and mounts the system and versioned routers. Tests can supply isolated settings. |
| [backend/app/modules/system/](../backend/app/modules/system) | Serves `GET /`, `GET /health/live`, and `GET /health/ready` with the original typed responses. Readiness covers the backend foundation. |
| [backend/app/api/router.py](../backend/app/api/router.py) | Owns `/api/v1`, serves `GET /api/v1/modules`, and mounts the crop, weather, market, schemes, and assistant routers. |
| [backend/app/modules/](../backend/app/modules) | Contains the five domain packages. Each router serves `GET /api/v1/{module}/status` for its domain. Shared schemas, one metadata registry, and a common status handler keep discovery and status consistent. |
| [backend/app/core/config.py](../backend/app/core/config.py) | Validates typed backend settings from the process environment, optional backend dotenv file, and defaults before startup. |
| [backend/app/core/errors.py](../backend/app/core/errors.py) and [middleware.py](../backend/app/core/middleware.py) | Define safe error responses and validation issues, assign request IDs, and handle unexpected HTTP request failures. |

The registry supplies module identifiers, display names, implementation status, and planned feature counts. Discovery derives its total from those entries. Weather currently reports `available`; Crop, Market, Schemes and Assistant report `partial` according to the reviewed registry. Those statuses describe module capability independently of provider connectivity. Cross-module operations reuse direct, in-process service functions. The production UI displays capability badges and keeps the 64-feature counts in the metadata contract.

The backend applies route-specific CORS methods and approved headers for public reads, assessment POSTs and authenticated history/profile operations, with credentialed CORS disabled. The frontend reads the public `VITE_API_BASE_URL` through one typed configuration module. Vite and the browser share its validation rules, and production builds require an explicit HTTPS URL. Navigation remains usable when the API is unavailable. See [environment configuration](CONFIGURATION.md).

## Implemented communication layer

HTTP requests pass through correlation, CORS, and the unexpected-error boundary before reaching FastAPI's exception handlers and routes. The ordering gives CORS access to standardized error responses, including unexpected 500s, and assigns an ID even to CORS preflights handled within the application. API and health responses use no-store and nosniff headers. Unexpected failures log the server-controlled request ID without exception details. Startup faults and responses already sent to the client have separate handling limits. See [API contracts](API_CONTRACTS.md).

The [frontend API layer](../frontend/src/api) uses native Fetch, a 15-second request deadline, caller cancellation, and runtime guards for the typed JSON routes. It preserves the configured backend base path, refuses redirects, and uses safe errors for invalid HTTP responses and transport failures.

The persistent header performs a fresh, no-store readiness probe. Validated normal API traffic can trigger a single bounded recovery attempt. If it establishes reachability but readiness remains unverified, the header reports that distinction. The Dashboard joins capability metadata by module ID. A module route fetches only its own status and validates that the response ID matches. The development showcase sits outside the shell and makes no backend requests.

The [request hook](../frontend/src/hooks/useApiRequest.ts) scopes results to the current request and attempt. It aborts on unmount, route changes that replace the request, and effect cleanup. Each error exposes manual retry for that request. Loading and failure preserve local navigation. A validated readiness response is necessary for a ready indicator. Provider cooldowns honor Retry-After. There is no keep-alive polling or automatic provider retry from the UI. See [API contracts](API_CONTRACTS.md).

## Implemented frontend routing and layout

[App.tsx](../frontend/src/App.tsx) uses React Router in Declarative Mode with `BrowserRouter`, `Routes`, and nested routes. A persistent [application layout](../frontend/src/components/layout/AppLayout.tsx) provides a sidebar, responsive header, modal mobile drawer, and main content region. The `Outlet` switches pages while keeping the shell mounted. Path changes set the document title, return the viewport to the top, and move focus to the main landmark.

[Navigation metadata](../frontend/src/navigation/modules.ts) defines Dashboard and the five product paths in the approved Weather-first display order. The sidebar, drawer, and Dashboard cards use that order. The Dashboard joins API entries by ID, so the registry can retain its existing response order and remain authoritative for the approved feature contract. The [pages directory](../frontend/src/pages) contains all five implemented module workspaces, account/profile pages, Dashboard and the frontend catch-all.

VF.4 applies a persistent sidebar from 1024 CSS px and a modal drawer below that threshold. The personalized Dashboard presents saved farm context, location-scoped weather, rule-based crop assessment previews, dated market reports and scheme information, plus Assistant shortcuts. Backend readiness refers to service health. [Design system](DESIGN_SYSTEM.md#application-layout-and-navigation)

Vite enables `/dev/design-system` only when starting its development server. Production builds omit the route and the showcase code. The checked-in Vercel rewrite configuration covers supported nested SPA routes. Direct URL and refresh behavior on the deployed revision remain owner acceptance checks. See the [selected React Router routing documentation](https://reactrouter.com/7.18.7/start/declarative/routing).

VF.2 adds a theme provider above the router and a same-origin pre-React bootstrap. The provider changes root appearance attributes and stores only a validated local preference in `futurecrop.theme`. Tailwind utilities read theme-aware semantic variables. Routes and backend requests stay independent of appearance. See the [implemented design system](DESIGN_SYSTEM.md) for the token roles, font provenance, and first-paint evidence.

## System and domain boundaries

One React and TypeScript frontend talks to one modular FastAPI backend over typed JSON contracts. The backend is a modular monolith with five independently organized domains: Crop Intelligence, AgriWeather Intelligence, Market Intelligence, AI Farming Assistant, and Government Schemes Advisor. Each domain owns its request/response models, application services, and rules. Shared infrastructure handles configuration, token verification, request validation conventions, timeouts, caching, errors, and provider clients. Domain modules communicate through explicit service interfaces inside the process.

```mermaid
flowchart LR
    Farmer["Farmer browser"] --> Frontend["React and TypeScript frontend"]
    Frontend --> Auth["Firebase Authentication"]
    Frontend -->|Typed JSON and ID token where required| API["FastAPI API and shared controls"]
    subgraph Backend["One FastAPI modular monolith"]
        API --> Crop["Crop Intelligence"]
        API --> Weather["AgriWeather Intelligence"]
        API --> Market["Market Intelligence"]
        API --> Assistant["AI Farming Assistant"]
        API --> Schemes["Government Schemes Advisor"]
    end
    API -->|Verify ID tokens| Auth
    API -->|Owner-scoped documents| Firestore["Firestore"]
    Crop --> CropModel["Trusted crop artifact and feature contract"]
    Weather --> Provider["Open-Meteo"]
    Market --> Prices["Versioned market read model"]
    Assistant --> Corpus["Curated agricultural knowledge base"]
    Assistant --> Gemini["Gemini API"]
    Schemes --> Catalog["Curated scheme catalog"]
```

| Domain | Responsibilities and boundaries |
|---|---|
| Crop Intelligence | Validate measurement units and feature ranges, apply a trusted feature pipeline, rank supported crops, and combine model outputs with separately sourced suitability rules. Record model and rule versions. |
| AgriWeather Intelligence | Resolve a selected location, normalize provider forecasts and units, and evaluate approved advisory rules. Distinguish observations, forecasts, model estimates, and official warnings. |
| Market Intelligence | Query verified observations from a versioned read model, expose dates and provenance, and serve only validated forecast horizons and ranges. Preserve series identity across commodity, market, variety, grade, date, and units. |
| AI Farming Assistant | Retrieve curated evidence and call approved internal read-only functions. Keep provider credentials and orchestration in the backend. |
| Government Schemes Advisor | Manage the published, curated catalog and deterministic eligibility rules. Attach official links, administering authority, and last-verified dates to every published record. |

## Request flow and access policy

```mermaid
sequenceDiagram
    participant UI as React frontend
    participant IDP as Firebase Auth
    participant API as FastAPI shared boundary
    participant Domain as Domain service
    participant Source as Provider or approved read model
    opt Private or AI route
        UI->>IDP: Obtain Firebase ID token
        IDP-->>UI: Return ID token
    end
    UI->>API: Send typed request and token where required
    API->>API: Apply auth policy, validation and request limits
    alt Invalid or unauthorized request
        API-->>UI: Safe error and status
    else Request allowed
        API->>Domain: Pass validated inputs and verified scope
        Domain->>Source: Read required data
        Source-->>Domain: Data or unavailable signal
        Domain-->>API: Typed response or domain error
        API-->>UI: Data and provenance or safe error
    end
```

- Public read-only weather, crop, market, and scheme capabilities may be accessible without login where appropriate. Limit request cost and provider usage even for public endpoints.
- Private farmer and farm profiles, saved schemes, chat history, and stored personalized data require authentication. Verify Firebase ID tokens server-side on private routes. Derive owner identity from verified credentials and enforce it for each private read or write. Public scheme screening accepts transient volunteered facts without reading or writing profiles. Importing compatible saved facts is a separate, explicit action through the owner-scoped profile API.
- AI requests require authentication and appropriate abuse controls, including bounded request sizes, rate and cost controls, and validated tool arguments.
- Finalize exact endpoint-level access during implementation. Review configured origins, token audience and issuer handling, secure storage policies, and Firebase rules or service IAM against the selected access path.
- Validate both provider and user input. Use explicit units and timestamps, typed request/response models, and one public error convention. Distinguish stale, partial, and unavailable data. Cache public provider results by normalized inputs and freshness policy. Keep user-scoped results isolated. Redact secret-bearing URLs and internal errors from public responses and logs.

## Storage, ingestion, and model training

- **Firestore** stores private user documents such as profiles, saved schemes, and chat history. Store only data needed by approved features. Enforce owner scope in the backend and in Firestore rules where browser access is enabled. Scope server credentials and IAM separately.
- **SQLite or an equivalent versioned market read model** serves verified observations. Each build preserves source, normalized identifiers, observation dates and units, and freshness metadata. A read-only snapshot can accompany a deployment. Any mutable ingestion store needs durable storage outside an ephemeral service filesystem.
- **Government schemes and agricultural knowledge** use curated, attributable catalogs. Preserve canonical source links, permission and verification records, and effective dates or coverage where relevant.
- **Model artifacts** come from reproducible training with approved data. Keep dataset, feature pipeline, runtime, evaluation, and artifact version records. Verify artifact integrity and compatibility before promotion.

```mermaid
flowchart LR
    Source["Approved crop and real mandi sources"] --> Validate["Offline ingestion and provenance validation"]
    Validate --> ReadModel["Versioned market read model"]
    Validate --> Dataset["Versioned training datasets"]
    Dataset --> Train["Offline crop and market training"]
    Train --> Eval["Held-out or rolling-origin evaluation against baselines"]
    Eval --> Gate{"Data rights and quality gates passed?"}
    Gate -->|Yes| Artifact["Versioned trusted artifact and evaluation report"]
    Gate -->|No| Hold["Record blocker and withhold artifact"]
    Artifact --> Runtime["FastAPI inference"]
    ReadModel --> Runtime
```

The Market dashboard derives deterministic insights from responses already loaded for the selected report or series. Its financial calculations remain separate from market evidence. The internal [Market context builder](../backend/app/modules/market/context.py) prepares bounded, typed evidence for the Assistant and explicit AI Market Insights. It accepts validated results from market services, matches exact series identity and units, and applies public source policy regardless of runtime mode. It has no HTTP route, model integration, or financial or account inputs.

Market ingestion, evaluation, and training occur in separate offline or scheduled jobs. Normal API request handlers read released data and perform bounded inference only. Forecasting remains unavailable for series without adequate real history or an evaluated horizon. Legacy synthetic price records and untrusted serialized artifacts stay outside the serving pipeline.

## AI Farming Assistant

Phase 12.3 adds controlled evidence retrieval inside the assistant module. The app package owns the reviewed source manifest, typed knowledge records, query normalization and read-only SQLite reader. Offline acquisition, extraction, build and evaluation reuse these contracts. Startup verifies the configured public index against the bundled corpus and its reviewed digests. An unavailable index leaves the rest of the modular monolith ready.

The provider-independent evidence context bounds public summaries and citations, carries missing inputs and typed domain operations, and resolves only citation IDs present in the current request. Phase 13.1 consumes this context in-process. Gemini sees only matched agricultural concepts, approved coarse labels and eligible reviewed summaries. Gemini proposes an ordered list of evidence and citation IDs. The result validator verifies each complete citation set and renders the corresponding reviewed wording from that context. Phase 13.3 adds read-only execution for the reviewed agricultural operation identifiers. The registry reports Partially available. [Chat contract](API_CONTRACTS.md#assistant-chat) · [Evaluation and handoff](AI_ASSISTANT.md)

```mermaid
flowchart LR
    UI["Temporary authenticated conversation"] --> Auth["Firebase verification"]
    Auth --> Policy["Privacy, safety and request limits"]
    Policy --> Retrieval["Approved SQLite evidence"]
    Policy --> Local["Local notices and module links"]
    Retrieval --> Projection["Allowlisted concepts and approved text"]
    Projection --> Gemini["Gemini REST structured response"]
    Gemini --> Grounding["Exact claims and context-scoped citations"]
    Retrieval --> Grounding
    Grounding --> UI
    Local --> UI
```

Phase 13.2 resolves context locally from bounded agricultural fields. Temporary sessions keep one typed context per owner and session ID in process memory. Explicitly saved sessions use owner-scoped Firestore through Admin. Each conversation stores its transcript and citation snapshots in the same bounded document, with a transactional lease that guards concurrent or duplicate submissions. Explicit farm opt-in permits a categorical projection from the existing profile service. Provider requests cross the existing public-evidence boundary with approved crop, state, stage and season values. Private histories and profile projections stay on the application side. Phase 13.3 also permits a separate, explicit owner-scoped coordinate projection for weather. [Conversation storage and privacy](AI_ASSISTANT.md#private-conversations-and-farm-context)

## Core technology stack

| Area | Implementation and release conditions |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS, React Router, Recharts, i18next, and Vitest. Keep chart data available in a readable text or table form. |
| Backend | Python 3.11 is the baseline. FastAPI, Pydantic, Pydantic Settings, HTTPX, uv, and pytest. |
| ML and data processing | Offline scikit-learn, pandas, and NumPy workflows. Crop classification and market forecasting remain behind the reviewed data/model release gates. SHAP and XGBoost require evidence of measured improvement and a viable serving footprint. |
| AI | Gemini REST API for grounded answers and consented audio narration, SQLite full-text retrieval, and validated read-only module operations. Browser Speech Recognition provides consented dictation. Embeddings and FAISS require evidence from retrieval evaluation and profiling. |
| External services and data | Firebase Authentication, Firestore, Open-Meteo, live Data.gov.in daily mandi reports, and verified government scheme sources. Historical mandi coverage and forecast release remain gated. |
| Development and deployment | Git, GitHub, GitHub Actions, Vercel frontend and Render backend. Hosted resource limits, provider quotas, cold starts, storage requirements and operational checks remain release considerations. |

The frontend and backend lockfiles define the tested dependencies. Providers and deployment hosts require owner-controlled configuration and ongoing operational verification.

## Automated testing

The frontend uses Node.js 24 LTS and a dedicated Vitest configuration. Pure API tests run under Node with mocked Fetch, and component, hook, and routing tests use React Testing Library with jsdom. Tests have their own type-checking project and configuration. Production Vite continues to validate the public API base URL independently.

Backend pytest fixtures use isolated configuration and in-process transports. Context-managed FastAPI TestClient uses `httpx2` for lifespan-aware tests. V8 and pytest-cov report coverage of the frontend and modern backend source. Live browser and hosted verification are separate checks. See the [testing guide](TESTING.md).

## Proposed repository structure

This layout describes the intended end state. The implemented backend files are listed in the foundation section above.

```text
FutureCrop/
  frontend/
    src/
      api/
      components/
        layout/
        ui/
      navigation/
      pages/
      features/
        auth/
        dashboard/
        crop/
        weather/
        market/
        schemes/
        assistant/
      hooks/
      services/
      types/
      locales/
      routes/
    tests/
  backend/
    app/
      main.py
      api/
      core/
      modules/
        system/
        crop/
        weather/
        market/
        schemes/
        assistant/
      integrations/
    tests/
  ml/
    crop/
    market/
    artifacts/
  data/
    crop/
    market/
    schemes/
    knowledge_base/
  scripts/
  docs/
  .github/workflows/
  AGENTS.md
  README.md
  .gitignore
```


### Agricultural module orchestration

The Assistant calls existing domain services directly through [AgriculturalTools](../backend/app/modules/assistant/tools.py). A deterministic router bounds the operations and runs independent groups concurrently. Each result projects typed domain data into bounded, context-scoped evidence with attribution, original measurement and freshness. Gemini receives reviewed static candidates for chat. The separate authenticated Market Insights action reuses the same provider and rate gate. It can send curated numerical summaries of eligible public market results for selection, with all displayed values rendered from the server. Credentials, identifiers, saved profile details, private field assessments and financial calculations remain outside provider input. Production ML and historical publication decisions remain with their domain release gates.

The final batch loads weather translation resources with the module formatting layer, defers the weather Recharts chunk until forecast charts render, and retains the existing lazy route boundaries. The same Dashboard/AgriWeather tab-scoped location cache and backend request deduplication continue to apply. Private Firestore operations require verified owner identities. Production Uvicorn access logging is disabled within the application lifespan, in addition to the documented startup flag. Hosting-edge logs require separate owner configuration. The knowledge release and crop/market model release gates retain their existing verification and approved digests.
