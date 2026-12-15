"""Deterministic chat routing. No provider-supplied operation names or arguments."""

import re
from dataclasses import dataclass

from ..weather.advisory_schemas import Category
from .knowledge_contracts import KnowledgeRequest, Operation
from .knowledge_records.terminology import Query, phrase_present, words
from .knowledge_routing import plan
from .module_contracts import ToolInputs

MAX_OPERATIONS = 3

_ACTIVITIES = (
    (Category.HARVESTING, "harvest|harvesting|katai|कटाई"),
    (Category.SPRAYING, "spray|spraying|छिड़काव|chhidkaav"),
    (Category.FERTILIZER, "fertilizer timing|apply fertilizer|खाद डाल|khad dal"),
    (Category.SOWING, "sow|sowing|boai|बोआई|बुवाई"),
    (Category.IRRIGATION, "irrigate|irrigation|sinchai|सिंचाई"),
)
_PLACE = re.compile(
    r"\b(?:in|at)\s+(.+?)(?=\s*[?.!।]|\s+(?:and|aur|today|tomorrow|now|aaj|kal)\b|$)", re.I
)
_PLACE_FOR = re.compile(r"\bfor\s+(.+?)(?=\s*[?.!।]|\s+(?:and|aur|today|tomorrow|now|aaj|kal)\b|$)", re.I)
_PLACE_BEFORE = re.compile(r"([\w\u0900-\u097f]+)\s+(?:में|का\s+मौसम|mein|ka\s+mausam)(?=\W|$)")
_PUBLIC_PLACE = re.compile(r"[\w\u0900-\u097f ,'-]{2,80}$")
_WEATHER = "weather|rain|rainfall|forecast|temperature|winds|wind|gusts|mausam|barish|मौसम|बारिश|वर्षा|तापमान|हवा"
_TIME = "today|tomorrow|tonight|now|current|forecast|hourly|next week|seven days|aaj|kal|आज|कल|अभी|पूर्वानुमान"


@dataclass(frozen=True)
class ToolPlan:
    operations: tuple[Operation, ...]
    activity: Category
    place: str | None
    tomorrow: bool
    hourly: bool
    irrigation_scheme: bool


def select_tools(query: Query, request: KnowledgeRequest, inputs: ToolInputs) -> ToolPlan:
    requirements = plan(query, request)
    bag = " " + " ".join(words(query.original)) + " "

    def has(expression: str) -> bool:
        return phrase_present(bag, expression)

    activity = next((key for key, terms in _ACTIVITIES if has(terms)), None)
    candidates: list[Operation] = [item.operation for item in requirements.requirements]
    if requirements.withheld:
        return ToolPlan((), Category.IRRIGATION, None, False, False, False)
    schemes = has("scheme|schemes|yojana|योजना|योजनाएँ|योजनाएं")
    market = has("mandi|market price|market series|mandi price|sell|commodity price|मंडी|भाव|bechun")
    weather = has(_WEATHER) and (not market or has("weather|rain|rainfall|मौसम|बारिश|mausam|barish"))
    if market and not weather:
        candidates = [op for op in candidates if not op.startswith("weather.")]
    dated = has(_TIME)
    education = has("what is|define|meaning|explain|what does|अर्थ|मतलब")
    if weather and (dated or not education) and not any(op.startswith("weather.") for op in candidates):
        candidates.append("weather.forecast")
    if activity and not schemes and (weather or dated) and has(
        "should|suitable|window|timing|expected|can i|shall|karun|kab|कैसे|करूँ|करें|समय|उपयुक्त"
    ):
        candidates.extend(("weather.field_operation", "weather.forecast"))
    if weather and has("disease risk|frost risk|extreme|heat risk|heavy rain|रोग जोखिम|पाला"):
        candidates.append("weather.risk_indicators")
    if market and has("sell|wait|bechun|बेचूँ|बेचें"):
        candidates.extend(("market.latest_prices", "market.decision"))
    elif market and has("forecast|predict|prediction|पूर्वानुमान"):
        candidates.append("market.forecast_availability")
    elif market and (has("latest|today|current|price|aaj|भाव") or inputs.market) and not has(
        "what is modal price|what does modal price mean|what does modal mandi price mean|what is a mandi"
    ):
        if not any(op.startswith("market.") for op in candidates):
            candidates.append("market.latest_prices")
    if schemes and not education and not any(op.startswith("schemes.") for op in candidates):
        candidates.append("schemes.catalog")
    if (schemes or has("pm kisan|pm kusum|eligibility|eligible|पात्रता")) and inputs.eligibility is not None:
        candidates.append("schemes.assess_eligibility")
    if has("machine learning|ml|ai prediction|crop prediction|मशीन लर्निंग") and has("crop|crops|फसल") and has(
        "predict|prediction|recommend|model|पूर्वानुमान"
    ):
        candidates.append("crop.model_availability")
    if inputs.soil is not None or has("soil health assessment|soil nutrient assessment|मिट्टी की जांच"):
        candidates.append("crop.soil_assessment")
    if inputs.fertilizer is not None:
        candidates.append("crop.fertilizer_guidance")
    if has("crop suitability|compare crops|which crop suits|फसल उपयुक्तता") or (inputs.crop_site and
            has("suitability|suitable|which crop|उपयुक्त")):
        candidates.append("crop.suitability")
    if has("crop catalog|crop catalogue|supported crops|फसल सूची"):
        candidates.append("crop.catalog")

    # Keep all independent domains in scope before using spare capacity on a second result in one domain.
    priority = {"weather.field_operation": 0, "market.decision": 0, "schemes.assess_eligibility": 0}
    unique = sorted(dict.fromkeys(candidates), key=lambda operation: priority.get(operation, 1))
    first = {}
    for operation in unique:
        first.setdefault(operation.split(".")[0], operation)
    operations = tuple(dict.fromkeys((*first.values(), *unique)))[:MAX_OPERATIONS]
    # A forecast and advisory share the same validated forecast, fetched only once.
    match = _PLACE_BEFORE.search(query.original) or _PLACE.search(query.original) or _PLACE_FOR.search(query.original)
    place = match[1].strip(" ,-") if match and operations and any(op.startswith("weather.") for op in operations) else None
    if place and (not _PUBLIC_PLACE.fullmatch(place) or any(ch.isdigit() for ch in place) or
                  place.casefold() in {"my farm", "my field", "mere khet", "tomorrow", "today", "there"}):
        place = None
    return ToolPlan(operations, activity or Category.IRRIGATION, place,
                    has("tomorrow|kal|कल"), has("hourly|hour|hours|घंटे|प्रति घंटा"),
                    schemes and activity == Category.IRRIGATION)
