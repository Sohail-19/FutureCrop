"""Score manually judged retrieval questions and report measured search performance."""

import math
import statistics
import tracemalloc
from collections import Counter
from pathlib import Path
from time import perf_counter
from typing import Literal

from pydantic import Field, TypeAdapter, model_validator

from app.modules.assistant.knowledge_records.processing import Citation, PublicChunk
from app.modules.assistant.knowledge_records.retrieval import Applicability, PublicRetriever, Result
from app.modules.assistant.knowledge_records.schema import Contract, Crop, Manifest, Slug
from app.modules.assistant.knowledge_records.terminology import LiveModule, QueryLanguage

EVALUATION_DIR = Path(__file__).resolve().parent / "evaluation"


class Question(Contract):
    id: str
    query: str
    language: QueryLanguage
    status: Literal["evidence", "insufficient_evidence", "live_data_required"]
    relevance: dict[Slug, Literal[1, 2, 3]] = Field(default_factory=dict)
    live: tuple[LiveModule, ...] = ()
    operations: tuple[str, ...] = ()
    crops: tuple[Crop, ...] = ()
    states: tuple[str, ...] = ()

    @model_validator(mode="after")
    def describe_expected_behavior(self):
        if (bool(self.relevance) != (self.status == "evidence")
            or bool(self.live or self.operations) != (self.status == "live_data_required")
            or self.live and self.operations):
            raise ValueError("Expected outcomes require matching relevance judgments or module requirements.")
        return self


def load_questions(split: Literal["dev", "frozen", "independent"], manifest: Manifest) -> tuple[Question, ...]:
    rows = TypeAdapter(tuple[Question, ...]).validate_json((EVALUATION_DIR / f"{split}.json").read_bytes())
    source_ids = {source.id for source in manifest.sources}
    if (len({row.id for row in rows}) != len(rows) or len({row.query for row in rows}) != len(rows)
        or any(not set(row.relevance) <= source_ids or not row.id.startswith(split + "-") for row in rows)):
        raise ValueError("Invalid retrieval question provenance or duplicate question.")
    return rows


def _dcg(grades: list[int]) -> float:
    return sum((2 ** grade - 1) / math.log2(rank + 2) for rank, grade in enumerate(grades))


def relevance_metrics(retrieved: list[str], relevant: dict[str, int]) -> dict[str, float]:
    distinct = list(dict.fromkeys(retrieved))
    by_rank = [relevant.get(source_id, 0) for source_id in distinct]
    metrics = {}
    for k in (3, 5):
        hits = sum(value > 0 for value in by_rank[:k])
        metrics[f"recall@{k}"] = hits / len(relevant)
        metrics[f"precision@{k}"] = hits / k
    metrics["mrr@5"] = next((1 / rank for rank, grade in enumerate(by_rank[:5], 1) if grade), 0.0)
    metrics["ndcg@5"] = _dcg(by_rank[:5]) / _dcg(sorted(relevant.values(), reverse=True)[:5])
    return metrics


def _citation_matches(citation: Citation, by_id: dict) -> bool:
    source = by_id.get(citation.source_id)
    return (source is not None and source.rights.citation and citation.source_url == source.original_url
            and citation.title == source.title and citation.publisher == source.publisher
            and citation.verified_on == source.verified_on and citation.verification == source.verification
            and citation.original_language == source.language and citation.publication_date == source.publication_date
            and citation.source_checksum == source.expected_sha256
            and citation.locators == (() if source.verification == "indexed_publisher_extract" else source.locators))


def _citation_integrity(chunk: PublicChunk, by_id: dict) -> bool:
    source = by_id.get(chunk.citation.source_id)
    return bool(source and source.rights.original_summary and _citation_matches(chunk.citation, by_id)
                and tuple(row.source_id for row in chunk.lineage) == source.evidence_ids
                and all(_citation_matches(row, by_id) for row in chunk.lineage))


def _summary(rows: list[dict]) -> dict:
    ranked = [row["metrics"] for row in rows if row["metrics"] is not None]
    nonstatic = [row for row in rows if row["expected"] != "evidence"]
    return {
        "questions": len(rows),
        "ranked_questions": len(ranked),
        "negative_questions": len(nonstatic),
        "metrics": {key: statistics.mean(row[key] for row in ranked) for key in ranked[0]} if ranked else {},
        "state_routing_correct": sum(row["state_correct"] for row in rows),
        "unsupported_correct": sum(row["state_correct"] for row in nonstatic if row["expected"] == "insufficient_evidence"),
        "unsupported_total": sum(row["expected"] == "insufficient_evidence" for row in nonstatic),
        "live_correct": sum(row["state_correct"] for row in nonstatic if row["expected"] == "live_data_required"),
        "live_total": sum(row["expected"] == "live_data_required" for row in nonstatic),
        "language_detected_correctly": sum(row["detected_language"] == row["language"] for row in rows),
        "hits": sum(len(row["sources"]) for row in rows),
        "citation_matches": sum(row["citation_matches"] for row in rows),
        "region_errors": sum(row["region_errors"] for row in rows),
        "crop_errors": sum(row["crop_errors"] for row in rows),
    }


def evaluate(retriever: PublicRetriever, manifest: Manifest, questions: tuple[Question, ...]) -> dict:
    by_id = {source.id: source for source in manifest.sources}
    rows = []
    for question in questions:
        result = retriever.search(question.query)
        rows.append(_judge(question, result, by_id))
    return {
        "overall": _summary(rows),
        "by_language": {language: _summary([row for row in rows if row["language"] == language])
                        for language in ("en", "hi", "hinglish")},
        "questions": rows,
    }


def _judge(question: Question, result: Result, by_id: dict) -> dict:
    sources = [hit.chunk.citation.source_id for hit in result.hits]
    region_errors = 0
    crop_errors = 0
    for hit in result.hits:
        chunk = hit.chunk
        if question.states and (
            (chunk.geography.states and not set(question.states).intersection(chunk.geography.states))
            or (chunk.geography.countries and "IN" not in chunk.geography.countries)
            or (hit.applicability == Applicability.MATCHED_REGION and not chunk.geography.states)
        ):
            region_errors += 1
        if question.crops and chunk.crops and not set(question.crops).intersection(chunk.crops):
            crop_errors += 1
    return {
        "id": question.id, "language": question.language, "detected_language": result.language,
        "expected": question.status, "observed": result.status, "expected_live": question.live, "observed_live": result.requires,
        "state_correct": question.status == result.status and set(question.live) == set(result.requires),
        "sources": sources, "relevant": question.relevance,
        "metrics": relevance_metrics(sources, question.relevance) if question.relevance else None,
        "citation_matches": sum(_citation_integrity(hit.chunk, by_id) for hit in result.hits),
        "region_errors": region_errors, "crop_errors": crop_errors,
    }


def benchmark(path: Path, digest: str, questions: tuple[Question, ...], runs: int = 5) -> dict:
    elapsed = []
    with PublicRetriever(path, digest) as engine:
        for question in questions:
            engine.search(question.query)
        for _ in range(runs):
            for question in questions:
                started = perf_counter()
                engine.search(question.query)
                elapsed.append((perf_counter() - started) * 1000)
    tracemalloc.start()
    try:
        with PublicRetriever(path, digest) as engine:
            for question in questions:
                engine.search(question.query)
            retained, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    ordered = sorted(elapsed)
    return {
        "queries": len(elapsed), "median_ms": statistics.median(elapsed),
        "p95_ms": ordered[math.ceil(len(ordered) * 0.95) - 1],
        "python_retained_bytes": retained, "python_peak_bytes": peak,
        "memory_scope": "Python traced allocations for reader open and all queries. Native SQLite allocation excluded.",
    }
