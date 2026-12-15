"""Provider-neutral evidence contracts for the controlled knowledge endpoint."""

import re
from datetime import date
from typing import Literal

from pydantic import AwareDatetime, Field, field_validator, model_validator

from app.modules.assistant.knowledge_records.retrieval import Applicability
from app.modules.assistant.knowledge_records.schema import Category, Contract, Crop, Geography, Hazard, Language, Locator, Slug
from app.modules.assistant.knowledge_records.terminology import MAX_QUERY_CHARS, QueryLanguage

MAX_EVIDENCE = 5
MAX_CONTEXT_BYTES = 12_288
MAX_BODY_BYTES = 4096
_PRIVATE = re.compile(
    r"[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b"
    r"|\b(?:bearer|password|otp|aadhaar|आधार|api[ _-]?key|authorization|bank account|phone|mobile)"
    r"\s*(?:[:=]\s*[^ \t]+|\s+\d{4,})"
    r"|\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}", re.I
)
Outcome = Literal[
    "evidence", "general_guidance_only", "additional_information_required",
    "live_data_required", "insufficient_evidence", "review_required",
]
Module = Literal["weather", "crop", "market", "schemes"]
Input = Literal[
    "location", "target_time", "activity", "crop", "growth_stage", "soil_test", "season",
    "market", "commodity", "variety", "date_range", "price_unit", "cost_assumptions", "scheme",
    "scheme_facts",
]
Operation = Literal[
    "weather.forecast", "weather.field_operation", "weather.risk_indicators",
    "crop.catalog", "crop.suitability", "crop.soil_assessment", "crop.fertilizer_guidance", "crop.model_availability",
    "market.latest_prices", "market.historical_prices", "market.seasonal_evidence", "market.forecast_availability",
    "market.decision", "schemes.catalog", "schemes.application_availability", "schemes.assess_eligibility",
]


class Region(Contract):
    country: str = Field(default="IN", pattern=r"^[A-Z]{2}$")
    state: str | None = Field(default=None, pattern=r"^IN-[A-Z]{2}$")

    @model_validator(mode="after")
    def country_matches_state(self):
        if self.state and self.country != "IN":
            raise ValueError("State context requires India.")
        return self


class KnowledgeRequest(Contract):
    question: str = Field(min_length=1, max_length=MAX_QUERY_CHARS)
    language: QueryLanguage | None = None
    crop: Crop | None = None
    region: Region | None = None
    evidence_limit: int = Field(default=MAX_EVIDENCE, strict=True, ge=1, le=MAX_EVIDENCE)

    @field_validator("question")
    @classmethod
    def safe_question(cls, value: str) -> str:
        if not value.strip() or any(ord(ch) < 32 and ch not in "\t\r\n" for ch in value) or _PRIVATE.search(value):
            raise ValueError("Use an agricultural question without private identifiers or credentials.")
        return value


class ModuleRequirement(Contract):
    module: Module
    operation: Operation
    missing_inputs: tuple[Input, ...] = ()


class CitationRecord(Contract):
    citation_id: str
    source_id: Slug
    title: str
    publisher: str
    url: str
    publication_date: date | None
    publication_year: int | None
    verified_on: date
    verification: Literal["publisher_page", "indexed_publisher_extract"]
    geography: Geography
    locators: tuple[Locator, ...]
    limitations: tuple[str, ...]
    review_required: bool

    @model_validator(mode="after")
    def preserve_inspection_boundary(self):
        if self.verification == "indexed_publisher_extract" and self.locators:
            raise ValueError("Indexed excerpts do not establish precise locators.")
        return self


class EvidenceRecord(Contract):
    chunk_id: str
    source_id: Slug
    title: str
    publisher: str
    source_url: str | None
    summary: str
    language: Language
    kind: Literal["original_summary", "internal_reference"]
    citation_ids: tuple[str, ...]
    crops: tuple[Crop, ...]
    geography: Geography
    categories: tuple[Category, ...]
    applicability: Applicability
    growth_stages: tuple[str, ...]
    seasons: tuple[str, ...]
    limitations: tuple[str, ...]
    safety: tuple[Hazard, ...]
    verified_on: date
    review_required: bool


class EvidenceSelection(Contract):
    evidence: tuple[EvidenceRecord, ...] = ()
    citations: tuple[CitationRecord, ...] = ()

    def byte_count(self) -> int:
        return len(self.model_dump_json().encode("utf-8"))


class EvidenceBudget(Contract):
    max_evidence: int
    max_context_bytes: int = MAX_CONTEXT_BYTES
    used_context_bytes: int


class PublicKnowledgeVersion(Contract):
    version: str
    schema_version: int
    built_at: AwareDatetime
    latest_source_verification: date
    indexed_sources: int
    indexed_chunks: int


class KnowledgeStatus(Contract):
    status: Literal["available", "unavailable"]
    index: PublicKnowledgeVersion | None = None


class RetrievalResponse(EvidenceSelection):
    query_id: str
    status: Outcome
    response_language: QueryLanguage
    detected_language: QueryLanguage
    requirements: tuple[ModuleRequirement, ...]
    missing_inputs: tuple[Input, ...]
    safety: tuple[Hazard, ...]
    reason: str | None
    index: PublicKnowledgeVersion
    budget: EvidenceBudget


class EvidenceContext(Contract):
    """Transient context. Only response is serialized by the authorized HTTP route."""

    original_question: str
    requested_crop: Crop | None
    requested_region: Region | None
    response: RetrievalResponse

    @property
    def valid_citation_ids(self) -> frozenset[str]:
        return frozenset(item.citation_id for item in self.response.citations)

    def resolve_citation_ids(self, ids: tuple[str, ...]) -> tuple[CitationRecord, ...]:
        available = {item.citation_id: item for item in self.response.citations}
        if not set(ids) <= available.keys():
            raise ValueError("A citation is outside this evidence context.")
        return tuple(available[key] for key in dict.fromkeys(ids))
