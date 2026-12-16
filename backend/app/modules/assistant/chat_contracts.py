"""Transient chat and provider-independent grounding contracts."""

from typing import Literal

from pydantic import Field, PrivateAttr, field_validator, model_validator

from .context import AppliedContext
from .module_contracts import ModuleEvidence, ToolInputs
from .knowledge_contracts import CitationRecord, Input, ModuleRequirement, Region
from .knowledge_records.schema import Contract, Crop, Hazard
from .knowledge_records.terminology import MAX_QUERY_CHARS, QueryLanguage

UUID4_PATTERN = r"^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$"

ChatOutcome = Literal["answered", "mixed", "greeting", "navigation", "live_data_required",
                      "additional_information_required", "limited_evidence", "privacy", "safety",
                      "emergency", "policy", "clarification", "context_updated", "module_answer"]
LOCAL_MODULES = {"weather": "/weather", "crop": "/crop", "market": "/market", "schemes": "/schemes"}


class ChatRequest(Contract):
    question: str = Field(min_length=1, max_length=MAX_QUERY_CHARS)
    language: Literal["auto", "en", "hi", "hinglish"] = "auto"
    crop: Crop | None = None
    region: Region | None = None
    privacy_acknowledged: Literal[True]
    client_request_id: str = Field(pattern=UUID4_PATTERN)
    conversation_id: str | None = Field(default=None, pattern=UUID4_PATTERN)
    temporary_id: str | None = Field(default=None, pattern=UUID4_PATTERN)
    use_farm_context: bool = Field(default=False, strict=True)
    tools: ToolInputs | None = None
    save_only: bool = Field(default=False, strict=True)

    @model_validator(mode="after")
    def exclusive_mode(self):
        if self.save_only and not self.conversation_id:
            raise ValueError("A saved conversation is required.")
        if self.conversation_id and self.temporary_id:
            raise ValueError("Choose one conversation mode.")
        return self

    @field_validator("question")
    @classmethod
    def nonempty_question(cls, value: str) -> str:
        if not value.strip() or any(ord(ch) < 32 and ch not in "\t\r\n" for ch in value):
            raise ValueError("Supply an agricultural question.")
        return value


class ChatAvailability(Contract):
    status: Literal["configured", "disabled", "unconfigured", "knowledge_unavailable"]
    max_input_chars: int
    timeout_seconds: int


class ClaimReference(Contract):
    evidence_id: str
    citation_ids: tuple[str, ...] = Field(min_length=1, max_length=12)


class ApprovedClaim(ClaimReference):
    text: str = Field(min_length=1, max_length=1200)
    language: QueryLanguage
    limitations: tuple[str, ...]
    scope: Literal["general_background", "matched_region", "check_local_applicability"]
    crops: tuple[Crop, ...]
    safety: tuple[Hazard, ...]


class ProviderResult(Contract):
    status: Literal["answered", "insufficient_evidence"]
    language: QueryLanguage
    claims: tuple[ClaimReference, ...] = Field(max_length=3)


class TokenUsage(Contract):
    input_tokens: int | None = Field(default=None, ge=0)
    output_tokens: int | None = Field(default=None, ge=0)
    total_tokens: int | None = Field(default=None, ge=0)


class ModuleLink(Contract):
    module: Literal["weather", "crop", "market", "schemes"]
    path: Literal["/weather", "/crop", "/market", "/schemes"]


class ChatAnswer(Contract):
    _grounded_here: bool = PrivateAttr(default=False)
    status: ChatOutcome
    language: QueryLanguage
    message: str | None = None
    claims: tuple[ApprovedClaim, ...] = ()
    citations: tuple[CitationRecord, ...] = ()
    safety: tuple[Hazard, ...] = ()
    requirements: tuple[ModuleRequirement, ...] = ()
    missing_inputs: tuple[Input, ...] = ()
    module_links: tuple[ModuleLink, ...] = ()
    tool_results: tuple[ModuleEvidence, ...] = Field(default=(), max_length=3)
    usage: TokenUsage | None = None
    context: AppliedContext | None = None
    persistence: Literal["temporary", "saved", "not_saved"] = "temporary"
    conversation_title: str | None = None
    save_retryable: bool = False
    narration_id: str | None = Field(default=None, pattern=UUID4_PATTERN, exclude_if=lambda value: value is None)
