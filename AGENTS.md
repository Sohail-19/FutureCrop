# FutureCrop development instructions

## Project identity

- Use **FutureCrop** as the project name, with no version suffix. It is an AI-powered agricultural decision support platform for farmers.
- Build a maintainable, reliable application that the owner can deploy independently as a personal portfolio and demonstration project. Target free-tier hosting and verify its fit before release.

## Architecture

- Use one React and TypeScript frontend and one FastAPI backend organized as a modular monolith.
- Organize business logic by feature module. Maintain typed API contracts and strict input validation.
- Centralize configuration, authentication, error handling, and provider integrations. Keep model training and data ingestion separate from runtime inference.
- Prefer the simplest architecture that meets the requirement. Introduce microservices, additional infrastructure, or major dependencies only with documented technical justification.

## Development workflow

1. Read this file and the relevant project documentation.
2. Inspect the existing implementation before editing.
3. Work within the assigned phase or task.
4. Preserve previously verified functionality.
5. Implement narrowly scoped, maintainable changes.
6. Run relevant automated checks and distinguish passing checks from unverified behavior.
7. Provide manual testing instructions.
8. Report changed files, verification results, limitations, and blockers.
9. Suggest a meaningful Git commit message.
10. Wait for explicit approval before proceeding to the next task.

Use the Node.js 24 runtime pinned in `frontend/.nvmrc` for frontend checks. Use the commands and fixture conventions in the [testing guide](docs/TESTING.md). Keep automated tests independent of credentials and live providers.

## Git and publication

- Initialize Git only on explicit instruction. The project owner controls Git operations, reviews changes, and performs manual testing.
- Automatic commits and pushes are prohibited. Force-pushes are prohibited. Change remotes or repository settings only with authorization.
- Exclude secrets, unapproved legacy assets, and generated artifacts from staging. Review staged files before recommending a commit.
- Preserve [publication exclusions](docs/publication-review.md) until explicit approval or verified replacement. Record evidence for ownership and licensing claims.

## Security

- Keep private credentials server-side. Hardcoding or exposing private credentials is prohibited. Keep legacy external accounts and credentials disconnected. Maintain safe environment templates with empty private values.
- Validate user input and external data. Verify authentication tokens on private API routes and enforce owner-scoped access to private data.
- Return safe public errors. Exclude raw provider exceptions, credential-bearing URLs, and internal tracebacks from responses.
- Deserialization of untrusted legacy pickle and joblib artifacts is prohibited.

## Data and machine learning

- Use real, sourced agricultural observations, market prices, and weather forecasts. Report only measured model evaluation metrics.
- Synthetic fixtures are permitted only in clearly labeled tests. Exclude them from production observations and model quality evaluations.
- Document dataset provenance, licensing, units, and feature definitions. Keep training pipelines reproducible and compare candidate models against simple baselines.
- Evaluate crop classifiers on appropriate held-out data and time-series models with chronological or rolling-origin validation.
- Distinguish model confidence from agronomic suitability. Communicate uncertainty and disable predictions whenever data quality or coverage is insufficient. Treat predictions as estimates.

## Agricultural advisory

- Use verified agricultural sources for crop, fertilizer, irrigation, and other farming recommendations. Explain the inputs and rules behind each recommendation.
- Label modeled soil moisture and soil temperature as estimates. Describe weather-based disease risk as favorable conditions for disease and forecast-based extremes as indicators from the forecast source. Identify official warnings only when an official source issued them.
- Respect crop stage, location, soil conditions, and applicable product-label requirements.

## AI Farming Assistant

- Ground factual answers in reliable sources. Cite verifiable evidence and identify uncertainty when evidence is insufficient. Fabricated citations, scheme benefits, eligibility criteria, and market data are prohibited.
- Keep Gemini credentials server-side. Use validated, allowlisted, read-only internal tool calls.
- Treat retrieved documents and user input as untrusted data. Protect private farm and account information.
- Start with simple retrieval and add complexity only when evaluation justifies it.

## Government schemes

- Use official, verified sources. Maintain official application links and last-verified dates.
- Apply deterministic eligibility criteria. Explain that the administering authority makes the final decision.
- Collection of Aadhaar numbers, bank account credentials, OTPs, and sensitive application documents is prohibited.

## UI and accessibility

- Use shared components and mobile-first layouts. Support Hindi and English across the agreed platform scope and Hinglish in the AI Farming Assistant.
- Include loading, empty, error, and unavailable-data states. Provide accessible labels, keyboard navigation, and readable chart alternatives.
- Keep media and motion lightweight. Publish only substantiated statistics, testimonials supported by evidence and permission, and accurate marketing claims.
- Keep one component hierarchy and layout across Light and Dark themes. Theme preference must preserve application state, focus, scroll, and request behavior.

## Scope and source of truth

[FEATURE_SPEC.md](docs/FEATURE_SPEC.md) defines the approved feature scope. Obtain explicit approval for additions to product features or modules. Before significant changes, consult the [architecture](docs/ARCHITECTURE.md), [roadmap](docs/ROADMAP.md), [progress tracker](docs/PROGRESS.md), [decision log](docs/DECISIONS.md), and [publication review](docs/publication-review.md).

These instructions, the feature specification, security and publication requirements, and the approved architecture govern the project. The [owner-approved UI/UX blueprint](docs/UI_UX_BLUEPRINT.md) governs the target visual design, followed by its canonical screen and component specifications and then the illustrative references. Keep the generated references outside the repository and production assets. The [design system](docs/DESIGN_SYSTEM.md) documents the implemented Phase 2 baseline. Follow the [Visual Foundation Plan](docs/VISUAL_FOUNDATION_PLAN.md) and complete owner acceptance of VF.5 before Phase 3.
