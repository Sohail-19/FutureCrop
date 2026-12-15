"""Server-authored market statements eligible for Gemini selection."""

from typing import Literal

from pydantic import Field

from .chat_contracts import ApprovedClaim, UUID4_PATTERN
from .module_contracts import MarketInputs, ModuleEvidence
from .knowledge_records.schema import Contract


class MarketInsightRequest(Contract):
    selection: MarketInputs
    language: Literal["en", "hi"] = "en"
    privacy_acknowledged: Literal[True]
    client_request_id: str = Field(pattern=UUID4_PATTERN)


class MarketInsightReply(Contract):
    status: Literal["generated", "fallback", "no_evidence"]
    reason: Literal["unconfigured", "configuration", "unavailable", "overloaded", "timeout", "quota",
                    "request_quota", "invalid", "insufficient_evidence", "market_unavailable"] | None = None
    retry_after_seconds: int | None = Field(default=None, ge=1, le=86_400)
    evidence: tuple[ModuleEvidence, ...] = Field(max_length=4)
    selected_evidence_ids: tuple[str, ...] = Field(default=(), max_length=3)


def market_candidates(results: tuple[ModuleEvidence, ...], language: str) -> tuple[ApprovedClaim, ...]:
    # Names supplied by the provider or user, filter strings, URLs and private assumptions stay local.
    options = []
    hindi = language == "hi"
    for item in results:
        if not item.sources or not item.facts or item.status not in {"available", "stale"}:
            continue
        primary = item.facts[0]
        if item.operation == "market.latest_prices":
            amount = primary.value
            if amount is None or item.observed_at is None:
                continue
            if primary.unit:
                text = (f"{item.observed_at} को दर्ज प्रचलित भाव {amount} {primary.unit} था।" if hindi else
                        f"The modal observation on {item.observed_at} was {amount} {primary.unit}.")
            else:
                text = (f"{item.observed_at} को दर्ज प्रचलित भाव {amount} था। मूल्य इकाई सत्यापित नहीं है। "
                        "इस भाव का उपयोग तुलना, इकाई परिवर्तन या बिक्री निर्णय के लिए नहीं किया जा सकता।" if hindi else
                        f"The report dated {item.observed_at} listed a modal value of {amount}. The price unit is "
                        "unverified, so this value cannot support comparisons, conversions, or a selling decision.")
        elif item.operation == "market.historical_prices":
            change = item.facts[2]
            text = (f"दिखाई गई पहली और आखिरी रिपोर्ट ({primary.label}, {item.observed_at}) के बीच बदलाव "
                    f"{change.value} {change.unit} था।" if hindi else
                    f"The change between displayed reports ({primary.label}, {item.observed_at}) was "
                    f"{change.value} {change.unit}.")
        elif item.operation == "market.seasonal_evidence":
            text = (f"{primary.value} से {item.observed_at} के बीच {item.facts[1].value} ऐतिहासिक रिपोर्टें थीं।"
                    if hindi else f"There were {item.facts[1].value} historical observations from "
                    f"{primary.value} to {item.observed_at}.")
        elif item.operation == "market.forecast_availability":
            text = (f"{item.observed_at} के लिए स्वीकृत अनुमान {primary.value} {primary.unit} है।" if hindi else
                    f"The release-reviewed point estimate for {item.observed_at} is {primary.value} {primary.unit}.")
        else:
            continue
        options.append(ApprovedClaim(
            evidence_id=item.evidence_id, citation_ids=tuple(f"{item.evidence_id}-{i}" for i in range(len(item.sources))),
            text=text, language=language, limitations=item.limitations, scope="general_background", crops=(), safety=(),
        ))
    return tuple(options)
