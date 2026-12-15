# Phase 13.1 AI Farming Assistant

## Provider selection

Use the stable Gemini Developer API model `gemini-3.5-flash-lite` as the initial model. Google lists free-tier text input and output and structured responses. Its smaller model and supported minimal thinking setting fit the task of selecting reviewed claims within a small budget. The local live evaluation verified access and inspected selected answers in all three languages. Hosted latency and production quota still need verification. `gemini-4-hydrogen` is an explicitly configured alternative with published free text pricing. Gemini 3.8 Flash was considered against the current deprecation and migration schedule. Review entitlement and metrics before changing models. [Gemini 3.5 Flash-Lite](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) · [Gemini 4 Hydrogen](https://aistudio.google.com/docs/models/gemini-4-hydrogen) · [Pricing](https://aistudio.google.com/docs/pricing) · [Deprecations](https://aistudio.google.com/docs/deprecations)

A small HTTPX adapter uses Gemini's structured `generateContent` REST contract. It makes one request against a fixed origin, with a bounded context, output, deadline and response size. The server strips raw upstream details and uses existing errors. It disables redirects, search grounding, function calls, automatic retries and provider fallback. HTTPX and Pydantic already support the transport, deadlines and typed response checks. [REST API](https://aistudio.google.com/api-reference/generate-content) · [Thinking controls](https://aistudio.google.com/docs/thinking)

## Privacy and evidence

Firebase verifies identity before the chat service can run. A local input policy handles common private details, injection requests, emergencies, greetings and navigation. The provider payload is constructed from a closed vocabulary of concepts, known crop and broad Indian state codes, and eligible original public summaries. The raw user question, identity, token, user profile and backend request ID stay outside that payload. The private-input detector is heuristic. Use a general farming question without names or financial, contact, account or precise location information.

Gemini assembles an answer by choosing and ordering up to three compatible reviewed statements. It returns only the language, evidence identifiers and matching citation identifiers. The server checks the complete citation set for each selected statement and renders the approved text, preserving scope, measurements and safety limits. Focused questions retain the primary reviewed statement even when Gemini selects a supporting statement first. Invalid structure, missing citations or out-of-context IDs cause safe abstention. A local follow-up can identify missing field information when reviewed guidance answers part of a question. Dynamic operations remain requirements and module links.

The wheat question previously had generic soil guidance with no applicable wheat soil record. The rice question matched irrigation terms but surfaced generic sources because the crop-specific entry omitted direct irrigation wording. Live replay confirmed that both valid model drafts were discarded by the former first-position rule. The potato result led with a short forecast-screen summary. The updated corpus adds PAU wheat soils and CIP potato scouting, and expands the reviewed TNAU rice guidance and the Soil Health Card summary. [Punjab wheat guidance](https://pau.edu/content/ccil/pf/10.pdf#page=6) · [TNAU water management](https://agritech.tnau.ac.in/expert_system/paddy/cultivationpractices3.html) · [CIP late blight manual](https://cipotato.org/wp-content/uploads/2014/08/005446.pdf#page=17) · [PIB announcement](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2104471&lang=2&reg=48)

Assistant consent and the transcript live in the authenticated React view. Changing language or theme preserves the draft and transcript. Navigating away, refreshing, signing out, changing accounts or starting a new conversation clears the conversation. Each turn retrieves evidence independently. Private profile reads, live module calls, persisted history, backend memory and voice are outside this phase.

One request per user may run at a time. The request ledger stores keyed UID digests and transient v4 request IDs, with no prompts or answers. Global counters enforce generation concurrency and rolling minute/day ceilings per process, reset on restart and do not coordinate across instances. The provider still enforces shared project quota. In-flight cancellations may consume provider quota where Google already accepted the call. Emergency poisoning copy directs users to immediate medical help and India's 112 emergency number. [India Emergency Response Support System](https://112.gov.in/)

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

The module stays Planned and the overall 64-feature scope is unchanged.


## Live answer evaluation

The two pre-correction probes returned HTTP 200 with schema-valid drafts. Both were discarded because the approved statements appeared in a different order. The corrected evaluation used the existing owner key and public agricultural questions with isolated local identity. The eight supported examples returned reviewed answers in English, Hindi and Hinglish. A field-specific urea request received a local safety response, the current mandi-price request linked to the market module, and the unrelated programming request abstained.

Across the corrected runs, 12 requests reached Gemini. Nine returned validated answers, including a final rice check after restoring the harvest-drainage guidance. Three returned upstream HTTP 503 and recovered on one manual retry each. Three local burst-limit deferrals were handled in a later batch and never reached Google. No corrected provider draft was rejected. The evaluation checked claim text against the sources, complete citation sets, regional labels, missing field information and relevant cautions. These results describe the small set of reviewed prompts and observed provider behavior.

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
