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
| Browser testing | Phase 2.9 uses a small localhost smoke check for live metadata, an offline state, and recovery. Full browser end-to-end infrastructure is assigned to Phase 2.10. |

The [Vitest configuration](../frontend/vitest.config.ts) uses its own React transform, disables dotenv loading, and supplies `https://api.example.test/preview` as a deterministic fixture base. [Setup](../frontend/tests/setup.ts) installs DOM matchers in jsdom, rejects unmocked Fetch and XMLHttpRequest, and resets the rendered DOM, spies, timers, globals, and environment stubs after each test. An attempted unmocked call fails the case even if application code handles the error. Browser document loading and physical interactions are outside these tests. [Vitest configuration](https://vitest.dev/config/) · [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/)

The backend fixture removes inherited `FUTURECROP_` variables, loads settings without the real dotenv file, and rejects socket connections, outbound datagrams, and host lookup for in-process tests. Tests that exercise dotenv write only synthetic values in temporary directories. The existing isolated startup subprocess also guards network operations. No test requires credentials or a provider integration.

Starlette 1.10.0 prefers `httpx2` and deprecated its plain HTTPX fallback for `TestClient`. The backend uses development-only `httpx2==2.18.1` with the existing fixtures. The separate locked HTTPX dependency stays available for the concurrent ASGI test. Direct verification confirmed FastAPI's `TestClient` inherits from `httpx2.Client` and imports without the previous warning. HTTPX `ASGITransport` does not manage lifespan. [Starlette TestClient](https://starlette.dev/testclient/) · [HTTPX ASGI transport](https://www.python-httpx.org/advanced/transports/#asgi-transport)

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
