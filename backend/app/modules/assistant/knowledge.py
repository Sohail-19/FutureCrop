"""Verify an approved corpus release and select traceable public evidence."""

import hashlib
import logging
import re
import sqlite3
from collections.abc import Iterable
from dataclasses import replace
from datetime import date, timedelta
from pathlib import Path
from threading import Lock
from time import monotonic
from uuid import uuid4

from app.modules.assistant.knowledge_records.index import BuildReceipt, IndexRelease, KnowledgeIndexError, index_metadata
from app.modules.assistant.knowledge_records.processing import PublicChunk, public_chunks, sha256_text
from app.modules.assistant.knowledge_records.retrieval import Applicability, Filters, Hit, PublicRetriever
from app.modules.assistant.knowledge_records.schema import DEFAULT_MANIFEST, Manifest, Source
from app.modules.assistant.knowledge_records.terminology import Query, process_query, words

from ...core.config import Settings
from .knowledge_contracts import (
    MAX_CONTEXT_BYTES, CitationRecord, EvidenceBudget, EvidenceContext, EvidenceRecord, EvidenceSelection, KnowledgeRequest,
    KnowledgeStatus, PublicKnowledgeVersion, RetrievalResponse,
)
from .knowledge_routing import plan
from .question_coverage import coverage_for, parameter_topics, requested_concepts, search_terms

_DIGEST = re.compile(r"[a-f0-9]{64}")
_LOG = logging.getLogger("futurecrop.assistant.knowledge")
_MAX_RECEIPT_BYTES = 32_768
_QUERY_SECONDS = 0.1
_LOCK_SECONDS = 0.025
_ANCHORS = frozenset({"soilcard", "pmkisan", "kcc", "modal", "et", "nursery", "ipm"})
_SUPPORTING_TOPICS = {"modal": {"market", "reporting", "range"}}
_CANDIDATE_COUNT = 10


class KnowledgeUnavailable(RuntimeError):
    """A private integration could not read the approved knowledge context."""


def _version(receipt: BuildReceipt, chunks: tuple[PublicChunk, ...]) -> PublicKnowledgeVersion:
    return PublicKnowledgeVersion(
        version=f"public-v{receipt.schema_version}-{receipt.index_sha256[:12]}",
        schema_version=receipt.schema_version, built_at=receipt.built_at,
        latest_source_verification=max(chunk.citation.verified_on for chunk in chunks),
        indexed_sources=receipt.source_count, indexed_chunks=receipt.chunk_count,
    )


def _manifest_release(path: Path, receipt: BuildReceipt, corpus_sha256: str, index_sha256: str):
    manifest = Manifest.read(DEFAULT_MANIFEST)
    chunks = public_chunks(manifest)
    expected = index_metadata(manifest, chunks)
    if (expected["manifest_sha256"] != corpus_sha256 or corpus_sha256 != receipt.manifest_sha256
        or receipt.index_sha256 != index_sha256 or expected["content_sha256"] != receipt.content_sha256):
        raise KnowledgeIndexError("Receipt does not identify the checked-in public corpus.")
    reader = PublicRetriever(path, index_sha256, cross_thread=True)
    if reader.release != IndexRelease.model_validate(receipt.model_dump(exclude={"built_at"})):
        reader.close()
        raise KnowledgeIndexError("Knowledge index and release receipt disagree.")
    return reader, manifest, chunks


def _approved_sources(sources: Iterable[Source]) -> dict[str, CitationRecord]:
    catalog = {}
    for source in sources:
        if source.original_url is None or "citation" not in source.public_material():
            continue
        locators = () if source.verification == "indexed_publisher_extract" else source.locators
        # Stable across queries and language projections. The reviewed date remains metadata.
        identity = sha256_text(source.id + "\n" + source.original_url)[:24]
        catalog[source.id] = CitationRecord(
            citation_id=f"src-{identity}", source_id=source.id, title=source.title, publisher=source.publisher,
            url=source.original_url, publication_date=source.publication_date, publication_year=source.publication_year,
            verified_on=source.verified_on, verification=source.verification, geography=source.geography,
            locators=locators, limitations=source.limitations, review_required=source.review_status == "review_required",
        )
    return catalog


def _chunk_refs(chunk: PublicChunk) -> set[str]:
    return {record.source_id for record in chunk.lineage} or {chunk.citation.source_id}


def _topical_candidates(hits: tuple[Hit, ...], query: Query) -> Iterable[Hit]:
    if not hits:
        return
    strongest = hits[0]
    focus = _ANCHORS.intersection(strongest.matched_topics, query.topics)
    primary = _chunk_refs(strongest.chunk)
    supportive = set().union(*(_SUPPORTING_TOPICS.get(topic, ()) for topic in focus))
    for hit in hits:
        # Preserve supporting lineage and candidates with a substantial score or direct topical match.
        supporting = hit.score >= 0.65 * strongest.score and bool(supportive.intersection(hit.matched_topics))
        if (focus and not focus.intersection(hit.matched_topics)
            and not supporting and not primary.intersection(_chunk_refs(hit.chunk))
            and hit.score < 0.82 * strongest.score):
            continue
        yield hit


def _duplicate(chunk: PublicChunk, selected: list[PublicChunk]) -> bool:
    tokens = set(words(chunk.content))
    for other in selected:
        if (chunk.language != other.language or chunk.crops != other.crops or chunk.geography != other.geography
            or chunk.seasons != other.seasons or chunk.growth_stages != other.growth_stages
            or chunk.limitations != other.limitations or chunk.safety != other.safety
            or chunk.review_status != other.review_status
            or not _chunk_refs(chunk).intersection(_chunk_refs(other))):
            continue
        other_tokens = set(words(other.content))
        if tokens or other_tokens:
            if len(tokens & other_tokens) / len(tokens | other_tokens) >= 0.92:
                return True
    return False


def select_evidence(hits: tuple[Hit, ...], query: Query, catalog: dict[str, CitationRecord], limit: int) -> EvidenceSelection:
    evidence: list[EvidenceRecord] = []
    citations: dict[str, CitationRecord] = {}
    selected: list[PublicChunk] = []
    requested = requested_concepts(query)
    candidates = _topical_candidates(hits, query)
    if requested:
        # Reserve room for complementary reviewed statements before the evidence
        # cap. Prefer national/general evidence for questions without a state.
        def coverage_rank(hit: Hit):
            covered = coverage_for(hit.chunk.citation.source_id)
            return (bool(set(requested).intersection(covered)), bool(covered),
                    hit.applicability != Applicability.CHECK_LOCAL, hit.score)

        candidates = sorted(hits, key=coverage_rank, reverse=True)
    for hit in candidates:
        chunk = hit.chunk
        keys = (tuple(record.source_id for record in chunk.lineage) if chunk.lineage else (chunk.citation.source_id,))
        if any(key not in catalog for key in keys):
            raise KnowledgeUnavailable("Evidence provenance did not pass verification.")
        refs = tuple(catalog[key] for key in keys)
        if any(other.citation.source_id == chunk.citation.source_id for other in selected) or _duplicate(chunk, selected):
            continue
        record = EvidenceRecord(
            chunk_id=chunk.id, source_id=chunk.citation.source_id, title=chunk.citation.title,
            publisher=chunk.citation.publisher, source_url=chunk.citation.source_url, summary=chunk.content,
            language=chunk.language, kind=chunk.kind, citation_ids=tuple(ref.citation_id for ref in refs),
            crops=chunk.crops, geography=chunk.geography, categories=chunk.categories, applicability=hit.applicability,
            growth_stages=chunk.growth_stages, seasons=chunk.seasons, limitations=chunk.limitations, safety=chunk.safety,
            verified_on=chunk.citation.verified_on, review_required=chunk.review_status == "review_required",
        )
        proposed = citations | {ref.citation_id: ref for ref in refs}
        selection = EvidenceSelection(evidence=(*evidence, record), citations=tuple(proposed.values()))
        if selection.byte_count() > MAX_CONTEXT_BYTES:
            continue
        evidence.append(record)
        selected.append(chunk)
        citations = proposed
        if len(evidence) >= limit:
            break
    return EvidenceSelection(evidence=tuple(evidence), citations=tuple(citations.values()))


class KnowledgeService:
    def __init__(self, reader: PublicRetriever | None = None, version: PublicKnowledgeVersion | None = None,
                 sources: dict[str, CitationRecord] | None = None):
        self._reader = reader
        self._version = version
        self._sources = sources or {}
        self._query_lock = Lock()

    @classmethod
    def load(cls, settings: Settings):
        path = settings.knowledge_index_path
        digest = settings.knowledge_index_sha256
        corpus_digest = settings.knowledge_manifest_sha256
        if path is None and digest is None and corpus_digest is None:
            return cls()
        if path is None or not _DIGEST.fullmatch(digest or "") or not _DIGEST.fullmatch(corpus_digest or ""):
            _LOG.warning("Approved knowledge index configuration is incomplete or invalid.")
            return cls()
        try:
            receipt_path = path.with_suffix(".release.json")
            if not receipt_path.is_file() or receipt_path.stat().st_size > _MAX_RECEIPT_BYTES:
                raise KnowledgeIndexError("Missing or oversized release receipt.")
            receipt = BuildReceipt.model_validate_json(receipt_path.read_bytes())
            reader, manifest, chunks = _manifest_release(path, receipt, corpus_digest, digest)
            return cls(reader, _version(receipt, chunks), _approved_sources(manifest.sources))
        except (OSError, ValueError, sqlite3.Error, TypeError):
            _LOG.warning("Approved knowledge index failed startup verification.")
            return cls()

    @property
    def status(self) -> KnowledgeStatus:
        return (KnowledgeStatus(status="available", index=self._version) if self._version is not None
                else KnowledgeStatus(status="unavailable"))

    def close(self) -> None:
        if self._reader is not None:
            self._reader.close()

    def review_citations(self, citations: tuple[CitationRecord, ...]) -> tuple[str, ...]:
        cutoff = date.today() - timedelta(days=365)
        return tuple(ref.citation_id for ref in citations if
                     ref.verified_on < cutoff or ref.review_required or self._sources.get(ref.source_id) != ref)

    def retrieve(self, request: KnowledgeRequest) -> EvidenceContext:
        if self._reader is None or self._version is None:
            raise KnowledgeUnavailable("Knowledge index is unavailable.")
        preferred = request.language if request.language in {"en", "hi"} else None
        query = process_query(request.question, preferred)
        routing = plan(query, request)
        selection = EvidenceSelection()
        reason = None
        status = "insufficient_evidence"
        if routing.withheld:
            reason = "requires_local_assessment_or_outside_coverage"
        elif routing.static_question:
            static_query = query if routing.static_question == query.original else process_query(routing.static_question, preferred)
            concepts = requested_concepts(static_query)
            result = self._search_locked(static_query, request, concepts)
            selection = select_evidence(result.hits, static_query, self._sources, request.evidence_limit)
            if selection.evidence:
                primary = selection.evidence[0]
                explicit = bool(request.region or request.crop or query.crops or query.states)
                regional_needs_check = (request.region is not None or query.states) and primary.applicability != Applicability.MATCHED_REGION
                if primary.review_required:
                    status = "review_required"
                elif explicit and (regional_needs_check or primary.applicability == Applicability.CHECK_LOCAL or not primary.crops):
                    status = "general_guidance_only"
                else:
                    status = "evidence"
            else:
                reason = result.reason or "no_applicable_evidence"

        if routing.requirements:
            missing = tuple(dict.fromkeys(field for item in routing.requirements for field in item.missing_inputs))
            field_checks = {"crop.suitability", "crop.soil_assessment", "crop.fertilizer_guidance"}
            status = ("additional_information_required" if missing and
                      all(item.operation in field_checks for item in routing.requirements) else "live_data_required")
            reason = "module_evidence_needed"
        else:
            missing = ()
        safety = set(routing.safety)
        for item in selection.evidence:
            safety.update(item.safety)
        response = RetrievalResponse(
            query_id=uuid4().hex, status=status, response_language=request.language or query.language,
            detected_language=query.language, evidence=selection.evidence, citations=selection.citations,
            requirements=routing.requirements, missing_inputs=missing, safety=tuple(sorted(safety)), reason=reason,
            index=self._version,
            budget=EvidenceBudget(max_evidence=request.evidence_limit, max_context_bytes=MAX_CONTEXT_BYTES,
                                  used_context_bytes=selection.byte_count()),
        )
        return EvidenceContext(original_question=request.question, requested_crop=request.crop,
                               requested_region=request.region, response=response)

    def _search_locked(self, query: Query, request: KnowledgeRequest, concepts: tuple[str, ...] = ()):
        if not self._query_lock.acquire(timeout=_LOCK_SECONDS):
            raise KnowledgeUnavailable("Knowledge reader is busy.")
        try:
            deadline = monotonic() + _QUERY_SECONDS
            self._reader.set_query_deadline(lambda: monotonic() > deadline)
            filters = Filters(crop=request.crop, state=request.region.state if request.region else None,
                              country=request.region.country if request.region else None)
            parameters = parameter_topics(concepts)
            terms = search_terms(parameters, query.preferred_language)
            expanded = replace(query, tokens=tuple(dict.fromkeys((*terms, *query.tokens))),
                               topics=tuple(dict.fromkeys((*query.topics, *parameters)))) if parameters else query
            result = self._reader.search_processed(expanded, k=_CANDIDATE_COUNT, filters=filters)
            covered = ({concept for hit in result.hits for concept in coverage_for(hit.chunk.citation.source_id)}
                       if parameters else set())
            missing = tuple(key for key in parameters if key not in covered)
            if missing:
                # One bounded, focused search for the remaining measurements.
                # Keep geographic/crop filters and the ordinary FTS score floor.
                focused = replace(query, topics=missing, tokens=search_terms(missing, query.preferred_language))
                complement = self._reader.search_processed(focused, k=_CANDIDATE_COUNT, filters=filters)
                extra = tuple(hit for hit in complement.hits if set(missing).intersection(
                    coverage_for(hit.chunk.citation.source_id)))
                if extra:
                    added = {hit.chunk.citation.source_id for hit in extra}
                    hits = (*extra, *(hit for hit in result.hits if hit.chunk.citation.source_id not in added))
                    result = replace(result, status="evidence", hits=hits, reason=None)
            if monotonic() > deadline:
                raise KnowledgeUnavailable("Knowledge search exceeded its resource budget.")
            return result
        except sqlite3.Error:
            raise KnowledgeUnavailable("Knowledge search could not be completed.") from None
        finally:
            self._reader.set_query_deadline(None)
            self._query_lock.release()
