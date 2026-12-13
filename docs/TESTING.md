# FutureCrop automated testing

Use Node.js 24 LTS with the patch pinned in [frontend/.nvmrc](../frontend/.nvmrc). Phase 2.9 was verified on Apple Silicon with Node.js 24.24.0 and npm 11.21.3. Use Python 3.11 and uv for the backend. Backend verification used Python 3.11.17 and uv 0.13.1. [Node.js 24 release archive](https://nodejs.org/en/download/archive/v24)

## Setup and commands

From the repository root, activate the project runtime in `frontend/` and install the lockfile.

```sh
cd frontend
nvm use
node --version
npm --version
npm ci
npm test
npm run test:watch
```

Run `nvm install` from `frontend/` if the pinned runtime is missing. If an existing nvm installation has not been loaded into the current shell, run `. "$HOME/.nvm/nvm.sh" --no-use` first. Runtime selection is per shell. No global default needs to change. Exit watch mode before starting other checks in that terminal.

From `frontend/`, run static checks, coverage, and the production build.

```sh
npm run lint
npm run typecheck
npm run test:coverage
VITE_API_BASE_URL=https://api.example.com npm run build
```

The example HTTPS URL is reserved for build verification. Frontend tests run with the backend stopped and use their own API URL. Use the local Vite and Uvicorn commands in the [README](../README.md) when checking actual connectivity.

From the repository root in a second terminal, prepare and test the backend.

```sh
cd backend
uv sync --locked
uv run pytest -q
uv run pytest --cov=app --cov-report=term-missing --cov-report=html
```

## Test organization and isolation

| Layer | Files and boundary |
|---|---|
| Frontend API unit tests | `frontend/tests/api.test.ts` runs under Node. All 16 cases from the former Node harness keep their names and assertions in Vitest. Fetch is mocked and request construction, aborts, timeouts, and runtime guards are exercised. |
| Hook and component tests | `frontend/tests/*.test.tsx` opts into jsdom. React Testing Library renders the hooks and components directly. Shared fixtures control fetch responses and provide deferred promises for races and retries. |
| Frontend routing tests | `App.test.tsx` exercises the real router and uses controlled API responses. The test supplies minimal missing jsdom dialog methods and dispatches cancel and backdrop events. Browser-native modality, viewport behavior, and assistive technology require separate verification. |
| Backend API integration tests | `backend/tests/` uses isolated FastAPI instances and in-process ASGI transports. Context-managed `TestClient` runs startup and shutdown. Tests for rendered server errors retain `raise_server_exceptions=False`. The existing concurrent request-ID case uses HTTPX `ASGITransport` without lifecycle dependencies. |
| Browser integration tests | `frontend/e2e/*.spec.ts` runs through Playwright only. Ordinary live tests use the actual local FastAPI backend, controlled failures use route interception, and the production preview uses isolated HTTPS fixtures. |

The [Vitest configuration](../frontend/vitest.config.ts) uses its own React transform, disables dotenv loading, and supplies `https://api.example.test/preview` as a deterministic fixture base. [Setup](../frontend/tests/setup.ts) installs DOM matchers in jsdom, rejects unmocked Fetch and XMLHttpRequest, and resets the rendered DOM, spies, timers, globals, and environment stubs after each test. An attempted unmocked call fails the case even if application code handles the error. Browser document loading and physical interactions are outside these tests. [Vitest configuration](https://vitest.dev/config/) · [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/)

The backend fixture removes inherited `FUTURECROP_` variables, loads settings without the real dotenv file, and rejects socket connections, outbound datagrams, and host lookup for in-process tests. Tests that exercise dotenv write only synthetic values in temporary directories. The existing isolated startup subprocess also guards network operations. No test requires credentials or a provider integration.

Starlette 1.10.0 prefers `httpx2` and deprecated its plain HTTPX fallback for `TestClient`. The backend uses development-only `httpx2==2.18.1` with the existing fixtures. The separate locked HTTPX dependency stays available for the concurrent ASGI test. Direct verification confirmed FastAPI's `TestClient` inherits from `httpx2.Client` and imports without the previous warning. HTTPX `ASGITransport` does not manage lifespan. [Starlette TestClient](https://starlette.dev/testclient/) · [HTTPX ASGI transport](https://www.python-httpx.org/advanced/transports/#asgi-transport)

## Playwright browser tests

Run `uv sync --locked` first from `backend/`. From `frontend/`, use Node.js 24 through `nvm use` and run `npm ci`. Browser binaries are installed in Playwright's per-user cache outside the repository. `PLAYWRIGHT_SKIP_BROWSER_GC=1` can preserve cached browsers used by earlier Playwright versions.

```sh
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium firefox webkit
npm run test:e2e
npm run test:e2e:chromium
npm run test:e2e:headed
npm run test:e2e:production
```

`test:e2e` runs the three desktop and two mobile projects. `test:e2e:chromium` runs desktop and mobile Chromium. `test:e2e:headed` uses the same development matrix in visible windows. `test:e2e:production` builds and serves a separate production bundle and runs the Chromium preview project. The configuration uses two workers, zero retries, isolated contexts, named locators, and retrying assertions. Chromium handles the longer fault-injection and process-lifecycle cases once. Desktop projects begin at 1440 × 900 and also check 768 px, 1024 px, and a short 1024 × 330 viewport. The Pixel 7 Chromium and iPhone 15 WebKit profiles check 393 px and 320 px wide layouts. WebKit on macOS uses Option-Tab in the desktop keyboard test to include links. [Playwright projects](https://playwright.dev/docs/test-projects) · [Apple keyboard shortcuts](https://support.apple.com/guide/safari/keyboard-shortcuts-and-gestures-cpsh003/mac)

| Run | Frontend URL and command | API and environment |
|---|---|---|
| Development | `http://127.0.0.1:45173` via `npm run dev -- --host 127.0.0.1 --port 45173 --strictPort` | `http://127.0.0.1:48001` via `uv run --locked --offline --no-python-downloads uvicorn app.main:app --host 127.0.0.1 --port 48001 --no-access-log`. The frontend API URL points at this backend. |
| Shutdown and recovery | `http://127.0.0.1:45174` via a worker-owned Vite server with a temporary optimizer cache | Dedicated Uvicorn process on `http://127.0.0.1:48002` using the same Uvicorn command with port 48002. Only that process is stopped and restarted. |
| Production preview | `http://127.0.0.1:44173` via `npm run build && npm run preview -- --host 127.0.0.1 --port 44173 --strictPort` | The build uses the reserved `https://api.example.test` URL. Playwright fulfills its requests with fixtures and blocks unhandled external browser requests. |

Both live backends use `FUTURECROP_ENVIRONMENT=test`, `FUTURECROP_DEBUG=false`, `FUTURECROP_LOG_LEVEL=INFO`, and a `FUTURECROP_CORS_ORIGINS` JSON array containing only their paired frontend origin. The runner waits for readiness and refuses to reuse an occupied server. The recovery case also checks that its backend port is free before starting and cleans up both owned services even when assertions fail. Free the reported test port or stop the other test run if one is occupied. Stop your normal Vite server before testing from the same checkout because Vite holds a project lock even on a different port. [Playwright web server configuration](https://playwright.dev/docs/test-webserver)

The controlled tests intercept individual requests on the development servers. They exercise delayed loading, failed fetches, unsafe error details, invalid payloads, and aborts. The timeout case advances Playwright's clock through the existing 15-second application deadline. The dedicated shutdown case makes real network requests and stops the actual temporary Uvicorn process. The production preview tests the actual compiled SPA with controlled responses. Hosted HTTPS connectivity and hosting-level SPA rewrites require deployment verification.

### Reports and traces

```sh
npm run test:e2e:report
npx playwright show-report playwright-report/production
trace_file=$(find test-results -name trace.zip -print -quit)
if [ -n "$trace_file" ]; then npx playwright show-trace "$trace_file"; fi
```

HTML reports are in `frontend/playwright-report/development/index.html` and `frontend/playwright-report/production/index.html`. Failure screenshots, traces, and diagnostic context are under `frontend/test-results/development/` and `frontend/test-results/production/`. These folders are ignored by Git. A clean run produces a report and may have no failure traces. [Playwright Trace Viewer](https://playwright.dev/docs/trace-viewer)

## Theme infrastructure verification

From `frontend/`, run the theme unit cases with `npm test -- tests/theme.test.tsx`. For browser coverage use `npm run test:e2e -- e2e/theme.spec.ts e2e/mobile.spec.ts` and `npm run test:e2e:production`. The full development matrix also tests live module status, routing, controlled errors, real backend shutdown and recovery, responsive behavior, and accessibility. The completed VF.2 matrix passed 69 development executions and 4 production executions across 38 unique browser tests. It preserves all 32 prior definitions. The unit regression suite has 79 frontend tests, including 11 theme-policy and persistence cases. Backend checks remain at 83 tests.

The theme tests compare actual element bounds at identical viewport sizes and data states, exercise saved selection, system changes, and keyboard activation of the Sun/Moon switch, and count backend requests before and after switching appearance. The showcase retains draft text and density and loads local Latin and Devanagari faces. Browser contrast assertions use the computed color and composited ancestor backgrounds. The production test serves the bootstrap on a nested route with a same-origin script, stylesheet and font policy, holds back the app module, and inspects the canvas and CSS `color-scheme` while the React root is empty. It also checks the SVG favicon response. The preview uses intercepted API fixtures and reserved HTTPS configuration.

To reproduce the owner smoke check, start the modern frontend and backend as described in the [README](../README.md). Use a clean browser context to check System, then toggle between Light and Dark and reload a module URL after each change. Use **Use system appearance** in Account and change the OS appearance to verify that the interface follows it again. At 320 and 393 px check that the toggle and the navigation drawer both fit in the header. Use Tab to reach the switch and press Space or Enter to toggle. Open `/dev/design-system`, enter a preview label, select a density, and change the theme before submitting. Verify the input remains and review the Hindi and rupee specimens. Stop and restart the backend and check that the two Retry controls still work from the Dashboard. During a theme change with stable data, Network should show no new readiness, registry, or module-status request.

## Component surface and motion verification

Run `npm test -- tests/ui.test.tsx` and `npm run test:e2e -- e2e/components.spec.ts e2e/mobile.spec.ts e2e/theme.spec.ts` from `frontend/`. VF.3 adds seven Vitest cases covering Card surfaces and static semantics, idle/busy button identity, required/disabled fields, native multiple selection, and labeled badges and decorative skeletons. The four new Playwright definitions cover geometry and form state, motion, glass and its fallback, and mobile layout. All 38 prior Playwright definitions remain.

The browser suite checks Light/Dark bounds within 0.6 CSS px at 320, 393, 768, 1024, and 1440 px after font loading, plus scroll, drafts, density, button activation, and zero showcase API requests. The glass test samples composited screenshot pixels behind text over the actual showcase gradient. To exercise fallback, it intercepts the served Vite stylesheet, makes the backdrop-filter `@supports` condition evaluate false, and reruns the page without changing the base rule. It verifies the opaque color, border, unchanged geometry, contrast, and link/form operation in both themes. The theme contrast test also checks opaque control, status, and API error states.

The VF.3 browser run passed 80 development and four production-preview executions across 42 unique definitions, with zero failures, skips, flaky results, or retries. The full regression suites passed 86 Vitest and 83 pytest cases. Review screenshots are local in `frontend/test-results/vf3-review/` and remain ignored.

## VF.4 workspace verification

From `frontend/`, run `npm test`, `npm run test:coverage`, `npm run test:e2e`, and `npm run test:e2e:production`. The Dashboard unit suite exercises shuffled registry entries, truthful loading and error states, and keyboard activation of Explore modules. The Playwright workspace tests compare Light and Dark after fonts load at 320, 393, 768, 1024, and 1440 CSS px with a 0.6 CSS px tolerance. They check the header, hero, artwork, registry, and bento cards, ensure the artwork retains height on mobile, and verify no additional requests during theme changes. Desktop, tablet, and emulated mobile checks cover the canonical order, narrow and short viewport navigation, drawer focus, and reduced motion. The production test serves the compiled artwork and exercises the CSS fallback branch for both themes. [Workspace browser tests](../frontend/e2e/workspace.spec.ts)

The contrast checks sample actual composited browser pixels for hero text, the registry gradient and glass, the featured Weather card, sidebar links, and readiness badge. The theme suite also checks error colors, control boundaries, and focus. Both run in Playwright Chromium, Firefox, and WebKit. [Measured contrast](DESIGN_SYSTEM.md#vf4-workspace-contrast)

The local review pairs are under `frontend/test-results/vf4-review/`. Use matching theme pairs for the connected Dashboard at desktop, tablet, and mobile widths, the mobile drawer, the Weather placeholder, and the Dashboard with the dedicated local backend stopped. The folder also contains focused hero and registry images. Git ignores these captures and the browser reports. Physical-device, screen-reader, and hosted checks remain open.

For owner acceptance, start both services using the [local commands](../README.md). Open `http://127.0.0.1:5173` and verify the header readiness and the registry totals of five modules and 64 planned features. Check sidebar, drawer, and card order and the counts in that order (23, 10, 8, 12, 11). At 320, 393, 768, 1024, and 1440 CSS px verify that artwork is visible, text clears the controls, the layout fits, and the desktop sidebar starts at 1024 px. Use Tab and Enter to activate Explore modules. Focus should move to the Planned modules heading, followed by the Weather card on the next navigation step. Open the drawer below 1024 px, test Tab and Shift+Tab containment, then Escape, the close control, and backdrop dismissal. Check focus restoration and background scroll unlocking.

While scrolled, switch Light, Dark, and System. The route, scroll and contents should stay put, and the Network panel should show zero new readiness, registry, or module-status requests from theme changes. Reload `/weather`, test Back and Forward, and recover from `/unknown` with Back to Dashboard. Stop the backend and reload the Dashboard. Counts and backend readiness should switch to the unavailable states while links still work. Restart it and use Retry connection and Retry module discovery to recover without a reload. Check `/dev/design-system` for independent operation, and run the production preview suite to check its exclusion from the compiled application. Enable Reduce Motion and verify the drawer opens and closes immediately while keeping normal focus behavior.

## VF.5 final visual and performance verification

Run the [full setup and suite commands](#setup-and-commands), including both Playwright matrices. The theme cases cover invalid and blocked storage on a direct route, layout geometry and request counts, and representative English and Hindi specimens with local font files present and unavailable. The workspace case attaches the actual maximum Light/Dark bounding-box delta for each of the five widths and composited contrast readings. Accessibility cases exercise 320 × 400 CSS px reflow and 200% root text size. The production-preview case tests the compiled glass fallback with the real declaration disabled through an intercepted stylesheet. The recovery case stops and restarts the dedicated local backend.

The local `frontend/test-results/vf5-review/` evidence contains the raw performance JSON and the capture and measurement scripts. To repeat the performance comparison from `frontend/`, activate the pinned runtime and build with `VITE_API_BASE_URL=https://api.example.com npm run build`. Use a separate folder with the VF.4 `09b4194` build made with the same API setting, then run `node test-results/vf5-review/reproduce-performance.mjs /absolute/path/to/vf4/dist dist test-results/vf5-review/performance.json`. The script starts and closes its own loopback previews, intercepts API fixtures, and uses three fresh cold-cache contexts per browser profile. Avoid a concurrent build or browser suite during measurement. The capture script uses the modern backend with no external providers. [Performance methodology and results](VISUAL_FOUNDATION_ACCEPTANCE.md#local-production-performance) · [Owner checklist](VISUAL_FOUNDATION_ACCEPTANCE.md#manual-owner-acceptance-checklist)

## Adding tests for future modules

1. Add API contract cases to the Node suite when request construction, validation, or error handling changes. Keep fixtures typed or deliberately malformed as required by the case.
2. Add a jsdom test near the relevant test group for loading, populated, unavailable, or failed states. Render the real component, select controls by role and name, and assert the visible result. Use `user-event` for keyboard or pointer interactions.
3. Use deferred promises and explicit resolution order for cancellation or stale data. Use fake timers when testing deadlines. Represent provider data with clearly synthetic fixtures and supply controlled responses through Fetch.
4. Add backend API coverage to the relevant pytest file. Use the shared app or a fresh test-only app for custom routes. Keep provider calls outside tests and preserve request IDs and safe public error contracts.

## Coverage baseline

| Suite | Measured coverage | HTML report |
|---|---|---|
| Frontend V8 | 84.85% statements, 88.35% branches, 91.15% functions, 86.35% lines | `frontend/coverage/index.html` |
| Backend coverage.py | 95.87% combined, 96.74% statements (326 of 337), 90.00% branches (45 of 50) | `backend/htmlcov/index.html` |

Frontend V8 coverage includes all `src/**/*.ts` and `src/**/*.tsx` files, including files the suite never imports. Type declarations have no executable code and are excluded. Tests, tooling config, stylesheets, and build output are outside the source include. Backend coverage includes modern `app` code with branch measurement enabled. Tests, virtual environments, generated files, and legacy services are outside that source scope. Generated reports stay ignored. The baseline has no coverage threshold. [V8 coverage](https://vitest.dev/guide/coverage) · [pytest-cov reporting](https://pytest-cov.readthedocs.io/en/latest/reporting.html)

Remaining gaps include the frontend bootstrap, several URL validation branches, browser-native drawer behavior, and showcase interactions outside the covered path. Backend gaps include entrypoint coverage from the isolated subprocess, some error-mapping and configuration-load branches, and exceptions after a response has started. A localhost browser smoke check verified app startup and connectivity separately. jsdom and mocked requests do not establish visual fidelity, responsive layout, contrast, real scrolling, physical touch, complete focus trapping, or screen-reader behavior.
