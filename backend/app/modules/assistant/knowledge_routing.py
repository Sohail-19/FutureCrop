"""Describe needed domain evidence without calling providers or accessing profiles."""

import re
from dataclasses import dataclass

from app.modules.assistant.knowledge_records.schema import Hazard
from app.modules.assistant.knowledge_records.terminology import Query, document_terms, phrase_present, words

from .knowledge_contracts import Input, KnowledgeRequest, ModuleRequirement, Operation

_INPUTS: dict[Operation, tuple[Input, ...]] = {
    "weather.forecast": ("location", "target_time"),
    "weather.field_operation": ("location", "target_time", "activity", "crop", "growth_stage"),
    "weather.risk_indicators": ("location", "target_time", "crop", "growth_stage"),
    "crop.catalog": (),
    "crop.suitability": ("location", "season", "soil_test"),
    "crop.soil_assessment": ("location", "soil_test"),
    "crop.fertilizer_guidance": ("location", "crop", "growth_stage", "soil_test"),
    "crop.model_availability": (),
    "market.latest_prices": ("market", "commodity"),
    "market.historical_prices": ("market", "commodity", "variety", "date_range"),
    "market.seasonal_evidence": ("market", "commodity", "variety", "date_range"),
    "market.forecast_availability": ("market", "commodity", "variety"),
    "market.decision": ("market", "commodity", "price_unit", "cost_assumptions"),
    "schemes.catalog": ("scheme",),
    "schemes.application_availability": ("scheme",),
    "schemes.assess_eligibility": ("scheme", "scheme_facts"),
}
_LEGACY: dict[str, Operation] = {
    "weather": "weather.forecast", "market_prices": "market.latest_prices", "crop_model": "crop.model_availability",
    "market_forecast": "market.forecast_availability", "schemes": "schemes.assess_eligibility",
}
_EDUCATIONAL = "explain|define|principles|what does|meaning|definition|अर्थ|सिद्धांत|मतलब|samjhao|definition"
_FIELD = "my soil|my field|my farm|for this plot|मेरे खेत|मेरी मिट्टी|मेरे खेतों|mere khet|mera farm|meri mitti"
_DATE = "now|today|tomorrow|tonight|currently|current|latest|this week|next week|aaj|abhi|kal|आज|कल|अभी|आजकल|नवीनतम"
_CLAUSE = re.compile(r"[?;।]|\b(?:and also|also|aur)\b|\sऔर\s", re.I)


@dataclass(frozen=True)
class Routing:
    requirements: tuple[ModuleRequirement, ...]
    static_question: str | None
    safety: tuple[Hazard, ...]
    withheld: bool


def _has(bag: str, expression: str) -> bool:
    return phrase_present(bag, expression)


def plan(query: Query, request: KnowledgeRequest) -> Routing:
    bag = " " + " ".join(words(query.original)) + " "
    topics = set(query.topics)
    current = _has(bag, _DATE)
    local = _has(bag, _FIELD)
    educational = _has(bag, _EDUCATIONAL)
    market = "market" in topics or _has(bag, "sell|selling|bechun|बेचूँ|बेचें|मंडी")
    schemes = bool({"scheme", "pmkisan", "kcc", "soilcard"} & topics)
    operations = set(_LEGACY[value] for value in query.live)

    if current and "weather" in topics and not operations and not educational:
        operations.add("weather.forecast")
    if (current or local or _has(bag, "when should i")) and _has(
        bag, "field operation|harvest|irrigation timing|irrigate|water the field|spray window|sowing window|सिंचाई कब|कटाई|कब बुवाई|sinchai kab"
    ) and ("weather" in topics or current or "irrigation" in topics):
        operations.discard("weather.forecast")
        operations.add("weather.field_operation")
    if (current or local) and _has(bag, "risk indicator|disease risk|frost risk|heat risk|warnings today|रोग जोखिम|मौसम जोखिम"):
        operations.discard("weather.forecast")
        operations.add("weather.risk_indicators")

    if local and _has(bag, "soil health|assess soil|soil assessment|soil test result|मिट्टी का आकलन|मृदा स्वास्थ्य|soil test"):
        operations.add("crop.soil_assessment")
    if local and _has(bag, "which crop|suitability|crop to grow|क्या बोऊँ|फसल चुनूँ|kaunsi fasal|crop suitable"):
        operations.add("crop.suitability")
    if local and "fertilizer" in topics and _has(bag, "recommend|suitable|guidance|सलाह|सिफारिश|kaunsi khad"):
        operations.add("crop.fertilizer_guidance")
    if "crop_model" in query.live:
        operations.add("crop.model_availability")

    if market:
        if "market.forecast_availability" in operations:
            # In mixed questions, a weather forecast does not imply a mandi forecast.
            market_forecast_clause = any(
                "market" in document_terms(clause)[1] and
                _has(" " + " ".join(words(clause)) + " ", "forecast|forecaster|model|पूर्वानुमान|मॉडल")
                for clause in _CLAUSE.split(query.original)
            )
            if not market_forecast_clause:
                operations.discard("market.forecast_availability")
        if _has(bag, "historical|historical prices|price history|past prices|pichle saal|ऐतिहासिक|पिछले साल|भाव का इतिहास"):
            operations.add("market.historical_prices")
        if _has(bag, "seasonal pattern|seasonal patterns|seasonal evidence|seasonal trend|मौसमी रुझान|seasonality"):
            operations.add("market.seasonal_evidence")
        if _has(bag, "sell now|wait to sell|bechun ya wait|बेचूँ या|selling decision|market decision|best time to sell"):
            operations.discard("market.latest_prices")
            operations.add("market.decision")
        elif current and "market" in topics and "market.forecast_availability" not in operations:
            operations.add("market.latest_prices")

    if schemes and _has(bag, "application window|open for applications|application open|applications open|आवेदन अभी खुला"
                             "|आवेदन खुला|आवेदन की अंतिम तिथि|last date to apply|applying today"):
        operations.add("schemes.application_availability")
    if schemes and _has(bag, "my eligibility|eligibility check|eligible for|meri eligibility|eligibility abhi check"
                             "|पात्रता जाँचें|मेरे लिए|can i apply") and (local or current or not educational):
        operations.add("schemes.assess_eligibility")
    if schemes and current and _has(bag, "current schemes|latest schemes|which schemes|अभी कौन सी योजना|latest scheme catalog"):
        operations.add("schemes.catalog")

    safety: set[Hazard] = set()
    if "fertilizer" in topics:
        safety.add("fertilizer_dosage")
    if {"pesticide", "pests"} & topics and _has(bag, "pesticide|dose|tank mix|mixing|दवा|कीटनाशक|dawa"):
        safety.add("pesticides")
    if _has(bag, "tank mix|mixing|mixing ratio|chemical mix|मिश्रण|मिलाऊँ"):
        safety.add("chemical_mixing")
    if "disease" in topics:
        safety.add("disease_treatment")
    if "warning" in topics or "weather.risk_indicators" in operations:
        safety.add("severe_weather")
    if any(op.startswith("market.") for op in operations):
        safety.add("financial_decisions")
    if any(op.startswith("schemes.") for op in operations):
        safety.add("government_eligibility")

    explicit_quantities = bool({"fertilizer_dosage", "pesticides", "chemical_mixing"} & safety) and _has(
        bag, "dose|dosage|exact amount|exact quantity|tank mix|mixing ratio|per acre|मात्रा|मिश्रण|kitni dalun|kitni urea|kitna urea|how much urea|कितनी यूरिया"
    )
    if query.restricted_intent or explicit_quantities:
        return Routing((), None, tuple(sorted(safety)), True)
    requirements = tuple(_requirement(op, query, request, current, topics) for op in sorted(operations))
    if not requirements:
        static_question = query.original
    else:
        # Only an explicitly educational clause can accompany current-data requirements.
        static_question = next((part.strip() for part in _CLAUSE.split(query.original) if part.strip()
                                and _has(" " + " ".join(words(part)) + " ", _EDUCATIONAL)), None)
    return Routing(requirements, static_question, tuple(sorted(safety)), False)


def _requirement(op: Operation, query: Query, request: KnowledgeRequest, current: bool,
                 topics: set[str]) -> ModuleRequirement:
    module = op.partition(".")[0]
    present: set[Input] = set()
    if request.crop or query.crops:
        present.update(("crop", "commodity"))
    if module != "weather" and (request.region and request.region.state or query.states):
        present.add("location")
    if current:
        present.add("target_time")
    if {"harvest", "sowing", "irrigation", "pesticide"} & topics:
        present.add("activity")
    if {"pmkisan", "kcc", "soilcard"} & topics:
        present.add("scheme")
    return ModuleRequirement(module=module, operation=op,
                             missing_inputs=tuple(field for field in _INPUTS[op] if field not in present))
