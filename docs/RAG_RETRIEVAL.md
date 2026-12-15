# FutureCrop agricultural knowledge retrieval

Phase 12.2 builds a local retrieval library and evaluation harness. The AI Farming Assistant remains **Planned**. The existing five modules and 64 approved features are unaffected.

## Processing and publication

The public projection accepts the reviewed [Phase 12.1 manifest](../backend/offline/agri_knowledge/sources.json). Each of its 39 records yields one English and one Hindi chunk, for **78 chunks**. These are independently written original summaries, including 18 chunks carrying lineage to nine reused FutureCrop references. Original summary and citation permissions are both required. A reused record is skipped if an underlying citation is withheld. The builder has no input for extracted documents, profile data, market observations, or local filesystem references.

The [chunk contract](../backend/offline/agri_knowledge/processing.py) preserves source ID, title, publisher, language, geography, crops, seasons, stages, categories, safety, verification, evidence limitations and content SHA-256. A public citation carries a publisher URL or an approved internal source ID with publisher-linked evidence. Directly verified locators use the confirmed page, section or heading. Publisher-indexed extracts carry the source and its evidence type without a precise locator. A Hindi summary of an English source retains English as the source language.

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
