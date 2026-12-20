# FutureCrop environment configuration

The frontend and backend start independently. Public pages work without Firebase. The account routes need an owner-controlled Firebase project and backend credentials.

## Backend settings

The backend uses process environment variables first, then the optional `backend/.env`, then code defaults. The dotenv path is anchored to the backend project regardless of where Uvicorn starts. Use the [backend dotenv template](../backend/.env.example) when you need local overrides.

| Variable | Default | Supported values |
|---|---|---|
| `FUTURECROP_ENVIRONMENT` | `development` | `development`, `test`, or `production` |
| `FUTURECROP_DEBUG` | `false` | Boolean. Use `true` only for trusted local debugging. Production requires `false`. |
| `FUTURECROP_LOG_LEVEL` | `INFO` | `DEBUG`, `INFO`, `WARNING`, `ERROR`, or `CRITICAL` |
| `FUTURECROP_CORS_ORIGINS` | `["http://localhost:5173","http://127.0.0.1:5173"]` | JSON array of HTTP(S) origins. Production requires an explicit, nonempty HTTPS allowlist. |
| `FUTURECROP_WEATHER_CACHE_TTL_SECONDS` | `600` | Whole seconds in `1–3600`. Forecasts also expire when their calendar or hourly window stops covering the request. |
| `FUTURECROP_WEATHER_REQUESTS_PER_MINUTE` | `30` | Outbound attempts per process over a rolling minute, `1–600`, shared by weather forecasts and location search. |
| `FUTURECROP_WEATHER_REQUESTS_PER_DAY` | `600` | Outbound attempts per process over a rolling 24 hours, `1–10000`. |
| `FUTURECROP_OGD_API_KEY` | Unset | Owner-controlled Data.gov.in key. An empty or malformed key disables live market prices. Keep it in backend secrets. |
| `FUTURECROP_MARKET_CACHE_TTL_SECONDS` | `300` | Whole seconds in `1–3600`. Used for successful daily-provider pages. |
| `FUTURECROP_MARKET_REQUESTS_PER_MINUTE` | `20` | Outbound daily-price attempts per process over a rolling minute, `1–600`. |
| `FUTURECROP_MARKET_REQUESTS_PER_DAY` | `300` | Outbound daily-price attempts per process over a rolling 24 hours, `1–10000`. |
| `FUTURECROP_MARKET_SNAPSHOT_PATH` | Unset | Explicit SQLite file. Relative paths resolve under `backend/`. No directory discovery. |
| `FUTURECROP_MARKET_SNAPSHOT_SHA256` | Unset | SHA-256 of the exact reviewed snapshot file. Required for production history. Optional integrity pin for local inspection. |
| `FUTURECROP_MARKET_FORECAST_REGISTRY_PATH` | Unset | Explicit plain-JSON registry file, limited to 1 MiB. Relative paths resolve under `backend/`. |
| `FUTURECROP_MARKET_FORECAST_REGISTRY_SHA256` | Unset | SHA-256 of the exact registry file. Required whenever a registry path is configured. |
| `FUTURECROP_FIREBASE_PROJECT_ID` | Unset | Exact project ID of the owner-controlled Firebase Web app. Empty or malformed values leave verification disabled. |
| `FUTURECROP_FIREBASE_ADMIN_CREDENTIALS_FILE` | Unset | Optional absolute path to an existing service-account JSON for the same Firebase project. Keep the file outside the repository. When blank, Firebase uses standard Application Default Credentials. |
| `FUTURECROP_FIRESTORE_ENABLED` | `false` | Enables the server-side profile store on the project’s `(default)` Firestore database. |
| `FUTURECROP_KNOWLEDGE_INDEX_PATH` | Unset | Explicit approved SQLite artifact path. The dated release receipt uses the same basename with `.release.json`. |
| `FUTURECROP_KNOWLEDGE_INDEX_SHA256` | Unset | Lowercase SHA-256 of the approved SQLite file. |
| `FUTURECROP_KNOWLEDGE_MANIFEST_SHA256` | Unset | Lowercase SHA-256 of the canonical checked-in corpus manifest. |

Use origins such as `https://frontend.example.com` with an optional port. Exclude paths, trailing slashes, query strings, fragments, embedded credentials, and wildcards. Origins are normalized to lowercase hosts with default ports omitted. Production rejects localhost names, literal loopback addresses including IPv4-mapped IPv6, and unspecified addresses. Production origins should be explicitly approved by the operator. Validation checks syntax and policy without network access.

Settings are validated before the app begins serving requests. Errors identify the setting or production rule without displaying the rejected value. The configured log level applies to the `futurecrop` application logger. Uvicorn manages its own server logging. The local command uses `--no-access-log` and the production application disables the Uvicorn access logger during lifespan to avoid recording private query strings. Hosting-edge and proxy access logs still require separate owner-controlled sanitization.

Weather uses the keyless non-commercial Open-Meteo endpoints. A runtime serving forecasts and place search needs HTTPS egress to `api.open-meteo.com` and `geocoding-api.open-meteo.com`, and an IANA timezone database for Python's `zoneinfo`. Startup and readiness do not require provider access. Coordinates and search terms are sent to Open-Meteo on cache misses. Keep raw query strings out of access logs. Device location requires a browser secure context and permission. Search and manual coordinates remain available if device access fails. [Weather API contracts](API_CONTRACTS.md#weather-location-search) · [Browser geolocation requirements](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/getCurrentPosition)

### Approved agricultural knowledge index

Leave all three settings unset to disable retrieval. To enable it, build from the checked-in public corpus with `uv run --locked --offline --no-sync python -m offline.agri_knowledge build-index` from `backend/`. Copy `public-v1.sqlite3` and `public-v1.release.json` together from `offline/agri_knowledge/.local/` to a read-only location in the deployment image. Set the absolute artifact path and both reviewed digests printed by the build. Keep the pins in deployment configuration independent of the files at startup.

For Batch 2, the manifest and vocabulary changed. Prepare and approve the 43-source, 86-chunk artifact for the specific deployment environment before activating the backend revision. Follow [the Batch 2 release procedure](RAG_RETRIEVAL.md#batch-2-soil-report-evidence-release). The build uses reviewed summaries bundled with the application source. It needs no downloaded documents, private datasets, extraction dependency or persistent storage. Python's SQLite build must enable FTS5. Startup verifies both pins, schema, logical contents and the dated build receipt. Missing, corrupt, incompatible or unapproved releases leave public readiness and other modules available while authenticated retrieval returns 503. A dated receipt requires a rebuild if the existing artifact predates this release format.

The status route is public. Raw retrieval is opt-in through the index settings and requires the existing Firebase bearer verification. Production uses a configured HTTPS origin and keeps raw retrieval inside the backend. Chat has separate, process-local usage limits. [API contract](API_CONTRACTS.md#assistant-knowledge-retrieval) · [Retrieval build and verification](RAG_RETRIEVAL.md#phase-123-runtime-and-citation-integrity)

### Gemini Developer API

The assistant is opt-in. These backend settings are independent of Firebase and the Phase 12 index. Missing or invalid Gemini settings leave existing routes and readiness operational. The status `configured` means local checks passed. Model entitlement, credentials and project quota are verified only when the provider serves a request.

| Variable | Default | Supported values |
|---|---|---|
| `FUTURECROP_ASSISTANT_ENABLED` | `false` | Explicit `true` enables provider configuration. |
| `FUTURECROP_GEMINI_API_KEY` | Unset | Server-only Gemini Developer API key from the owner's eligible project. |
| `FUTURECROP_GEMINI_MODEL` | Unset | Use `gemini-3.5-flash-lite`. `gemini-4-hydrogen` is an explicit alternative after owner entitlement and answer evaluation. |
| `FUTURECROP_GEMINI_TTS_MODEL` | Unset | Optional Listen-only speech. Set `gemini-3.8-flash-tts` or `gemini-3.8-flash-lite-tts` after verifying the same project's free-tier access. Blank or unrecognized values disable Assistant narration; the UI reports that Gemini speech is unavailable and does not use device speech. |
| `FUTURECROP_ASSISTANT_TIMEOUT_SECONDS` | `20` | Integer, 2–45 seconds. |
| `FUTURECROP_ASSISTANT_MAX_INPUT_CHARS` | `512` | Integer, 64–512 characters. |
| `FUTURECROP_ASSISTANT_MAX_OUTPUT_TOKENS` | `900` | Integer, 160–1,800 generated tokens. |
| `FUTURECROP_ASSISTANT_CONCURRENCY` | `2` | Integer, 1–4 provider calls in flight per process. |
| `FUTURECROP_ASSISTANT_USER_REQUESTS_PER_MINUTE` | `4` | Integer, 1–30 accepted requests per authenticated user per process. |
| `FUTURECROP_ASSISTANT_GLOBAL_REQUESTS_PER_MINUTE` | `8` | Integer, 1–60 provider attempts per process. |
| `FUTURECROP_ASSISTANT_GLOBAL_REQUESTS_PER_DAY` | `60` | Integer, 1–1,000 provider attempts per 24 hours per process. |

In the owner's Google AI Studio project, confirm access to the selected model, verify active RPM/TPM/RPD limits and keep billing unlinked. Enter the key directly in ignored `backend/.env` or in the host's secret settings. Keep the key out of shell history, frontend configuration and test fixtures. Add `FUTURECROP_GEMINI_MODEL=gemini-3.5-flash-lite` and `FUTURECROP_ASSISTANT_ENABLED=true` there. Use the existing Firebase Authentication configuration and approved index path and pins described above. Restart the backend after configuration. Set app limits at or below the project's quota, allowing headroom for other project users. Provider access requires backend HTTPS egress to `generativelanguage.googleapis.com`. [Setup and owner verification](AI_ASSISTANT.md#owner-acceptance) · [Google pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite) · [Rate limits](https://aistudio.google.com/docs/rate-limits)

Before public deployment review Google's age, regional and data-use terms for the actual audience and operator. The current UI requires an adult acknowledgment before sending. Unpaid API data may be used to develop Google products and may receive human review. Do not send personal, confidential, or sensitive information. Paid-only audience rules apply for the EEA, Switzerland, and United Kingdom. [Gemini API terms](https://aistudio.google.com/docs/terms) · [Supported regions](https://aistudio.google.com/docs/available-regions)

## Frontend settings

| Variable | Development fallback | Production builds |
|---|---|---|
| `VITE_API_BASE_URL` | `http://127.0.0.1:8000` | An explicit valid HTTPS URL is required. |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` | Unset | Public settings from the same Firebase Web app. Missing or invalid settings leave auth disabled. |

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

## Owner setup for Firebase Authentication

1. Open the Firebase console and use **Add project** to create a new owner-controlled project. Keep the project on **Spark** and leave billing unlinked. Analytics is optional. Use regular Firebase Authentication with Email/Password. Spark currently limits password-reset emails to **150 per day** and applies anti-abuse controls, including account-creation limits. [Firebase pricing plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans) · [Authentication limits](https://firebase.google.com/docs/auth/limits)
2. In **Project settings → General → Your apps**, register a **Web** app. Copy `apiKey`, `authDomain`, `projectId`, and `appId` from its SDK config. This implementation uses the default `<project-id>.firebaseapp.com` authentication domain. These four values are public Web configuration. [Firebase Web config](https://firebase.google.com/docs/web/learn-more#config-object)
3. In **Build → Authentication → Get started → Sign-in method**, enable **Email/Password**. Keep Email link sign-in disabled. In **Authentication → Settings → User actions**, confirm **Email enumeration protection** is enabled. The login and reset screens use account-neutral responses. Firebase's public sign-up endpoint can still return `EMAIL_EXISTS` directly. Under **Templates → Password reset**, keep the Firebase-hosted action handler or verify the configured handler before testing. [Email/password and enumeration protection](https://firebase.google.com/docs/auth/web/password-auth) · [Provider behavior for sign-up and reset](https://docs.cloud.google.com/identity-platform/docs/admin/email-enumeration-protection)
4. In **Authentication → Settings → Authorized domains**, add `localhost` for local testing and the deployed frontend hostname when ready. Enter hostnames without paths or ports, and use HTTPS for the hosted app. New Firebase projects can omit localhost by default. For the local steps below, open `http://localhost:5173` as the browser origin. [Firebase authorized domains](https://firebase.google.com/docs/auth/faq-and-troubleshooting)
5. In the same Google Cloud project, provide a dedicated backend service identity with read access to Firebase Authentication. A predefined **Firebase Authentication Viewer** role (`roles/firebaseauth.viewer`) grants the `firebaseauth.users.get` permission used for revocation and disabled-account checks. Prefer workload-provided Application Default Credentials (ADC) on a host that supports them. Reuse an existing service-account JSON for local development and keep it outside the repository with permissions restricted to your user. [Firebase Admin setup and ADC](https://firebase.google.com/docs/admin/setup) · [Firebase Auth IAM roles](https://docs.cloud.google.com/iam/docs/roles-permissions/firebaseauth)
6. Put the following settings in the indicated ignored local files. Start with the existing templates if those files do not exist. Replace each placeholder with the corresponding value from step 2.

   `frontend/.env.development.local`

   ```dotenv
   VITE_API_BASE_URL=http://127.0.0.1:8000
   VITE_FIREBASE_API_KEY=<apiKey from Web config>
   VITE_FIREBASE_AUTH_DOMAIN=<authDomain from Web config>
   VITE_FIREBASE_PROJECT_ID=<projectId from Web config>
   VITE_FIREBASE_APP_ID=<appId from Web config>
   ```

   `backend/.env`

   ```dotenv
   FUTURECROP_FIREBASE_PROJECT_ID=<projectId from Web config>
   FUTURECROP_FIREBASE_ADMIN_CREDENTIALS_FILE="/absolute/path/to/existing-service-account.json"
   ```

7. For a local key file, store only its path in the ignored `backend/.env` and restrict that file to your user with `chmod 600 backend/.env` from the repository root. The backend loads this setting directly at startup, including from a fresh terminal. Leave it blank for host-provided ADC or for a deliberately inherited `GOOGLE_APPLICATION_CREDENTIALS` export. A configured file that is missing, invalid, or belongs to another project disables protected routes and logs a sanitized startup warning.

   ```sh
   cd "$HOME/Documents/FutureCrop/backend"
   uv run --locked --no-sync uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log
   ```

   To restart, stop the running backend with Ctrl+C in its terminal and run the same command again. If the locked local environment is missing, run `uv sync --locked` from `backend/` first. Register a test account at `/register`, open **Account**, and verify that the backend displays the account ID and email from the verified token. Refresh and switch themes, then sign out and reopen `/account` to check the login redirect. Confirm a wrong password gets a generic error. Request reset emails for a test account you control and an unused address, compare the messages, and follow the email link for the controlled account. Confirm public weather remains accessible when signed out.

The Firebase Admin SDK makes a Firebase user lookup for each protected request and needs egress to Google certificate, authentication, and credential endpoints. Missing or invalid server configuration leaves public readiness available and protected requests fail closed. Keep `FIREBASE_AUTH_EMULATOR_HOST` unset for normal use. The application disables protected verification whenever it is set. [Token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens) · [Revocation checks](https://firebase.google.com/docs/auth/admin/manage-sessions#detect_id_token_revocation)

## Owner setup for private profiles

1. In the existing owner-controlled Firebase project, keep **Spark** and open **Build → Firestore Database → Create database**. Choose **Standard edition**, **Native mode** if prompted, and database ID **`(default)`**. Reuse an existing compatible default database if one is already provisioned. Firestore allows one free database per project, with 1 GiB of storage, 50,000 document reads, 20,000 writes, and 20,000 deletes per day. Keep billing unlinked. [Firestore Standard setup](https://firebase.google.com/docs/firestore/quickstart) · [Free quota and limits](https://firebase.google.com/docs/firestore/quotas)
2. Select **Mumbai (`asia-south1`)** if it is available for the project. **Delhi (`asia-south2`)** is also listed for Standard edition. The location is permanent and might already be fixed by the project’s default resource location. Verify the console selection before creating the database. [Supported Firestore locations](https://firebase.google.com/docs/firestore/locations)
3. Use **Production mode** for the initial Firestore rules. In **Firestore Database → Rules** for the default database, paste the complete [`firestore.rules`](../firestore.rules) file and click **Publish**. The rule denies all direct client reads and writes. The Admin SDK uses IAM, so the backend separately enforces the verified UID for every profile operation. [Rules and server SDK access](https://firebase.google.com/docs/firestore/security/rules-structure)
4. In **Google Cloud Console → IAM & Admin → IAM**, locate the dedicated backend service account from auth setup. Keep **Firebase Authentication Viewer** and grant **Cloud Datastore User** (`roles/datastore.user`). Continue using the same backend ADC. Keep credentials outside the repository. [Firestore IAM roles](https://firebase.google.com/docs/firestore/security/iam)
5. Set `FUTURECROP_FIRESTORE_ENABLED=true` in ignored `backend/.env` for local use or the backend host environment. Keep `FUTURECROP_FIREBASE_PROJECT_ID` set to the same project and leave `FIRESTORE_EMULATOR_HOST` unset. Restart the backend. The frontend continues to use its existing Firebase Auth and API configuration.
6. Sign in using a test account and open **Account → Farmer profile** and **Farm profile**. Create and edit both records, refresh, then sign out and sign in again to check persistence. Use a second test account to verify its profiles start empty and stay separate. Delete the test farm through its confirmation action and check that the farmer profile still loads. Use synthetic details for this manual check.

The profile store uses one read for a GET, one write and one readback for a PUT, and one delete for a DELETE. It uses the existing Firebase Admin app and its default Firestore client. Unavailable storage returns 503 for profile operations while public weather and identity verification remain available. Profile request bodies and account data should be excluded from hosting access and diagnostics logs.

## Owner verification for private scheme bookmarks

Bookmarks reuse the same default Firestore database, IAM, Admin ADC and `FUTURECROP_FIRESTORE_ENABLED` setting as private profiles. Keep the deny-all browser rules in place. The Codex verification session had local project configuration but no usable ADC configured in its process or default location and no authorized test identities. Controlled testing exercised the actual API paths and an offline storage boundary. Live Firebase and Firestore verification still needs the owner's existing backend ADC and two dedicated test accounts in the configured project.

1. In the backend launch shell, activate the existing private Admin ADC. Start frontend and backend with the existing project settings and configured loopback origin. Keep credentials in the owner environment.
2. Sign in as test account A. Open `/schemes` and save a known scheme from a card or its details. Refresh and confirm that the bookmark, current verification date and catalog status persist. Send a second authenticated `PUT` for the same scheme with a local API client if checking the timestamp. Both responses should show the original `saved_at`.
3. Sign out and confirm the private list clears and the catalog remains usable. Sign in as test account B. It must not see account A's bookmark. Save and remove the same scheme for B. Sign in again as A and verify A's bookmark is still present.
4. Remove the test bookmark from A and confirm that both test accounts are clear. Restrict cleanup to these test bookmarks.


## Owner verification for private Assistant history

Use the existing Firebase project, Firestore default database, server-side ADC and `FUTURECROP_FIRESTORE_ENABLED=true`. Keep the deny-all browser rules. No new database, Firebase web variable or service plan is required. Private Assistant document writes need the same Admin document permissions as the existing profiles. A temporary conversation remains available when Firestore is disabled or unavailable. [Conversation storage and limits](AI_ASSISTANT.md#private-conversations-and-farm-context)

With two authorized test accounts, create a saved chat in the first account, say “I grow wheat in Punjab,” then ask “What soil is suitable for it?” Confirm the Punjab wheat citation. Refresh, reopen the chat and rename it. Sign in as the second account and verify the chat is absent. Return to the first account and delete the test conversation. Check its transcript is gone and that temporary mode creates no saved row. Use a dedicated test farm to check explicit personalization, then turn it off and ask an unrelated question. The automated run used a controlled Firestore adapter. The separate live probe verified Gemini context and citations without accessing an owner's Firebase or farm records.

## Production and hosting

Configure these values in the backend hosting environment. Replace the illustrative frontend origin with the exact approved origin of the deployed frontend.

```dotenv
FUTURECROP_ENVIRONMENT=production
FUTURECROP_DEBUG=false
FUTURECROP_LOG_LEVEL=INFO
FUTURECROP_CORS_ORIGINS=["https://frontend.example.com"]
```

Set the real public HTTPS API base URL in the frontend host's build environment. Provide the backend and frontend values in their respective hosting configuration. Production validation is one release requirement. Hosting, authorization, data provenance, and publication review still have their own release gates.

Terminate TLS at the hosting edge and restrict trusted proxy addresses in Uvicorn. The protected API requires the ASGI scheme to be HTTPS. When a proxy terminates TLS, configure trusted forwarded headers so Uvicorn can set that scheme. Use `--proxy-headers` and set `--forwarded-allow-ips` to the trusted proxy address or range. Keep direct backend ingress restricted. Add the four public Firebase values to the frontend build environment and supply private ADC only to the backend. [Uvicorn proxy settings](https://www.uvicorn.org/settings/#http)

### Vercel Production and Preview environments

Set `VITE_API_BASE_URL=https://futurecrop-api.onrender.com` and the four existing public Firebase Web settings in the Vercel **Production** environment. Vercel **Preview** builds have separate environment settings. For each explicitly approved preview, configure the Preview API base URL and public Firebase settings and rebuild. A missing API base URL fails the build by design. An approved preview origin must be added explicitly to backend CORS and Firebase authorized domains if private auth is tested. Prefer a stable, controlled preview hostname and avoid wildcard allowlists. Do not set backend secret variables in Vercel.

The frontend CSP restricts base/object/frame ancestors, form actions, fonts and media. Local fonts and Blob audio remain permitted. The current policy deliberately leaves connection origins configurable for Firebase and independently configured backends. Further script/connect restrictions need authenticated browser testing with the owner's approved domains. Backend request IDs and sanitized provider diagnostics are preserved. All API and health responses use no-store, and readiness Fetch bypasses cached responses.

The owner observed production HTTP 429 with `X-Provider-Error: provider-rate-limit` and `Retry-After: 24128`, while local weather retrieval succeeded. This confirms an upstream cooldown ending approximately 21 December 2026 at 05:30 IST. The exact upstream quota window and the shared IP attribution remain unverified. [Open-Meteo terms](https://open-meteo.com/en/terms) explicitly warn that shared platforms including Render can be throttled earlier than expected and suggest Cloudflare Workers, where limits apply per Cloudflare user. The public API is for non-commercial use, and [pricing guidance](https://open-meteo.com/en/pricing) explains that larger requests can count as multiple calls. FutureCrop’s process-local budgets count outbound HTTP attempts. They cannot establish the remaining upstream allowance. If shared-host throttling is confirmed, evaluate the officially supported Cloudflare Workers option within its [Free plan limits](https://developers.cloudflare.com/workers/platform/limits/) (currently 100,000 Worker requests/day and 10 ms CPU per request) and privacy requirements as a separate owner-approved deployment change. Those limits are distinct from Open-Meteo’s quota. Preserve the same upstream limits and cooldown behavior. The service's `provider-rate-limit` reason identifies upstream throttling, while `application-rate-limit` identifies the rolling process budget and `concurrency-limit` identifies occupied capacity. No live weather probe was made during the active cooldown. On HTTP 429 the parser uses Retry-After, or a valid absolute `X-RateLimit-Reset` within the documented daily window if Retry-After is missing or malformed. The fallback is 60 seconds when neither header is usable. Forecast and place-search caches, joined requests, and provider-wide cooldowns remain intact within a running backend process. Check sanitized Render logs for `provider=weather event=upstream_cooldown` and, when Open-Meteo supplies a recognized quota window, `event=upstream_quota_window window_seconds=...`. Wait for the indicated Retry-After before one manual request. Do not increase configured budgets or restart to bypass provider restrictions.

## Market data

Set the owner-controlled `FUTURECROP_OGD_API_KEY` in the ignored `backend/.env` or inject it as a process secret. Both the runtime and the offline acquisition tool use the same daily resource. The backend needs HTTPS egress to `api.data.gov.in` for live cache misses. The credential is sent only to that official endpoint. The application bypasses proxy defaults for the provider client, limits response sizes, and keeps the key outside standard HTTP client request logging. Disable raw access logs for API requests as specified above.

To inspect the mixed development snapshot, provide its exact path and start Uvicorn on loopback with `--no-proxy-headers` and `--no-access-log`. Connect directly over loopback. Development snapshot requests through a nonloopback peer, a nonlocal Host or forwarding headers are rejected. Use this mode only on a trusted workstation without a reverse proxy in front.

In production, give the server the file and SHA-256 of a separately approved snapshot. A correct digest establishes integrity. The service separately checks source policy, price definition, verified INR/quintal units, provenance and SQLite integrity. The current production allowlist covers only the official Data.gov.in daily resource. Schema version 1 is supported. History remains unavailable for a missing file, bad digest, incompatible schema, or a mixed or unverified snapshot. Keep the deployed file immutable for the process lifetime and deploy a new file to refresh it. Acquisition and rebuilds happen offline. All other modules and startup remain independent of market configuration. [Setup and verification commands](MARKET_DATA.md#phase-83-market-api) · [API contracts](API_CONTRACTS.md#market-intelligence-data)

Forecasting is optional. An unset, unreadable, invalid or digest-mismatched registry leaves current forecasts unavailable and the application ready. Exported research registries stay local. An operational release needs a separately approved registry and the exact approved market snapshot pinned together. The only added CORS permission is JSON POST on `/api/v1/market/decision` for already-configured origins. The browser receives no credentialed CORS permission. [Forecast review and activation](MARKET_MODEL_EVALUATION.md#phase-93-registry-and-release)


### Agricultural tools and AI Market Insights

Phase 13.3 adds no environment variables, provider credentials, data stores, or dependencies. Chat and explicit Market Insights generation share the existing per-user, global and concurrency limits. Budget usage counts provider attempts across both features. Weather data uses existing Open-Meteo settings and cache. AI Market Insights uses the existing Data.gov.in configuration and considers historical data only when the snapshot state is `public`. Crop and Market ML release gates still apply. Firebase bearer authentication is required for both endpoints. Firestore is needed only for saved conversations and explicitly authorized farm projections. Access and diagnostic logging must continue to omit request content and private identifiers.


## Production stability and owner acceptance

The Vercel project should use `frontend/` as its Root Directory, the existing npm/Vite build command and `dist` as its output. [vercel.json](../frontend/vercel.json) rewrites the five module routes, three private account/profile routes and three authentication routes to `index.html`. Static assets, Firebase-hosted password-reset actions and the development showcase are outside these rewrites. The configuration adds frame, base URI, object, MIME, referrer, camera, geolocation and microphone policies. The limited CSP is deliberately compatible with existing provider connections; a restrictive network/script CSP requires separate hosted verification.

The four request-budget settings above bound actual outbound attempts, including market retries, without charging cache hits or joined in-flight requests. These are conservative demonstration defaults, not confirmed provider quota allocations. Provider cooldowns are independent of application budgets and concurrency capacity. Process-local counters reset at restart and are separate for each worker; use a single backend worker for the current deployment and keep limits below the owner's actual provider allowance, accounting for any weighted calls and other clients. The backend exposes `Retry-After` and the allowlisted `X-Provider-Error` categories `application-rate-limit`, `provider-rate-limit`, `provider-overloaded`, and `concurrency-limit`. Frontend retry controls wait until the deadline, without automatically making a request when it expires. Logs use fixed provider event names and numeric delays, without coordinates, query filters or keys. Keep Uvicorn access logs disabled and verify platform proxy/access logs also exclude query strings.

### Production owner checklist

1. **Vercel:** Confirm the Root Directory, HTTPS `VITE_API_BASE_URL` and the existing public Firebase Web settings. Deploy the reviewed source checkpoint yourself. Open `/weather`, `/crop`, `/market`, `/schemes`, `/assistant`, `/login`, `/register`, `/forgot-password`, `/account`, `/profile`, and `/farm-profile` directly, then refresh them. Check static assets, authentication redirects, browser navigation and response security headers.
2. **Render:** Preserve the working knowledge artifact, adjacent receipt, absolute path and platform-specific SHA-256 pins. Confirm production mode, debug disabled, exact allowed frontend origin, the existing secure proxy/HTTPS behavior and no raw access URLs. Confirm `/health/ready` and `/api/v1/assistant/knowledge/status` after an actual service start; the frontend readiness recovery remains event-driven and has no keep-alive polling.
3. **Daily mandi prices:** The earlier production audit reported the daily provider as unconfigured. The owner now reports successful Market requests. If `/api/v1/market/data/status` reports an unconfigured daily provider, set `FUTURECROP_OGD_API_KEY` in the existing Render backend service's secret environment settings using the owner's currently valid Data.gov.in key. The local integration was verified with one bounded request on 19 December 2026, returning five validated observations dated through 19 December with no verified price denominators. After the owner redeploys, check `/api/v1/market/data/status`, load one real report, and confirm its market, observation date, source and unverified-unit warning. Keep restricted snapshots and unreleased forecast registries unconfigured. No key belongs in Vercel or source control.
4. **Firebase console:** Verify the owned project's Email/Password sign-in method, authorized production domain, correct Web app identifiers, `(default)` Firestore database, deployed deny-all client rules and appropriate Admin service-account permissions. Configure the existing service-account file path or authorized ADC in Render, paired with `FUTURECROP_FIREBASE_PROJECT_ID` and `FUTURECROP_FIRESTORE_ENABLED=true`. Never paste keys or private records into a review report.
5. **Private workflows:** With two owner-authorized test accounts, register/sign in, complete the password-reset flow, save and reload a farmer and farm profile, save and remove a scheme, and create/reopen/delete a saved Assistant conversation. Sign out and switch accounts to verify the previous account's records are never exposed. Confirm temporary chat remains non-persistent and Gemini-only narration still works.
6. **Provider recovery:** Choose a real weather location, inspect forecast/advisory freshness and navigate to the Dashboard and back. If a real limit occurs, check the localized reason, disabled Retry during the indicated wait, and manually retry after expiry. Do not artificially exhaust production quotas. Repeat the same principle for the daily market feed. Check sanitized Render provider events and actual provider allowance before adjusting budgets.

All cloud settings and live acceptance steps remain owner-controlled. This configuration does not activate historical market data or either production ML pipeline.
