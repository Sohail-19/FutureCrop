"""Read-only public evidence retrieval. No provider or extraction dependency."""

from collections.abc import Callable
from dataclasses import dataclass
from enum import Enum
from pathlib import Path
from typing import Literal

from pydantic import Field

from .index import COLUMN_WEIGHTS, MAX_CANDIDATES, MIN_EVIDENCE_SCORE, RELATIVE_EVIDENCE_SCORE, open_verified_index, read_release
from .processing import PublicChunk
from .schema import Category, Contract, Crop, Language, Slug
from .terminology import (
    TOPIC_CATEGORIES, TOPIC_WORDS, LiveModule, Query, QueryLanguage, document_terms, fts_expression, process_query,
)

MAX_RESULTS = 10
QUERY_SQL = """
    SELECT chunks.payload, bm25(terms, ?, ?, ?) AS relevance
    FROM terms JOIN chunks ON chunks.rowid = terms.rowid
    WHERE terms MATCH ? AND chunks.eligibility = 'public'
    ORDER BY relevance, chunks.id LIMIT ?
"""


class Applicability(str, Enum):
    MATCHED_REGION = "matched_region"
    GENERAL = "general_background"
    CHECK_LOCAL = "check_local_applicability"


class Filters(Contract):
    crop: Crop | None = None
    state: str | None = Field(default=None, pattern=r"^IN-[A-Z]{2}$")
    country: str | None = Field(default=None, pattern=r"^[A-Z]{2}$")
    category: Category | None = None
    language: Language | None = None
    source_id: Slug | None = None


@dataclass(frozen=True)
class Hit:
    chunk: PublicChunk
    applicability: Applicability
    score: float
    matched_topics: frozenset[str]


@dataclass(frozen=True)
class Result:
    original_query: str
    language: QueryLanguage
    status: Literal["evidence", "insufficient_evidence", "live_data_required"]
    hits: tuple[Hit, ...] = ()
    requires: tuple[LiveModule, ...] = ()
    reason: str | None = None


def _applicability(chunk: PublicChunk, query: Query, filters: Filters) -> Applicability | None:
    if filters.category and filters.category not in chunk.categories:
        return None
    if filters.source_id and filters.source_id != chunk.citation.source_id:
        return None
    crops = (filters.crop,) if filters.crop else query.crops
    states = (filters.state,) if filters.state else query.states
    scope = chunk.geography
    if crops and chunk.crops and not set(crops).intersection(chunk.crops):
        return None
    if states and scope.states and not set(states).intersection(scope.states):
        return None
    countries = (filters.country,) if filters.country else query.countries or (("IN",) if states else ())
    if countries and scope.countries and not set(countries).intersection(scope.countries):
        return None
    if (states and scope.scope == "state" and chunk.kind == "original_summary"
        and (not crops or set(crops).intersection(chunk.crops))):
        return Applicability.MATCHED_REGION
    if scope.scope in {"state", "agro_climatic", "unknown"} or (scope.scope == "national" and "IN" not in scope.countries):
        return Applicability.CHECK_LOCAL
    return Applicability.GENERAL


@dataclass(frozen=True)
class _Candidate:
    chunk: PublicChunk
    terms: frozenset[str]
    topics: frozenset[str]

    @classmethod
    def from_payload(cls, payload: str):
        chunk = PublicChunk.model_validate_json(payload)
        terms, topics = document_terms(chunk.citation.title, chunk.content,
                                       " ".join(chunk.growth_stages), " ".join(chunk.seasons))
        return cls(chunk, frozenset(terms), frozenset(topics))


def _rank(candidate: _Candidate, query: Query, filters: Filters, fit: Applicability, bm25: float) -> float | None:
    chunk = candidate.chunk
    # Keep the disease-specific guide out of generic extension referrals.
    if chunk.citation.source_id == "cip-potato-late-blight" and not {"disease", "symptoms"}.intersection(query.topics):
        return None
    terms = candidate.terms.intersection(query.tokens)
    topics = candidate.topics.intersection(query.topics)
    categories = {TOPIC_CATEGORIES[topic] for topic in query.topics if topic in TOPIC_CATEGORIES}
    substantive = terms - TOPIC_WORDS
    if not topics and not substantive:
        return None
    if not topics and categories and not set(chunk.categories).intersection(categories):
        return None
    if not topics and len(substantive) == 1 and not categories:
        return None
    crop_fit = bool(set(query.crops).intersection(chunk.crops)) or filters.crop in chunk.crops
    category_fit = bool(set(chunk.categories).intersection(categories))
    return (
        min(3.0, bm25 * 0.37) + 1.3 * len(topics) + 0.44 * min(len(substantive), 7)
        + 0.85 * category_fit + 1.3 * crop_fit + (0.75 if fit == Applicability.MATCHED_REGION else 0)
        + (0.5 if chunk.language == query.preferred_language else 0)
        + (0.15 if chunk.citation.verification == "publisher_page" else 0)
        - (0.6 if fit == Applicability.CHECK_LOCAL else 0)
    )


class PublicRetriever:
    """A reusable, bounded reader. The index connection is scoped to this instance/thread."""

    def __init__(self, path: Path, expected_sha256: str, *, cross_thread: bool = False):
        self._db = open_verified_index(path, expected_sha256, cross_thread=cross_thread)
        self.release = read_release(self._db, expected_sha256)
        self._candidates: dict[str, _Candidate] = {}

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        self.close()

    def close(self) -> None:
        self._db.close()

    def set_query_deadline(self, interrupted: Callable[[], bool] | None) -> None:
        self._db.set_progress_handler(interrupted, 1000)

    def search(self, text: str, *, k: int = 5, filters: Filters | None = None) -> Result:
        filters = filters or Filters()
        query = process_query(text, filters.language)
        return self.search_processed(query, k=k, filters=filters)

    def search_processed(self, query: Query, *, k: int = 5, filters: Filters | None = None) -> Result:
        if not 1 <= k <= MAX_RESULTS:
            raise ValueError("Requested evidence count is outside the supported range.")
        filters = filters or Filters()
        text = query.original
        if query.live:
            return Result(text, query.language, "live_data_required", requires=query.live, reason="current_module_evidence")
        if query.restricted_intent:
            return Result(text, query.language, "insufficient_evidence", reason="outside_scope_or_requires_local_assessment")
        if (filters.crop and query.crops and filters.crop not in query.crops
            or filters.state and query.states and filters.state not in query.states
            or filters.state and query.countries and "IN" not in query.countries
            or filters.country and query.countries and filters.country not in query.countries):
            return Result(text, query.language, "insufficient_evidence", reason="conflicting_applicability")
        expression = fts_expression(query.terms)
        if not expression:
            return Result(text, query.language, "insufficient_evidence", reason="no_supported_terms")
        scored = []
        for payload, rank in self._db.execute(QUERY_SQL, (*COLUMN_WEIGHTS, expression, MAX_CANDIDATES)):
            candidate = self._candidates.get(payload)
            if candidate is None:
                candidate = self._candidates[payload] = _Candidate.from_payload(payload)
            fit = _applicability(candidate.chunk, query, filters)
            score = None if fit is None else _rank(candidate, query, filters, fit, -rank)
            if score is not None and fit is not None:
                scored.append(Hit(candidate.chunk, fit, round(score, 8), candidate.topics.intersection(query.topics)))
        results = []
        seen_sources = set()
        seen_content = set()
        floor = max(MIN_EVIDENCE_SCORE, max((row.score for row in scored), default=0.0) * RELATIVE_EVIDENCE_SCORE)
        for hit in sorted(scored, key=lambda row: (-row.score, row.chunk.id)):
            if hit.score < floor:
                break
            chunk = hit.chunk
            key = (chunk.content_checksum, chunk.crops, chunk.geography, chunk.seasons, chunk.growth_stages,
                   chunk.limitations, chunk.safety, chunk.review_status)
            if chunk.citation.source_id in seen_sources or key in seen_content:
                continue
            seen_sources.add(chunk.citation.source_id)
            seen_content.add(key)
            results.append(hit)
            if len(results) >= k:
                break
        if not results:
            return Result(text, query.language, "insufficient_evidence", reason="no_applicable_evidence")
        return Result(text, query.language, "evidence", tuple(results))
