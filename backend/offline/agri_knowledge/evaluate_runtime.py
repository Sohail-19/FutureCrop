"""Evaluate the production evidence selector against the reviewed offline questions."""

import argparse
import json
import math
import statistics
import tracemalloc
from pathlib import Path
from time import perf_counter

from app.core.config import Settings
from app.modules.assistant.knowledge import KnowledgeService
from app.modules.assistant.knowledge_contracts import KnowledgeRequest
from app.modules.assistant.knowledge_routing import _LEGACY

from .evaluate import Question, _summary, load_questions, relevance_metrics
from app.modules.assistant.knowledge_records.index import BuildReceipt
from app.modules.assistant.knowledge_records.retrieval import Applicability, PublicRetriever
from app.modules.assistant.knowledge_records.schema import DEFAULT_MANIFEST, Manifest

_DIRECTORY = Path(__file__).resolve().parent
_RANK_STATUSES = frozenset({"evidence", "general_guidance_only", "review_required"})


def _summary_size(values) -> int:
    return sum(len(value.encode("utf-8")) for value in values)


def measure_question(question: Question, engine: KnowledgeService, baseline: PublicRetriever, sources: dict) -> dict:
    context = engine.retrieve(KnowledgeRequest(question=question.query))
    response = context.response
    hits = response.evidence
    ids = [hit.source_id for hit in hits]
    expected_ops = set(question.operations) or {_LEGACY[item] for item in question.live}
    observed_ops = {row.operation for row in response.requirements}
    if question.status == "evidence":
        correct = response.status in _RANK_STATUSES and bool(hits)
    elif question.status == "live_data_required":
        correct = response.status in {"live_data_required", "additional_information_required"} and expected_ops == observed_ops
    else:
        correct = response.status == question.status and not hits

    catalog = {ref.citation_id: ref for ref in response.citations}
    cite_ok = 0
    for ref in catalog.values():
        source = sources.get(ref.source_id)
        if (source and source.rights.citation and source.original_url == ref.url and source.title == ref.title
            and source.publisher == ref.publisher and source.verified_on == ref.verified_on
            and source.publication_date == ref.publication_date and source.verification == ref.verification
            and source.geography == ref.geography and source.limitations == ref.limitations
            and ref.locators == (() if ref.verification == "indexed_publisher_extract" else source.locators)):
            cite_ok += 1
    linked = set()
    for hit in hits:
        source = sources[hit.source_id]
        approved = set(source.evidence_ids or (source.id,))
        if ({catalog[key].source_id for key in hit.citation_ids if key in catalog} == approved
            and set(hit.citation_ids) <= catalog.keys() and source.rights.original_summary
            and source.limitations == hit.limitations and source.safety == hit.safety):
            linked.add(hit.chunk_id)

    def area_error(hit):
        geo = hit.geography
        return bool(question.states and (
            geo.states and not set(question.states).intersection(geo.states)
            or geo.countries and "IN" not in geo.countries
            or hit.applicability == Applicability.MATCHED_REGION and not geo.states
        ))

    previous = baseline.search(question.query)
    return {
        "id": question.id, "language": question.language, "detected_language": response.detected_language,
        "expected": question.status, "observed": response.status, "expected_ops": sorted(expected_ops),
        "observed_ops": sorted(observed_ops), "state_correct": correct, "sources": ids, "relevant": question.relevance,
        "metrics": relevance_metrics(ids, question.relevance) if question.relevance else None,
        "citation_matches": len(linked),
        "citations_valid": cite_ok, "citations_total": len(catalog),
        "region_errors": sum(area_error(hit) for hit in hits),
        "crop_errors": sum(bool(question.crops and hit.crops and not set(question.crops).intersection(hit.crops)) for hit in hits),
        "baseline_hits": len(previous.hits), "ranked_hits": sum(source_id in question.relevance for source_id in ids),
        "baseline_summary_bytes": _summary_size(hit.chunk.content for hit in previous.hits),
        "summary_bytes": _summary_size(hit.summary for hit in hits),
        "context_bytes": response.budget.used_context_bytes,
    }


def _extended_summary(rows: list[dict]) -> dict:
    summary = _summary(rows)
    static = [row for row in rows if row["metrics"] is not None]
    count = sum(len(row["sources"]) for row in static)
    previous_bytes = sum(row["baseline_summary_bytes"] for row in static)
    new_bytes = sum(row["summary_bytes"] for row in static)
    updates = {
        "citations_valid": sum(row["citations_valid"] for row in rows),
        "citations_total": sum(row["citations_total"] for row in rows),
        "average_hits_per_evidence_question": count / len(static),
        "baseline_average_hits_per_evidence_question": sum(row["baseline_hits"] for row in static) / len(static),
        "precision_among_returned": sum(row["ranked_hits"] for row in static) / count if count else 0,
        "baseline_summary_bytes": previous_bytes, "summary_bytes": new_bytes,
        "summary_reduction": 1 - new_bytes / previous_bytes if previous_bytes else 0,
        "median_evidence_context_bytes": statistics.median(row["context_bytes"] for row in static),
        "largest_evidence_context_bytes": max(row["context_bytes"] for row in static),
    }
    return summary | updates


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=("dev", "frozen", "independent"), required=True)
    parser.add_argument("--benchmark", action="store_true")
    args = parser.parse_args()
    path = _DIRECTORY / ".local" / "public-v1.sqlite3"
    receipt = BuildReceipt.model_validate_json(path.with_suffix(".release.json").read_bytes())
    settings = Settings(_env_file=None, knowledge_index_path=path, knowledge_index_sha256=receipt.index_sha256,
                        knowledge_manifest_sha256=receipt.manifest_sha256)
    manifest = Manifest.read(DEFAULT_MANIFEST)
    questions = load_questions(args.split, manifest)
    started = perf_counter()
    engine = KnowledgeService.load(settings)
    startup_ms = (perf_counter() - started) * 1000
    try:
        with PublicRetriever(path, receipt.index_sha256) as baseline:
            original = {source.id: source for source in manifest.sources}
            rows = [measure_question(question, engine, baseline, original) for question in questions]
        report = {
            "overall": _extended_summary(rows),
            "by_language": {language: _extended_summary([row for row in rows if row["language"] == language])
                            for language in ("en", "hi", "hinglish")},
            "questions": rows,
        }
        if args.benchmark:
            times = []
            for _ in range(5):
                for question in questions:
                    request = KnowledgeRequest(question=question.query)
                    now = perf_counter()
                    engine.retrieve(request)
                    times.append((perf_counter() - now) * 1000)
            tracemalloc.start()
            observed = KnowledgeService.load(settings)
            try:
                for row in questions:
                    observed.retrieve(KnowledgeRequest(question=row.query))
                retained, peak = tracemalloc.get_traced_memory()
            finally:
                observed.close()
                tracemalloc.stop()
            report["benchmark"] = {
                "startup_ms": startup_ms, "queries": len(times), "query_median_ms": statistics.median(times),
                "query_p95_ms": sorted(times)[math.ceil(0.95 * len(times)) - 1],
                "python_retained_bytes": retained, "python_peak_bytes": peak, "index_bytes": path.stat().st_size,
            }
        print(json.dumps(report, ensure_ascii=False, indent=2))
    finally:
        engine.close()


if __name__ == "__main__":
    main()
