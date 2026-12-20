# FutureCrop agricultural knowledge retrieval

Phase 12.2 builds a local retrieval library and evaluation harness. The AI Farming Assistant remains **Planned**. The existing five modules and 64 approved features are unaffected.

## Processing and publication

The Phase 12 public projection accepted the reviewed [agricultural source manifest](../backend/app/modules/assistant/knowledge_records/sources.json). Each of its 39 records yields one English and one Hindi chunk, for **78 chunks**. These are independently written original summaries, including 18 chunks carrying lineage to nine reused FutureCrop references. Original summary and citation permissions are both required. A reused record is skipped if an underlying citation is withheld. The builder has no input for extracted documents, profile data, market observations, or local filesystem references.

The [chunk contract](../backend/app/modules/assistant/knowledge_records/processing.py) preserves source ID, title, publisher, language, geography, crops, seasons, stages, categories, safety, verification, evidence limitations and content SHA-256. A public citation carries a publisher URL or an approved internal source ID with publisher-linked evidence. Directly verified locators use the confirmed page, section or heading. Publisher-indexed extracts carry the source and its evidence type without a precise locator. A Hindi summary of an English source retains English as the source language.

The processor normalizes to Unicode NFC. It standardizes paragraph whitespace and selected typographic punctuation, removes soft wrapping hyphens and joins visible mid-word line breaks while preserving the visible hyphen. The output retains Devanagari marks, units, quantities, negations and safety wording. Each curated summary is already an atomic section. The reusable packer groups whole editorial sections within 260 words and stops at an oversized indivisible section so a reviewer can set a safe boundary. Limitations travel with every chunk and are kept outside ranking terms. No overlap is needed for the current corpus.

### Restricted research extraction

The optional `knowledge-extract` group pins `pypdf==7.4.0`, a BSD-3-Clause package with a 439,721-byte universal wheel. It is used only for offline PDF extraction. The HTML extractor uses the Python standard library and selects the recognized article body. Raw and normalized text are saved separately in the research output while the original acquisition remains available to the owner locally. PDF pages retain their physical position, declared page labels and outline headings where available. The layout text preserves available units and alignment for manual reading. Table cells and uncertain numeric values are left for visual verification. [pypdf package metadata](https://pypi.org/project/pypdf/7.4.0/) · [pypdf extraction limits](https://pypdf.readthedocs.io/en/stable/user/extract-text.html)

The three local artifacts produced **104 physical PDF page records and one HTML record**. Both PDFs declared labels for all their pages. Fourteen PDF page records had outline headings, and the Hindi HTML record had the publisher title. The audit flagged one image-only page, two unreliable text records, 31 PDF pages with rotated text omitted by the layout reader, 34 possible tables without reconstructed cells, and 89 records lacking a verified section marker. Individual issues can overlap. No legacy asset was used and no OCR was needed for the public summary index.

Research JSON lives under `backend/offline/agri_knowledge/.local/research/`. It is always classified as restricted research and has no retrieval index or serving configuration. All generated artifacts stay Git-ignored. The public reader requires a pinned file digest, expected SQLite application and schema identifiers, compatible ranking configuration, integrity checks, and typed public-only records with matching logical content hashes. The public index can be rebuilt without acquired or extracted files.

## Retrieval and applicability

Use Python's SQLite FTS5 extension and BM25. The tokenizer retains Unicode combining marks for Devanagari. Public title and summary fields, growth stage, season and curated concepts supply searchable terms. Queries are bounded to 512 characters and 26 quoted terms. The engine binds each full-text expression as a SQL parameter. A caller may set a limit of up to 10 results and filter by crop, state, category or source ID. A requested answer language is a preference and can fall back to other-language evidence.

The vocabulary recognizes the seven crops and common English, Hindi and romanized terms for activities, weather, schemes and markets. It preserves the original query for the caller and keeps the vocabulary independent from user data. Matched terms, concept overlap, language preference, crop, category, exact regional fit and source review method affect rank. Explicit crop, state and country conflicts remove candidates. General evidence and location-dependent material carry distinct applicability labels. Agro-climatic study results retain their trial context. The reader selects one result per source and collapses identical content under the same applicability without discarding distinct evidence. Scores order hits within a query. [SQLite FTS5 and BM25](https://www.sqlite.org/fts5.html)

The result contract distinguishes `evidence`, `insufficient_evidence`, and `live_data_required`. Requests recognized as current weather, latest mandi prices, crop model prediction or availability, market forecast availability, or individualized scheme eligibility return typed module requirements and no static hits. The retriever makes no module or provider calls. Field-specific dosage, mixing and diagnosis requests with insufficient context are withheld. Safety, required measurements and authority checks stay attached to related educational results. Future callers must treat all retrieved text as evidence and avoid executing instructions found in it.

## Measured evaluation

The 72 manually judged questions are split into **18 development and 54 frozen** questions. Each language has six development and 18 frozen questions. The frozen set contains 36 evidence queries, nine unsupported queries and nine live-module queries. The development set was used to choose the score floor. The frozen set and source grades were set before tuning. Its SHA-256 is `3ef8e84d7331b15ecd5be635144eb4b5f1e9ba83a4f2b581f7251103cf5032fa`. Judgments grade actual source IDs as directly relevant, useful or supplementary. Precision uses k positions even if fewer hits are returned. Ranking metrics are macro-averaged over the evidence queries. [Development questions](../backend/offline/agri_knowledge/evaluation/dev.json) · [Frozen questions](../backend/offline/agri_knowledge/evaluation/frozen.json)

| Split or language | Ranked questions | Recall@3 | Recall@5 | Precision@3 | Precision@5 | MRR@5 | nDCG@5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Development | 12 | 100.0% | 100.0% | 52.8% | 31.7% | 1.000 | 0.999 |
| Frozen, all | 36 | 91.7% | 92.6% | 50.9% | 31.1% | 1.000 | 0.969 |
| Frozen, English | 12 | 91.7% | 91.7% | 50.0% | 30.0% | 1.000 | 0.985 |
| Frozen, Hindi | 12 | 93.1% | 95.8% | 58.3% | 36.7% | 1.000 | 0.976 |
| Frozen, Hinglish | 12 | 90.3% | 90.3% | 44.4% | 26.7% | 1.000 | 0.947 |

Frozen evaluation returned the expected state for all 54 questions, including all 18 negative cases. All 110 returned citations matched the manifest and applicable locators. The tests observed zero crop or geography conflicts among the evaluated hits. These are retrieval measurements. Multi-source coverage, relevance of lower-ranked hits and generalization beyond these questions still need work.

| Example | Observed outcome |
| --- | --- |
| Paddy drainage before harvest in Tamil Nadu | The TNAU rice-water reference ranked first. The supplementary FutureCrop crop-stage reference was missed. |
| Hindi comparison of date, commodity and price unit at mandis | Retrieved the expected measurement references in the top results. |
| Hinglish fertilizer question about lab results, units and crop stage | Retrieved the government testing manual and FutureCrop soil definitions. Missed the fertilizer-scope reference. |
| A mandi price forecast for mustard next week | Required the `market_forecast` module. |
| Exact cotton tank-mix request | Returned insufficient evidence. |

FTS5 is the selected baseline. Top-ranked evidence and all outcome states passed in this set, while the principal misses concern additional supporting sources. As a follow-up feasibility check, multilingual MiniLM L12 v2 is Apache-2.0 and emits 384-dimensional vectors. A brute-force float32 matrix for 78 chunks would take 117 KiB. The publisher's x86 AVX2 quantized ONNX model alone is 118 MB and does not match the local arm64 verification target. A target-specific CPU export, model startup and memory measurements, and measured improvement on fresh English, Hindi and Hinglish judgments would be needed to justify deployment. This phase did not download the model or measure semantic or hybrid scores. [MiniLM model card](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2) · [Quantized artifact](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2/blob/main/onnx/model_quint8_avx2.onnx)

## Rebuild and runtime requirements

From `backend/`, use the pinned application environment. FTS5 must be enabled in Python's SQLite library.

```sh
uv run --locked --offline --no-sync python -m offline.agri_knowledge build-index
uv run --locked --offline --no-sync python -m offline.agri_knowledge lookup 'मक्का की सिंचाई तमिलनाडु में'
uv run --locked --offline --no-sync python -m offline.agri_knowledge evaluate --split dev
uv run --locked --offline --no-sync python -m offline.agri_knowledge evaluate --split frozen --benchmark
```

For local research extraction only, sync the locked optional group and rerun on the permitted local copies.

```sh
uv sync --locked --group knowledge-extract
uv run --locked --offline --no-sync python -m offline.agri_knowledge extract-research
```

Build emits `public-v1.sqlite3` and `public-v1.release.json` under the ignored directory. The release receipt records corpus, logical content and artifact digests, schema versions, processing and ranking configuration, language and source counts, and relevant dependency versions. Lookup and evaluation require the receipt to match the active manifest. For a later deployment, build from the reviewed manifest in the target image, copy the public artifact with its release receipt, and pass the independently pinned digest to the read-only reader. Keep the research directory outside the image.

On the local arm64 machine with Python 3.11.17, SQLite 3.53.1 and Pydantic 2.14.4, the index was **262,144 bytes** and the two builds took **16.28 ms and 17.44 ms**. Their SQLite bytes matched with SHA-256 `a0810e4ad3aaf1a9e2ec71d605ff17924ad2ff17f1ec8f3bcf9b4a77a11d746c`. Compare logical digests when rebuilding with other SQLite versions. Across 270 warmed queries, median latency was **0.181 ms** and p95 was **0.297 ms**. Python traced allocation was **0.86 MiB retained and 1.19 MiB peak**, excluding native SQLite memory. These are local measurements and leave hosted startup, latency and memory to deployment verification.

Normal FastAPI startup, liveness, readiness and module discovery were verified in an environment without pypdf. FTS5 retrieval uses Python, SQLite and the existing Pydantic dependency. The Assistant still needs a separately authorized evidence integration phase. Current limitations include sparse historic metadata, reviewed regional and crop coverage, limited Hinglish aliases, an independent evaluation sample that remains small, and no full-document publication permissions.

## Phase 12.3 runtime and citation integrity

The shared [knowledge library](../backend/app/modules/assistant/knowledge_records/) now lives in the app package. The offline tools still own acquisition, extraction, builds and evaluation. The application starts from its isolated source tree, without an offline package, PDF library, ML dependencies or configured index. The runtime only opens the explicitly configured artifact. Both pins, the bundled manifest's public projection, the SQLite digest, release schema, integrity checks, ranking configuration and dated receipt must agree. The read-only connection is reused behind a bounded lock, with a 100 ms query deadline and a 25 ms lock wait. Detached or corrupt data leaves only knowledge retrieval unavailable. [Artifact build and configuration](CONFIGURATION.md#approved-agricultural-knowledge-index) · [SQLite read-only URI options](https://sqlite.org/uri.html)

`build-index` now writes an actual UTC build timestamp in the adjacent receipt. That timestamp is separate from publisher dates and source verification dates, which remain fixed across rebuilds. The 39-source, 78-chunk SQLite artifact remains 256 KiB and retains the Phase 12.2 checksum in the verified local environment. The build uses the [checked-in manifest](../backend/app/modules/assistant/knowledge_records/sources.json) and needs neither restricted copies nor deployment-time writes.

A public status endpoint reports artifact availability. The authenticated POST endpoint uses the established Firebase boundary, the configured CORS allowlist, a 4 KiB body cap, typed requests, transient question text and safe errors. Query text and identity are absent from the response. A request can retrieve up to five evidence items. Dynamic requests return typed operations and unresolved inputs for weather, crop analysis, market reports and scope, or government scheme services. Mixed requests can carry a separate educational clause. The API performs zero live module operations. [API contract](API_CONTRACTS.md#assistant-knowledge-retrieval) · [Firebase token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens)

### Selection and Phase 13 handoff

BM25, multilingual aliases, applicability filtering and the original minimum evidence floor are retained. Narrow topic checks trim weak unrelated candidates while preserving supported lineage. Near-duplicate reduction requires the same agricultural context, safety and limitations. Publisher references are reused across items. Each evidence record links to at least one eligible citation. Indirectly verified references preserve their evidence class and omit precise locators. The aggregate evidence and citation JSON is capped at 12,288 UTF-8 bytes, with the question independently bounded to 512 characters.

An internal `EvidenceContext` retains the original question, requested language and agricultural context, selected evidence, index version, safety limitations, unresolved facts and typed operations. A later generator can resolve only IDs from that context. Unknown or invented identifiers are rejected, while repeated valid citations are consolidated. The context treats summary text as data and excludes tool authority, model behavior and caller identity. No Gemini credential, SDK, persistence or chatbot is introduced.

### Evaluation and regression

The 18-question development set was used for tuning. The 54-question Phase 12.2 set was used only as exposed regression evidence. A proposed topic filter dropped a previously supported soil-conservation reference on that regression, so the filter was rolled back for contour farming. The separately authored 30-question set was frozen before tuning. It contains ten questions in each language, including 18 evidence questions, eight module-routing questions and four unsupported requests. The initial independent pass had 97.2% Recall@5. Its judgments remained unchanged during the rollback prompted by the exposed regression. Below are the final reruns. [Independent questions](../backend/offline/agri_knowledge/evaluation/independent.json)

| Set or independent language | Questions | Recall@3 | Recall@5 | Precision@3 | Precision@5 | MRR@5 | nDCG@5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Development | 18 | 100.0% | 100.0% | 52.8% | 31.7% | 1.000 | 1.000 |
| Exposed regression | 54 | 91.7% | 92.6% | 50.9% | 31.1% | 1.000 | 0.970 |
| Independent | 30 | 98.1% | 100.0% | 50.0% | 31.1% | 1.000 | 0.990 |
| Independent English | 10 | 94.4% | 100.0% | 50.0% | 33.3% | 1.000 | 0.999 |
| Independent Hindi | 10 | 100.0% | 100.0% | 44.4% | 26.7% | 1.000 | 1.000 |
| Independent Hinglish | 10 | 100.0% | 100.0% | 55.6% | 33.3% | 1.000 | 0.972 |

The exposed regression preserved every previously retrieved judged source. It returned 105 evidence hits versus 110 and reduced summary text bytes from 21,343 to 19,906, a **6.7% reduction**. Relevance among returned items rose from 50.9% to 53.3%. These byte comparisons exclude citation metadata. The independent run returned 49 items across 18 evidence questions, with 8,547 summary bytes versus 8,833 in the baseline, a **3.2% reduction**. Independent median evidence-plus-citation JSON was 5,438 bytes and the largest was 8,696 bytes. Citation integrity was **31/31 development, 125/125 exposed, and 60/60 independent**, with zero crop or geographic conflicts. All three sets matched expected outcome categories. The independent set matched all eight live module requirement sets and all four unsupported requests.

The Tamil Nadu maize question matched its regional irrigation reference and the Punjab wheat question matched the extension bulletin. For the independent comparison across APMCs, the relevant AGMARKNET overview appeared fourth, behind a less relevant calculator reference. The older benchmark still missed some supporting fertilizer and crop-stage references. A combined rain-and-price question asked for both weather and market evidence. Exact pesticide prescriptions remained insufficient. These are retrieval measurements under the reviewed corpus scope. Coverage, hosted performance and generated-answer accuracy require separate evidence.

From `backend/`, rebuild and replay the tests without contacting providers.

```sh
uv run --locked --offline --no-sync python -m offline.agri_knowledge build-index
uv run --locked --offline --no-sync python -m offline.agri_knowledge.evaluate_runtime --split dev
uv run --locked --offline --no-sync python -m offline.agri_knowledge.evaluate_runtime --split frozen
uv run --locked --offline --no-sync python -m offline.agri_knowledge.evaluate_runtime --split independent --benchmark
```

### Runtime verification

The approved index initialized in **9.24 ms**. The production selector's median and p95 were **0.304 ms and 0.438 ms** over 150 local queries. Python traced allocations were **0.95 MiB retained, 1.69 MiB peak** with native SQLite allocations excluded. The real loopback API used the approved index, the default runtime dependencies and a synthetic Firebase verification response. Across 140 warmed HTTP requests it measured **0.817 ms median and 0.965 ms p95**. Process RSS snapshots were **103.8 MiB** with the index and **100.5 MiB** in a separate process without it. Process-to-process differences include unrestricted runtime variation. Real Firebase verification and hosted performance were outside this smoke test.

The localhost API returned sourced English, Hindi, Hinglish and region-specific evidence, flagged current weather and mandi questions for live module data, and withheld an exact pesticide prescription. Unauthorized access returned 401 and an oversized streamed body returned 413. With no index, public status returned 200 with `unavailable`, retrieval returned 503 and readiness and module discovery still worked. The isolated-app startup regression and **624 backend and offline tests** passed. No new dependencies were added.


### Phase 13.1 answer grounding

The chat service consumes the same in-process evidence contract and selection budget. Review-required records are withheld from Gemini generation. English and Hindi reuse the published summary editions. Reviewed Roman Hindi editions are tied to exact approved English digests and are omitted if the corpus changes until they are reviewed again. The adapter sends a bounded projection of relevant public evidence and allowlisted agricultural concepts. Gemini selects approved statements by identifier. The backend verifies the complete citation set, resolves canonical multilingual text and preserves applicability and safety limits. Dynamic operations remain requirements and links. Retrieval evaluation and answer evaluation use separate denominators. [Generation and evaluation](AI_ASSISTANT.md) · [Chat contract](API_CONTRACTS.md#assistant-chat)

The corrected Phase 13.1 release contains **41 sources and 82 chunks**. Frozen-set Recall@3 and Recall@5 were 91.7% and 92.6%, with 127/127 valid citations. The separate independent set measured 98.1% Recall@3, 100% Recall@5 and 60/60 valid citations. Both sets had zero crop or geographic conflicts. Rebuild and pin the changed source manifest before running this release. [Release activation](AI_ASSISTANT.md#enable-the-corrected-knowledge-release)


## Batch 2 soil-report evidence release

The candidate manifest contains 43 sources and 86 public bilingual chunks. Two original summaries were added after directly inspecting the TNAU [Soil Rating Chart](https://agritech.tnau.ac.in/agriculture/agri_soil_rating.html) and [essential nutrient functions, Table 3](https://agritech.tnau.ac.in/agriculture/agri_min_nutri_essentialelements.html) on 19 December 2026 UTC. The [publisher disclaimer](https://agritech.tnau.ac.in/disclaimer_en.html) describes informational use; copyright notices reserve rights. The release contains only independently written facts and citations. Raw pages, extracted passages and media remain outside the release. The chart’s carbon bands and conductivity notation are inconsistent and it does not specify methods; its quantitative ratings are excluded. The existing Government of India methods manual URL returned HTTP 404 during this review; no new interpretation or thresholds were derived from that inaccessible document.

The soil-report coverage annotations identify the reviewed meaning of the six parameters. The bounded retrieval path expands the relevant canonical concepts and can make one focused local FTS query for missing parameters within the existing query deadline, retaining geographic filters and scoring floors. National evidence supplies the purpose of soil testing. The TNAU references supply complementary qualitative meanings with explicit applicability limitations and separate paragraphs for each measurement. A follow-up about a Soil Health Card parameter does not require an unrelated crop selection.

Candidate release verified locally on Python 3.11.17, SQLite 3.53.1 and Pydantic 2.14.4:

| Item | Value |
| --- | --- |
| Manifest SHA-256 | `e3d1d84600ef69e93f2149324ae0a31d45e8b26582433a49ee338063a7d391e0` |
| Logical content SHA-256 | `377f340ee8a486a33fffef08c886efaaa644344567a71585718f34a7bca73779` |
| Local SQLite SHA-256 | `f25f3e657646a9747ea84efb84d7316dbd97f4546a2d1633d660e0e67a53a576` |
| Local artifact size | 286,720 bytes |
| Local candidate and dated receipt | `backend/offline/agri_knowledge/.local/batch-2/public-v1.sqlite3` and `public-v1.release.json` |

The runtime evaluation matched all 102 development, frozen and independent expected routing outcomes with 227/227 valid citations and zero crop or geographic conflicts. Recall@3/5 was 100%/100% on development, 90.74%/92.59% on frozen, and 98.15%/100% on independent. These recall results match the checked-out Batch 1 baseline measured with the same runtime evaluator and unchanged judgments. They describe retrieval, not provider answer quality.

### Owner-approved target-environment activation

The candidate artifact is deliberately separate from the previously configured local release. The checked-in manifest and vocabulary now require the new release; an old 41-source artifact or old digest will correctly leave retrieval unavailable. Before deploying the backend:

1. Build the locked reviewed corpus in the target environment from `backend/` with `uv run --locked --offline --no-sync python -m offline.agri_knowledge build-index`. This writes the SQLite artifact and adjacent dated release receipt.
2. Confirm 43 source records and 86 chunks. Compare the manifest and logical content digests with the table above. Inspect the target build's artifact SHA-256 independently. SQLite bytes may differ across environments.
3. Put both target-built files together in the existing read-only deployment location. Independently approve and set `FUTURECROP_KNOWLEDGE_INDEX_PATH` (absolute path), `FUTURECROP_KNOWLEDGE_MANIFEST_SHA256` and `FUTURECROP_KNOWLEDGE_INDEX_SHA256` for that target build. Do not derive pins automatically at runtime or use the local artifact digest for a different build.
4. Restart/deploy the approved backend revision with the corresponding artifact and pins together. Confirm `/api/v1/assistant/knowledge/status` returns available and 43/86, then confirm chat status is configured. Run the two owner soil-report questions in English and Hindi and reopen saved replies. Deploy the matching frontend for the new Crop soil inputs and readiness/voice presentation.

No live configuration or production pins were changed during Batch 2.
