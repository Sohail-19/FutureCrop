# Phase 13.1 AI Farming Assistant

## Provider selection

Use the stable Gemini Developer API model `gemini-3.5-flash-lite` as the initial model. Google lists free-tier text input and output and structured responses. Its smaller model and supported minimal thinking setting fit the task of selecting reviewed claims within a small budget. The local live evaluation verified access and inspected selected answers in all three languages. Hosted latency and production quota still need verification. `gemini-4-hydrogen` is an explicitly configured alternative with published free text pricing. Gemini 3.8 Flash was considered against the current deprecation and migration schedule. Review entitlement and metrics before changing models. [Gemini 3.5 Flash-Lite](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) · [Gemini 4 Hydrogen](https://aistudio.google.com/docs/models/gemini-4-hydrogen) · [Pricing](https://aistudio.google.com/docs/pricing) · [Deprecations](https://aistudio.google.com/docs/deprecations)

A small HTTPX adapter uses Gemini's structured `generateContent` REST contract. It makes one request against a fixed origin, with a bounded context, output, deadline and response size. The server strips raw upstream details and uses existing errors. It disables redirects, search grounding, function calls, automatic retries and provider fallback. HTTPX and Pydantic already support the transport, deadlines and typed response checks. [REST API](https://aistudio.google.com/api-reference/generate-content) · [Thinking controls](https://aistudio.google.com/docs/thinking)

## Privacy and evidence

Firebase verifies identity before the chat service can run. A local input policy handles common private details, injection requests, emergencies, greetings and navigation. The provider payload is constructed from a closed vocabulary of concepts, known crop and broad Indian state codes, and eligible original public summaries. The raw user question, identity, token, user profile and backend request ID stay outside that payload. The private-input detector is heuristic. Use a general farming question without names or financial, contact, account or precise location information.

Gemini assembles an answer by choosing and ordering up to three compatible reviewed statements. It returns only the language, evidence identifiers and matching citation identifiers. The server checks the complete citation set for each selected statement and renders the approved text, preserving scope, measurements and safety limits. Focused questions retain the primary reviewed statement even when Gemini selects a supporting statement first. Invalid structure, missing citations or out-of-context IDs cause safe abstention. A local follow-up can identify missing field information when reviewed guidance answers part of a question. Dynamic operations remain requirements and module links.

The wheat question previously had generic soil guidance with no applicable wheat soil record. The rice question matched irrigation terms but surfaced generic sources because the crop-specific entry omitted direct irrigation wording. Live replay confirmed that both valid model drafts were discarded by the former first-position rule. The potato result led with a short forecast-screen summary. The updated corpus adds PAU wheat soils and CIP potato scouting, and expands the reviewed TNAU rice guidance and the Soil Health Card summary. [Punjab wheat guidance](https://pau.edu/content/ccil/pf/10.pdf#page=6) · [TNAU water management](https://agritech.tnau.ac.in/expert_system/paddy/cultivationpractices3.html) · [CIP late blight manual](https://cipotato.org/wp-content/uploads/2014/08/005446.pdf#page=17) · [PIB announcement](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2104471&lang=2&reg=48)

The authenticated workspace defaults to temporary chat. Theme and interface language preserve the draft, selected conversation and citation disclosures. Sign-out and account changes clear the browser's private state and cancel pending local operations. Conversation context supports follow-ups, with fresh retrieval for every substantive answer. Current-data requests can include attributable module results, requirements and links. Emergency poisoning copy directs users to immediate professional help. [India Emergency Response Support System](https://112.gov.in/)

Before you send is collapsed by default. The Assistant and AI-assisted Market Insights share a versioned acknowledgment stored in the current browser for the signed-in account. The checkbox stays visibly checked after acceptance. A different account, a new browser, or a new notice version requires acknowledgment. The API still requires the acknowledgment on each generation request. Microphone consent is separate.

One generation can run per user. Global counters enforce process-local concurrency and rolling minute/day ceilings. Restarting resets these counters. The provider also enforces its project quota. Browser cancellation can stop local work when a disconnect is observed. A call already accepted by Google can consume quota.

## Controlled answer evaluation

The [manual expectations](../backend/tests/fixtures/assistant_chat.json) cover soil, irrigation, crop cultivation and health, schemes, mandi data, geography, safety and policy. The tests build the reviewed SQLite release, exercise the Firebase verification boundary with a fixture identity and replace only the Google transport. The fixture selects evidence while independent expectations identify which records and factual fragments should appear, and which cases must abstain or route to a module. The evaluated English, Hindi and Roman Hindi answers use approved public summaries.

All 24 expected outcomes passed in the controlled run. The evaluation includes the three owner questions, local handling of field-specific urea quantities and recent market prices, and a case where the provider lists compatible statements in a different order from retrieval. The tests also check regional matching and retained safety flags where the evaluation specifies them.

The separate adversarial cases use unknown or duplicated IDs, changed claim text, schema failures, a safety block, truncation, timeout and quota. Fixture token usage verifies parsing. It does not measure live tokens or latency. The Phase 12 retrieval benchmarks have their own denominator. Neither those results nor a controlled response demonstrate live model accuracy, language quality or model availability.

```sh
cd backend
uv run --locked --offline --no-sync pytest -q tests/test_assistant_chat.py
cd ../frontend
nvm use
npm test -- tests/AssistantPage.test.tsx
npm run test:e2e -- assistant.spec.ts
```

| Approved capability | Phase 13.1 disposition |
|---|---|
| A1. Hindi, English and Hinglish Chatbot | Live audited examples returned cited answers in all three languages. Final owner browser acceptance on the updated release remains pending. |
| A2. RAG-Based Agricultural Knowledge Base | Reviewed SQLite release contains 41 sources and 82 chunks. Frozen retrieval cases and index integrity were rechecked. |
| A3. Source Citations | Approved claim references and source limitations checked against live answers. Browser citation and readable geography behavior was verified with fixtures. |

The scope remains 64 approved features. The table above records the Phase 13.1 acceptance baseline.


## Live answer evaluation

The two pre-correction probes returned HTTP 200 with schema-valid drafts. Both were discarded because the approved statements appeared in a different order. The corrected evaluation used the existing owner key and public agricultural questions with isolated local identity. The eight supported examples returned reviewed answers in English, Hindi and Hinglish. A field-specific urea request received a local safety response, the current mandi-price request linked to the market module, and the unrelated programming request abstained.

Across the corrected runs, 12 requests reached Gemini. Nine returned validated answers, including a final rice check after restoring the harvest-drainage guidance. Three returned upstream HTTP 503 and recovered on one manual retry each. Three local burst-limit deferrals were handled in a later batch and never reached Google. No corrected provider draft was rejected. The evaluation checked claim text against the sources, complete citation sets, regional labels, missing field information and relevant cautions. These results describe the small set of reviewed prompts and observed provider behavior.


## Private conversations and farm context

Temporary mode sends an opaque random session ID. The server pairs it with a keyed identity digest and keeps up to 256 structured context records for 30 minutes of inactivity. A new temporary chat uses a fresh ID. The record contains only the latest approved crop, Indian state, topic or activity, season and stage. The raw transcript stays in the page until navigation, sign-out or refresh. A server restart clears temporary context. The resolver favors current explicit details, uses known pronouns and topic cues, asks for clarification when a reference is ambiguous, and clears incompatible crop, stage or regional information. A contextual question retrieves fresh approved evidence. Previous answers never enter the evidence set.

Saved mode starts only when the user creates or opens a saved conversation. Admin Firestore stores each conversation in `users/{uid}/conversations/{id}`, with a transaction-maintained quota counter at `users/{uid}/assistant_private/history`. Each conversation contains its server-generated UUID, display title, timestamps, validated context, and a bounded binary JSON transcript. A transaction reserves a short lease before generation, then commits the user turn, validated answer, citation snapshots, context and activity timestamp together. No raw provider prompts or responses are stored. Known sensitive, injection, and medical-emergency submissions stay outside saved history. The Firebase identity controls every path. Browser Firestore access remains denied.

One document contains the entire transcript, so deleting that conversation atomically removes all messages and their citation snapshots. An in-flight request cannot recreate a deleted conversation. A duplicate saved request ID returns the existing turn. The request fingerprint prevents reusing an ID for different input. A successful answer with a transient persistence failure appears as unsaved. The save-only endpoint mode can recover it for up to five minutes in the same process and never generates a second answer. The process cache retains up to 128 pending results, subject to deletion and expiry. A refresh can reopen persisted turns. If a process stops before an unsaved result commits, the result may be lost.

History lists up to 10 titles per page and reads up to 10 turns per detail response. Limits are 20 saved conversations per account, 24 turn pairs per conversation, 512 input characters, 20 KiB per stored turn and 90 seconds per active lease. A conversation document therefore stays around 480 KiB of transcript data at maximum capacity, within Firestore's 1 MiB document limit. Firestore downloads one bounded conversation document before the server slices the requested turn page. Storage reads use collection projection for history lists and bounded transactions for writes. Users choose which conversation to delete when reaching a limit. Citation snapshots retain their original metadata. The UI identifies references that differ from the current approved catalog, have passed a year since verification, or need review because the index is unavailable. [Firestore limits](https://firebase.google.com/docs/firestore/quotas) · [Atomic transactions](https://firebase.google.com/docs/firestore/manage-data/transactions)

Use my farm context is off for each new chat and each reopened conversation. A relevant question can read a projection of the owner's current crop list, broad state, season, soil type and irrigation method. A missing farm state can fall back to the farmer profile's state. Crop and region affect retrieval. Recognized stage and season can be included in the evidence request. Reported soil and irrigation details are shown as context. Soil measurements and profile objects stay outside the assistant and provider payload. The app never infers a single crop from multiple recognized saved crops. Changing the explicit crop or state can exclude an incompatible farm profile. Farm-derived values do not enter conversational memory, so switching off consent excludes them from subsequent requests.

### Phase 13.2 verification

A live temporary conversation used the existing Gemini project and the verified Phase 13.1 index. “I grow wheat in Punjab” updated context locally. “What soil is suitable for it?” inherited wheat and Punjab, made one provider request, and returned the reviewed PAU guidance with its citation. No Firebase or Firestore resources were touched during that probe. Tests with controlled Firebase identity and an isolated Firestore transaction adapter cover private CRUD, pagination, leases, retries, citation snapshots, deletion, stale-response protection and farm opt-in. Actual Owner-project Firestore acceptance remains pending.

| Capability | Assessment |
|---|---|
| A4 Conversation context | Implemented. Controlled English, Hindi and Hinglish resolution cases and a live English follow-up passed. |
| A5 Chat history | Implemented and tested with controlled storage. Live Firebase and Firestore acceptance pending. |
| A10 Farm personalization | Implemented for available categorical fields with explicit opt-in. Controlled profile resolution passed. Live owner profile acceptance pending. |

The registry reports Partially available. The overall five-module, 64-feature scope remains intact.


## Owner acceptance

1. Follow the [backend Firebase Authentication and frontend Web configuration](CONFIGURATION.md) for the owner-controlled Firebase project. Use an authorized adult test account. Firestore is unnecessary for chat.
2. Build the approved release with `cd backend && uv run --locked --offline --no-sync python -m offline.agri_knowledge build-index`. Enter the path and two printed digests in ignored `backend/.env` following [index configuration](CONFIGURATION.md#approved-agricultural-knowledge-index).
3. Confirm the selected model is available on the owner's unbilled AI Studio project and check the project's actual limits and permitted audience. Enter the key in ignored `backend/.env` as `FUTURECROP_GEMINI_API_KEY` and set `FUTURECROP_GEMINI_MODEL=gemini-3.5-flash-lite` and `FUTURECROP_ASSISTANT_ENABLED=true`. Keep the deployment disabled if its audience makes the unpaid terms inapplicable. [Gemini API terms](https://aistudio.google.com/docs/terms)
4. Start the backend with `uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log` from `backend/`. Start the frontend in a separate terminal with `cd frontend && nvm use && npm run dev`. Keep both shell sessions in their named directories. Check that `GET /api/v1/assistant/chat/status` returns `configured`.
5. Sign in, open `/assistant` and acknowledge the privacy notice. Ask “What is reference evapotranspiration?” in English, “धान की नर्सरी और बुवाई तमिलनाडु में” in Hindi, and “Makka sinchai flowering ke dauran Tamil Nadu mein kaise plan karun?” in Hinglish. Check whether each answer supports the question and preserves applicability and limits. Expand each source and verify its publisher URL. Respect the per-user minute limit by waiting between groups of requests.
6. Ask about orbital mechanics to confirm abstention, and then ask whether it will rain tomorrow to confirm a weather link instead of an invented forecast. Change theme and interface language with a draft present, then sign out to confirm temporary conversation clearing. Record only sanitized outcomes, elapsed time and token totals. Keep questions and results free of private details.

The live evaluation used the real Google adapter and reviewed index in an isolated backend process. The browser acceptance step exercises the owner’s running application and Firebase session. Public release still requires appropriate audience enforcement, provider terms review, hosted connectivity and resource verification.


## Enable the corrected knowledge release

The existing 39-source artifact is pinned to a different manifest. Activate the corrected 41-source index by setting these three non-secret values in ignored `backend/.env`. The ready-to-use index and dated receipt remain local. Leave the existing Gemini and Firebase configuration in place.

```dotenv
FUTURECROP_KNOWLEDGE_INDEX_PATH=offline/agri_knowledge/.local/phase-13-1/public-v1.sqlite3
FUTURECROP_KNOWLEDGE_INDEX_SHA256=b6547a8a76cebdbc813883d7774ae83455db9b3b3b9f02861d9b44ff2410e167
FUTURECROP_KNOWLEDGE_MANIFEST_SHA256=38476c1d140956911081068c9c30c3b8bc599fd0318782d20874dc7f4a3f59e3
```

On another checkout, build the release from `backend/` with `uv run --locked --offline --no-sync python -m offline.agri_knowledge build-index`. Use its output path and reviewed pins. Restart the backend, verify that the knowledge status lists 41 sources and 82 chunks and that chat status is `configured`, then rerun the three original questions in the signed-in browser.

## Agricultural module evidence

Phase 13.3 uses a deterministic allowlist of read-only in-process operations. Routing considers the current question and the existing validated crop, region and stage context. Callers can provide typed module arguments. They cannot choose functions or dispatch names. Up to three results can be selected per turn, with one shared forecast read per weather group, a ten-second budget per group, and at most four active groups per process. An unavailable domain can return alongside another domain's usable results. Static evidence retrieval and Gemini selection remain separate.

| Domain | Allowed operations |
| --- | --- |
| Weather | `weather.forecast`, `weather.field_operation`, `weather.risk_indicators` |
| Crop | `crop.catalog`, `crop.suitability`, `crop.soil_assessment`, `crop.fertilizer_guidance`, `crop.model_availability` |
| Market | `market.latest_prices`, `market.historical_prices`, `market.seasonal_evidence`, `market.forecast_availability`, `market.decision` |
| Schemes | `schemes.catalog`, `schemes.application_availability`, `schemes.assess_eligibility` |

Weather requests resolve supported Indian localities with Open-Meteo. Duplicate place names are presented for clarification. Today and tomorrow use the forecast location's timezone. The chat shows a short conclusion above the forecast evidence, with dates and times formatted for the interface locale and forecast timezone. AgriWeather shows the complete timeline and rule evidence. Advisory windows are scoped to the requested day when possible. Modeled soil, weather-based disease indicators and forecast extremes retain their source limitations. Official IMD warnings require separate official evidence.

Public results include context-scoped IDs, bounded facts with original units, source links, an observation or forecast date, retrieval time, and freshness or validity when available. Gemini does not receive the Assistant's dynamic evidence or user-entered private values. Exact coordinates, local soil inputs, eligibility facts and financial assumptions are request-only. If provided in the typed fields, the turn stays out of saved history and cannot be retried as a save-only request. Choosing the saved farm location reads only the owner's coordinate pair and passes it through the existing weather integration after explicit consent. Saved public results remain dated snapshots. Future requests use current services and caches. A follow-up such as “And tomorrow?” can reuse a previously resolved public city and state without reusing an old forecast.

Stock endpoint and UI availability remain separate. The Assistant provides a compact field context and reuses the dedicated scheme eligibility inputs. Full soil laboratory and market cost scenarios use their dedicated module forms or the typed chat API. Hindi controls and common result labels are localized. Names and some domain explanations retain source wording. Natural-language parsing covers common English, Hindi and Hinglish forms; unusual place or market names and incomplete series details can require clarification.

| Feature | Classification | Evidence and limitations |
| --- | --- | --- |
| A6 Weather integration | Implemented | Live Patna, Bihar Open-Meteo forecast returned. A bare Patna request returned distinct Bihar and Uttar Pradesh matches. Forecast windows and provider failures are also verified offline. |
| A7 Crop integration | Implemented for released references | Controlled catalog, suitability, soil and blocked-model results. Production crop ML remains blocked. |
| A8 Market integration | Partial | Real Data.gov.in observations and exact public attribution returned. Public historical coverage and production forecasts remain gated. |
| A9 Schemes integration | Implemented for reviewed catalog coverage | Reviewed irrigation scheme results returned locally. Deterministic screening is verified offline. Punjab and Uttar Pradesh dedicated-state coverage remains incomplete. |

Live verification used public questions and isolated internal test identities. Gemini answered a reviewed wheat-soil question and organized an exact genuine potato market observation. The market observation was dated December 15, 2026 and surfaced as an earlier report. The approved index was available. The configured market history snapshot was unavailable and the forecast remained blocked. Live Firebase sign-in, owner history writes and access to an actual saved farm remain owner acceptance steps. The weather screenshots replay a labeled public Open-Meteo response. Scheme and Market Insights screenshots use labeled controlled evidence and a simulated Gemini selection.

## Voice on the web

The Assistant offers optional browser speech input and read-aloud controls. Voice input asks for consent before requesting the microphone. The browser or device may use a speech service for recognition. FutureCrop puts the transcript in the editable draft and sends only the question the user chooses to submit. Raw audio stays out of FutureCrop storage and backend requests. English uses Indian English recognition, and Hindi and Hinglish use the browser's Hindi recognizer. Hinglish transcription and script depend on that recognizer.

Read aloud is generated only after the user selects **Listen**. Gemini is the sole Assistant narration provider; the browser does not switch to device speech. The shared, account-scoped acknowledgment covers Gemini processing of questions and answers and must be renewed after the narration-policy version changes. The Listen control sends a reference to one validated displayed answer, never raw conversation history, system prompts, credentials, identity, or unrelated farm records. The client prefers the authenticated owner's durable saved conversation and turn reference, including when a temporary grant exists. The server reads saved answers from Firestore, including after a backend restart, and resolves temporary replies through the short-lived owner-scoped grant. Temporary chats remain non-persistent. Personalized answers may be narrated under the explicit acknowledgment. Gemini interaction storage is disabled. Provider errors, quota cooldown, invalid audio and saved-history availability are surfaced with a manual retry where allowed; there is no silent device-voice fallback.

Every valid answer type can be narrated, including follow-ups, clarification, module findings and farm-personalized answers; the backend still validates the answer and its owner before making the provider request. A saved answer is re-read from the owner's conversation record rather than trusting browser-supplied text. The service sends only answer content needed for narration and fixed language instructions. Quota and overload responses carry a bounded `Retry-After`. The process enforces the cooldown and the UI shows the retry time without automatically retrying. Narration includes reviewed limitations, missing-input notices, dates, units and relevant safety or forecast cautions. If the existing text-length budget is exceeded the service returns an explicit content-limit error rather than sending a truncated answer. The browser caches up to three generated clips in memory for the current Assistant session, and stops playback and clears that cache when the session ends or the user changes account.


## Phase 13.4 owner acceptance corrections

The Assistant uses the shared compact module header. Each reply leads with the complete answer. The Sources disclosure groups verified citations, claim excerpts, applicability, and detailed module evidence. Saved replies use the same rendering path. The irrigation conclusion reads the planner's saved suitability and forecast values; it identifies the dated time window separately from the field's need for water. Mixed questions can use the existing deterministic tool response during Gemini failures. Opening an old reply uses its stored forecast snapshot.

Brave desktop exposes speech recognition even when no usable language model is installed. Brave's current on-device model supports English. In a regular Brave window, check the site's microphone permission and the on-device English model under Privacy and security. For Hindi, use device dictation in the composer or a browser with a Hindi recognition service. The app preserves the draft across failures and exposes Retry. [Brave speech setup](https://support.brave.app/hc/en-us/articles/50829032655757-What-is-on-device-speech-recognition) · [macOS Dictation](https://support.apple.com/guide/mac-help/dictate-messages-and-documents-mh40584/mac)

To enable Gemini playback, confirm the existing project's free tier in AI Studio and set `FUTURECROP_GEMINI_TTS_MODEL=gemini-3.8-flash-tts` in the backend environment, then restart the backend. Flash-Lite is an alternative through the same setting. Limits per backend process are one concurrent synthesis, two attempts per account per minute, four global attempts per minute, 24 per day, a 25-second provider deadline and at most 60 seconds of audio. A browser session reuses its three most recent clips in memory. Switching conversations stops playback. Signing out or leaving the Assistant also clears its audio cache. Saved answers are authorized from Firestore on demand and remain narratable after backend restart. English, Hindi and Hinglish use the configured Gemini narration model. Real playback quality still requires listening on the owner's device. [Gemini API pricing](https://aistudio.google.com/docs/pricing#gemini-3.8-flash-tts)

### Signed-in local recovery

Public readiness and Assistant configuration status can return HTTP 200 while Firebase Admin cannot verify a signed-in browser. For local development, set `FUTURECROP_FIREBASE_ADMIN_CREDENTIALS_FILE` in the ignored `backend/.env` to the existing service-account file outside the checkout, then restart Uvicorn. The backend loads it in fresh terminals. With that setting blank, Firebase uses standard Application Default Credentials. Browser sign-in and Gemini use separate credentials. [Firebase configuration](CONFIGURATION.md#owner-setup-for-firebase-authentication)

Assistant errors distinguish missing Admin credentials, Firebase verification failures, unavailable history storage, provider errors, and network or response failures. When sign-in verification works and only Firestore is unavailable, Temporary chat remains usable. Requests that explicitly name a saved chat continue to require its owner-scoped storage.
