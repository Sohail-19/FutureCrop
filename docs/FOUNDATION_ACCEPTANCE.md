# FutureCrop Phase 2 foundation acceptance

Phase 2.10 verifies a local React, TypeScript, Vite, Tailwind CSS, and React Router frontend connected to the modular FastAPI backend. Node.js 24.24.0 LTS with npm 11.21.3 and Python 3.11.17 with uv 0.13.1 were used on Apple Silicon macOS 27.2.1. The application starts through its modern frontend and backend entrypoints. No legacy services, provider credentials, or external agricultural data are required. The approved scope remains 64 product features and 11 shared platform capabilities. The five agricultural modules remain planned.

All ten Phase 2 implementation tasks are complete. The owner completed Phase 2.10 manual verification and accepted the technical foundation. The final Phase 2 commit and push remain pending. Production release readiness has separate open requirements. See the [feature specification](FEATURE_SPEC.md) and [progress tracker](PROGRESS.md).

## Foundation review

| Phase | Implemented | Verification and remaining limitations |
|---|---|---|
| 2.1 | React, TypeScript, and Vite initialization | Node 24 locked install, lint, type checking, and HTTPS-configured build pass. Hosted frontend verification remains open. |
| 2.2 | Tailwind CSS and shared design system | Component regressions and the live development showcase are covered. Physical-device use and assistive-technology evaluation remain open. |
| 2.3 | FastAPI startup, health endpoints, and API documentation | The isolated startup and health tests pass. Loopback readiness and live browser connectivity are exercised. Hosted runtime behavior remains open. |
| 2.4 | Modular backend and registry | All five status endpoints and the discovery total of 64 planned features are verified through live development requests. Agricultural workflows remain planned. |
| 2.5 | Environment validation and exact-origin CORS | Pytest covers settings and CORS. Playwright checks live allowed and denied origins, preflights, and production URL validation. Hosted settings and TLS remain open. |
| 2.6 | Typed client, safe errors, request IDs, and cancellation | Existing client tests pass. Browser failure cases cover safe errors, the default deadline, and late-response protection. Proxy and deployment behavior remain open. |
| 2.7 | Responsive application shell and navigation | Desktop and mobile projects cover routing, refresh, history, focus, and drawer behavior. Mobile coverage uses emulation. |
| 2.8 | Live readiness and module metadata | Browser tests read actual FastAPI data and recover in place after a dedicated Uvicorn process stops and restarts. Production preview uses intercepted API fixtures. |
| 2.9 | Frontend and backend automated testing | All 68 frontend and 83 backend tests pass. Coverage matches the previous baseline. The TestClient deprecation warning remains resolved. See the [coverage gaps](TESTING.md#coverage-baseline). |
| 2.10 | Playwright and foundation verification | Reproducible localhost browser projects, controlled failures, a real process shutdown scenario, and production preview checks. The owner confirmed all 16 manual acceptance checks passed. The final Git commit and push are pending. |

## Manual owner acceptance

The owner confirmed Playwright installation and configuration, the three desktop browser projects, and mobile browser emulation. The owner verified actual backend connectivity, all five module endpoints, navigation, refresh, browser history, genuine backend shutdown and recovery, controlled network failures, cancellation, stale-response protection, responsive layout, and keyboard behavior. The owner also confirmed all three production preview tests, all 151 regression tests, lint, type checking, build, and coverage checks, and reviewed this report and Git hygiene.

## Browser results

The suite has **32 unique definitions** and **58 project executions** per complete development and production cycle. There are 29 development definitions and 3 production definitions. The development definitions cover live connectivity and module status (6), API and CORS contracts (1), navigation and showcase isolation (3), genuine shutdown and recovery (1), controlled failures (12), desktop and mobile layout and drawer behavior (5), and desktop keyboard and landmark checks (1). Production covers URL validation, compiled SPA navigation and refresh, and exclusion of the development showcase.

| Project | Browser | Passing executions |
|---|---|---:|
| Chromium desktop | Chrome Headless Shell 159.0.8154.6 | 25 |
| Firefox desktop | Firefox 159.0 | 11 |
| WebKit desktop | WebKit 27.2 | 11 |
| Mobile Chromium | Pixel 7 emulation | 4 |
| Mobile WebKit | iPhone 15 emulation | 4 |
| Production preview | Chromium desktop | 3 |

Both final cycles passed all 58 executions with zero retries, failures, skips, or flaky results. An earlier partial run passed 41 of 43 executions. The two failures exposed Vite's shared project lock and WebKit's macOS keyboard traversal convention. The recovery test now starts its own Vite instance with a temporary optimizer cache, and the desktop WebKit test uses Option-Tab. The first full development run passed 52 of 55. Three assertions matched both live regions on the Dashboard and now target the failure announcement by its text. These changes were confined to the test harness.

## Live, controlled, and build evidence

- Actual loopback requests returned readiness, five planned modules, and the registry counts 10, 23, 8, 12, and 11, totaling 64. The dedicated Uvicorn process was stopped and restarted. During the outage, navigation stayed available and live counts disappeared. Both retry controls restored the Dashboard in the same browser document.
- The API integration test verified exact allowed and denied CORS origins, preflight behavior, server-generated request IDs, a sanitized 404 with a matching ID, and 405 method handling. The browser checks verified direct links, nested refresh, browser history, route focus, accessible drawer controls, and scroll-lock cleanup.
- Controlled requests verified delayed loading, network failure, malformed JSON and response shape, mismatched module IDs, recognized readiness 503, safe 404/422/500/503 messages and support references, and one request per retry. A virtual clock exercised the unchanged 15-second deadline. Late responses from cancelled module requests did not overwrite the selected page.
- Missing and HTTP production API URLs failed validation, and an explicit HTTPS URL produced a working preview. The preview used intercepted responses to a reserved HTTPS URL. Nested routes survived refresh and the development showcase remained unavailable. The separate development showcase made no backend requests.
- With `VITE_API_BASE_URL=https://api.example.com`, the production HTML, JavaScript, and CSS matched the `ad9a8ab` baseline byte for byte.

## Automated totals and coverage

| Suite | Unique tests | Passing executions per complete run |
|---|---:|---:|
| Frontend Vitest | 68 | 68 |
| Backend pytest | 83 | 83 |
| Playwright end-to-end | 32 | 58 |
| **Total** | **183** | **209** |

Frontend V8 coverage is 84.85% statements, 88.35% branches, 91.15% functions, and 86.35% lines. Backend coverage is 95.87% combined, 96.74% statements, and 90.00% branches. These metrics come from the existing 151 regression tests and are reported separately from browser executions. See the [testing guide](TESTING.md) for scope and exclusions.

Node.js 24.24.0 LTS and npm 11.21.3 were verified. The move to Node.js 24 resolved the Node.js 20 end-of-life issue for the project. The supported `httpx2` development dependency resolved the Starlette TestClient deprecation warning. Existing production application assets and the approved feature scope were preserved.

## Reproduce the verification

Run from `backend/`:

```sh
uv sync --locked
uv run pytest -q
uv run pytest --cov=app --cov-report=term-missing --cov-report=html
```

Run from `frontend/`:

```sh
nvm use
npm ci
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium firefox webkit
npm test
npm run test:coverage
npm run lint
npm run typecheck
VITE_API_BASE_URL=https://api.example.com npm run build
npm run test:e2e
npm run test:e2e:production
```

View the development report with `npm run test:e2e:report` and the production report with `npx playwright show-report playwright-report/production`. See the [testing guide](TESTING.md#playwright-browser-tests) for process ownership, ports, and failure trace commands.

## Production release readiness

- Hosted HTTPS connectivity, host-specific SPA fallback, resource limits, and operational behavior require verification at deployment. The local preview uses controlled API responses at a reserved HTTPS URL.
- Chromium, Firefox, and WebKit runs provide targeted browser coverage. Physical-device testing, actual screen-reader testing, and additional browser and operating-system combinations remain open, including Safari on physical Apple devices.
- Release still depends on legacy credential revocation or rotation, review of prior distributions, publication authorization, verified dataset provenance and agricultural data, and owner-controlled external services. Existing publication exclusions stay in force.

## Design checkpoint

The FutureCrop UI/UX Design Blueprint is the next approved activity after the final Phase 2 commit and push are verified. It will establish an original, premium, unified FutureCrop visual identity. Existing applications may serve as inspiration. The blueprint will use original designs and avoid directly copying existing products.

The blueprint will include custom interface mockups for the Dashboard and all five modules, plus authentication and farmer profile interfaces. It will establish desktop, tablet, and mobile layouts, typography, colors, iconography, shared components, charts, motion, and interaction patterns while preserving the approved 64 product features and 11 shared platform capabilities.

The owner must approve the completed blueprint and final visual direction before final design implementation or Phase 3 begins.
