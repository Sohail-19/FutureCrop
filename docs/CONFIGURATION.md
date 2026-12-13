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
| `FUTURECROP_FIREBASE_PROJECT_ID` | Unset | Exact project ID of the owner-controlled Firebase Web app. Empty or malformed values leave verification disabled. |
| `FUTURECROP_FIRESTORE_ENABLED` | `false` | Enables the server-side profile store on the project’s `(default)` Firestore database. |

Use origins such as `https://frontend.example.com` with an optional port. Exclude paths, trailing slashes, query strings, fragments, embedded credentials, and wildcards. Origins are normalized to lowercase hosts with default ports omitted. Production rejects localhost names, literal loopback addresses including IPv4-mapped IPv6, and unspecified addresses. Production origins should be explicitly approved by the operator. Validation checks syntax and policy without network access.

Settings are validated before the app begins serving requests. Errors identify the setting or production rule without displaying the rejected value. The configured log level applies to the `futurecrop` application logger. Uvicorn manages its own server and access logging. The local command uses `--no-access-log` to avoid recording raw request targets. Apply the same protection or sanitize access logs in hosting infrastructure.

Weather uses the keyless non-commercial Open-Meteo endpoints. A runtime serving forecasts and place search needs HTTPS egress to `api.open-meteo.com` and `geocoding-api.open-meteo.com`, and an IANA timezone database for Python's `zoneinfo`. Startup and readiness do not require provider access. Coordinates and search terms are sent to Open-Meteo on cache misses. Keep raw query strings out of access logs. Device location requires a browser secure context and permission. Search and manual coordinates remain available if device access fails. [Weather API contracts](API_CONTRACTS.md#weather-location-search) · [Browser geolocation requirements](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/getCurrentPosition)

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
5. In the same Google Cloud project, provide a dedicated backend service identity with read access to Firebase Authentication. A predefined **Firebase Authentication Viewer** role (`roles/firebaseauth.viewer`) grants the `firebaseauth.users.get` permission used for revocation and disabled-account checks. Prefer workload-provided Application Default Credentials (ADC) on a host that supports them. For a local key file, use **Google Cloud Console → IAM & Admin → Service Accounts**, select the dedicated account, and create a JSON key under **Keys** only if the project permits it. Keep the file outside the repository, restrict its permissions to your user, and export only its path into the backend shell. [Firebase Admin setup and ADC](https://firebase.google.com/docs/admin/setup) · [Firebase Auth IAM roles](https://docs.cloud.google.com/iam/docs/roles-permissions/firebaseauth)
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
   ```

7. When using a local key file, export the absolute path in the **backend** terminal before starting Uvicorn. ADC reads the process environment. A value placed only in `backend/.env` is insufficient. With workload-provided ADC, the export is unnecessary.

   ```sh
   export GOOGLE_APPLICATION_CREDENTIALS="$HOME/.config/futurecrop/futurecrop-service-account.json"
   ```

   Restart both services using the commands above. Register a test account at `/register`, open **Account**, and verify that the backend displays the account ID and email from the verified token. Refresh and switch themes, then sign out and reopen `/account` to check the login redirect. Confirm a wrong password gets a generic error. Request reset emails for a test account you control and an unused address, compare the messages, and follow the email link for the controlled account. Confirm public weather remains accessible when signed out.

The Firebase Admin SDK makes a Firebase user lookup for each protected request and needs egress to Google certificate, authentication, and credential endpoints. Missing or invalid server configuration leaves public readiness available and protected requests fail closed. Keep `FIREBASE_AUTH_EMULATOR_HOST` unset for normal use. The application disables protected verification whenever it is set. [Token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens) · [Revocation checks](https://firebase.google.com/docs/auth/admin/manage-sessions#detect_id_token_revocation)

## Owner setup for private profiles

1. In the existing owner-controlled Firebase project, keep **Spark** and open **Build → Firestore Database → Create database**. Choose **Standard edition**, **Native mode** if prompted, and database ID **`(default)`**. Reuse an existing compatible default database if one is already provisioned. Firestore allows one free database per project, with 1 GiB of storage, 50,000 document reads, 20,000 writes, and 20,000 deletes per day. Keep billing unlinked. [Firestore Standard setup](https://firebase.google.com/docs/firestore/quickstart) · [Free quota and limits](https://firebase.google.com/docs/firestore/quotas)
2. Select **Mumbai (`asia-south1`)** if it is available for the project. **Delhi (`asia-south2`)** is also listed for Standard edition. The location is permanent and might already be fixed by the project’s default resource location. Verify the console selection before creating the database. [Supported Firestore locations](https://firebase.google.com/docs/firestore/locations)
3. Use **Production mode** for the initial Firestore rules. In **Firestore Database → Rules** for the default database, paste the complete [`firestore.rules`](../firestore.rules) file and click **Publish**. The rule denies all direct client reads and writes. The Admin SDK uses IAM, so the backend separately enforces the verified UID for every profile operation. [Rules and server SDK access](https://firebase.google.com/docs/firestore/security/rules-structure)
4. In **Google Cloud Console → IAM & Admin → IAM**, locate the dedicated backend service account from auth setup. Keep **Firebase Authentication Viewer** and grant **Cloud Datastore User** (`roles/datastore.user`). Continue using the same backend ADC. Keep credentials outside the repository. [Firestore IAM roles](https://firebase.google.com/docs/firestore/security/iam)
5. Set `FUTURECROP_FIRESTORE_ENABLED=true` in ignored `backend/.env` for local use or the backend host environment. Keep `FUTURECROP_FIREBASE_PROJECT_ID` set to the same project and leave `FIRESTORE_EMULATOR_HOST` unset. Restart the backend. The frontend continues to use its existing Firebase Auth and API configuration.
6. Sign in using a test account and open **Account → Farmer profile** and **Farm profile**. Create and edit both records, refresh, then sign out and sign in again to check persistence. Use a second test account to verify its profiles start empty and stay separate. Delete the test farm through its confirmation action and check that the farmer profile still loads. Use synthetic details for this manual check.

The profile store uses one read for a GET, one write and one readback for a PUT, and one delete for a DELETE. It uses the existing Firebase Admin app and its default Firestore client. Unavailable storage returns 503 for profile operations while public weather and identity verification remain available. Profile request bodies and account data should be excluded from hosting access and diagnostics logs.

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

## Offline market acquisition

Set the owner-controlled `FUTURECROP_OGD_API_KEY` in the local backend dotenv file or as an environment secret for the offline mandi acquisition command. Market acquisition uses separate settings and the key is optional for FastAPI startup. See [market acquisition and API setup](MARKET_DATA.md).

## CORS and credentials

CORS uses the same configured origin allowlist throughout. The default policy permits GET, PUT and DELETE, with `Content-Type` and `Authorization` in addition to browser-safelisted headers. The exact crop paths `/api/v1/crop/suitability`, `/api/v1/crop/soil-health` and `/api/v1/crop/fertilizer-advice` permit POST with `Content-Type` and browser-safelisted headers. These assessments are read-only with respect to stored application data. A disallowed origin receives no origin permission on a normal request. Preflights with an unapproved origin, method or header return HTTP 400. Credentialed and cookie-based CORS are disabled.

Allowed origins can read the response's `X-Request-ID`, including on handled application errors. Starlette preflight responses retain their plain-text format. See [API contracts](API_CONTRACTS.md) for the request ID and error behavior at middleware and hosting boundaries.

CORS is a browser response policy. Clients can still send requests directly. The protected identity and profile routes verify Firebase ID tokens and check revocation regardless of the request origin.

Every variable prefixed with `VITE_` is public and can appear in the browser bundle. Keep provider credentials in the backend host's secret store when those integrations are implemented. Server-side requests protect credentials from browser inspection and make provider usage controls enforceable. Commit only the safe templates. Keep real dotenv files and private credential files ignored.

## Troubleshooting

- If the backend exits at startup, check the setting named in the error, its supported value, and the JSON array syntax for CORS. An inherited process variable overrides the dotenv file.
- If the header shows that it cannot connect, confirm the backend is listening at the configured URL and that `curl -i http://127.0.0.1:8000/health/ready` returns the expected local response. Compare the browser's full origin, including scheme and port, with the backend allowlist if curl works but the browser cannot read the API response. The allowlist expects origins without a final slash.
- After restarting the backend, use **Retry connection** and the page's retry control to refresh their independent requests. The header reflects the most recent readiness check, and a page can show a metadata failure even after readiness succeeds.
- If the frontend stops on configuration, supply a valid absolute base URL for the selected mode. For a build, confirm that an HTTPS value is explicitly available to Vite and contains no `/api/v1` suffix.
- If the sign-in form reports that configuration is required, check the four Firebase Web settings and restart Vite. If sign-in succeeds but account verification is unavailable, confirm both services use the same project ID, check the backend ADC identity and IAM role, and confirm the emulator variable is unset. Use the request ID for support.
