"""Bounded local context from approved vocabulary and explicit agricultural input."""

import re
from dataclasses import dataclass
from typing import Literal

from pydantic import Field

from .knowledge_records.schema import Contract, Crop
from .knowledge_records.terminology import STATES, Query, phrase_present, process_query, words

Topic = Literal["soil", "soil_card", "irrigation", "sowing", "harvest", "late_blight", "crop_health", "market", "schemes", "weather"]
Stage = Literal["establishment", "tillering", "flowering", "maturity", "tuber_initiation", "tuber_bulking"]
Season = Literal["rabi", "kharif", "zaid"]
Origin = Literal["current", "conversation", "farm"]
Soil = Literal["sandy", "loamy", "clayey", "silty", "alluvial", "black", "red", "laterite"]
Irrigation = Literal["rainfed", "drip", "sprinkler", "surface"]
ContextField = Literal["crop", "state", "topic", "stage", "season", "soil_type", "irrigation_method"]
TOPIC_CUES = {"soil": "soil", "soil_card": "soil health card", "irrigation": "irrigation", "sowing": "sowing", "harvest": "harvest",
              "late_blight": "late blight", "crop_health": "crop disease", "market": "mandi price",
              "schemes": "schemes", "weather": "weather"}
STAGES = {
    "establishment": "establishment|seedling|seedlings|स्थापना|पौध",
    "tillering": "tillering|kalle|कल्ले",
    "flowering": "flowering|phool|फूल",
    "maturity": "maturity|pakne|पकने",
    "tuber_initiation": "tuber initiation|कंद बनना|kand banna",
    "tuber_bulking": "tuber bulking|कंद बढ़ना",
}
SEASONS = {"rabi": "rabi|रबी", "kharif": "kharif|खरीफ", "zaid": "zaid|ज़ायद|जायद"}
SOILS = {
    "sandy": "sandy soil|sand soil|रेतीली मिट्टी|retili mitti",
    "loamy": "loam|loamy soil|दोमट मिट्टी|domat mitti",
    "clayey": "clay soil|clayey soil|चिकनी मिट्टी|chikni mitti",
    "silty": "silty soil|गाद वाली मिट्टी", "alluvial": "alluvial soil|जलोढ़ मिट्टी",
    "black": "black soil|काली मिट्टी|kali mitti", "red": "red soil|लाल मिट्टी|lal mitti",
    "laterite": "laterite soil|लेटराइट मिट्टी",
}
IRRIGATION_METHODS = {
    "rainfed": "rainfed|rain fed|वर्षा आधारित|barish par nirbhar",
    "drip": "drip irrigation|drip system|ड्रिप सिंचाई|टपक सिंचाई",
    "sprinkler": "sprinkler irrigation|sprinkler system|फव्वारा सिंचाई",
    "surface": "surface irrigation|सतही सिंचाई",
}
_REFERENCE = ("it|its|this crop|that crop|same crop|there|same stage|how often|what about|"
              "इसकी|इसका|इसे|उसी|उसकी|उसका|वहाँ|कितनी बार|iska|iski|ise|uska|uski|wahi|kitni baar")
_CORRECTION = "actually|i meant|i mean|instead|correction|असल में|मेरा मतलब|mera matlab|asal mein"
_NEGATION = re.compile(r"\b(?:not|nahi|nahin)\b|नहीं", re.I)


class AgriculturalContext(Contract):
    crop: Crop | None = None
    state: str | None = Field(default=None, pattern=r"^IN-[A-Z]{2}$")
    topic: Topic | None = None
    stage: Stage | None = None
    season: Season | None = None
    soil_type: Soil | None = None
    irrigation_method: Irrigation | None = None
    weather_place: str | None = Field(default=None, max_length=80)

    @classmethod
    def from_profile(cls, farm: dict, farmer_state: str | None = None):
        crops = {
            crop for name in farm.get("current_crops", ()) if isinstance(name, str) and 0 < len(name) <= 50
            for crop in process_query(name).crops
        } if isinstance(farm.get("current_crops"), list) else set()
        state = farm.get("state") or farmer_state
        code = state.upper() if isinstance(state, str) else None
        if code and "IN-" + code in STATES:
            code = "IN-" + code
        if code not in STATES:
            parsed = process_query(state).states if isinstance(state, str) and 0 < len(state) <= 120 else ()
            code = parsed[0] if len(parsed) == 1 else None
        season = farm.get("growing_season")
        return cls(
            crop=next(iter(crops)) if len(crops) == 1 else None, state=code,
            season=season if isinstance(season, str) and season in SEASONS else None,
            soil_type=farm.get("soil_type") if farm.get("soil_type") in
            ("sandy", "loamy", "clayey", "silty", "alluvial", "black", "red", "laterite") else None,
            irrigation_method=farm.get("irrigation_method") if farm.get("irrigation_method") in
            ("rainfed", "drip", "sprinkler", "surface") else None,
        )


class AppliedContext(AgriculturalContext):
    provenance: dict[ContextField, Origin] = Field(default_factory=dict)
    missing: tuple[ContextField, ...] = ()
    farm: Literal["off", "applied", "no_relevant_fields", "unavailable"] = "off"


@dataclass(frozen=True)
class Resolution:
    remembered: AgriculturalContext
    applied: AppliedContext
    query: str
    ambiguous: bool
    declaration: bool


def _topic(query: Query, bag: str) -> Topic | None:
    topics = set(query.topics)
    if topics & {"scheme", "pmkisan", "kcc"}:
        return "schemes"
    if "market" in topics:
        return "market"
    if phrase_present(bag, "late blight|पछेती झुलसा"):
        return "late_blight"
    if topics & {"disease", "symptoms", "pests", "pesticide"}:
        return "crop_health"
    if "irrigation" in topics:
        return "irrigation"
    if "soilcard" in topics:
        return "soil_card"
    if topics & {"soil", "soiltest", "fertilizer"}:
        return "soil"
    if topics & {"sowing", "nursery"}:
        return "sowing"
    if "harvest" in topics:
        return "harvest"
    if "weather" in topics:
        return "weather"
    return None


def resolve(question: str, explicit_crop: Crop | None, explicit_state: str | None, previous: AgriculturalContext,
            farm: AgriculturalContext | None, *, farm_unavailable: bool = False,
            foreign_region: bool = False) -> Resolution:
    query = process_query(question)
    bag = " " + " ".join(words(question)) + " "
    correcting = phrase_present(bag, _CORRECTION)
    if correcting:
        accepted = _NEGATION.split(question, maxsplit=1)[0].strip()
        if accepted:
            query = process_query(accepted)
            bag = " " + " ".join(words(accepted)) + " "
    crops = query.crops or ((explicit_crop,) if explicit_crop else ())
    states = query.states or ((explicit_state,) if explicit_state else ())
    explicit = {
        "crop": crops[0] if len(crops) == 1 else None, "state": states[0] if len(states) == 1 else None,
        "topic": _topic(query, bag),
        "stage": next((name for name, cues in STAGES.items() if phrase_present(bag, cues)), None),
        "season": next((name for name, cues in SEASONS.items() if phrase_present(bag, cues)), None),
    }
    for field, options in (("soil_type", SOILS), ("irrigation_method", IRRIGATION_METHODS)):
        matching = [name for name, cues in options.items() if phrase_present(bag, cues)]
        if len(matching) == 1:
            explicit[field] = matching[0]
    reference = phrase_present(bag, _REFERENCE) or (
        previous.topic == "weather" and phrase_present(bag, "and tomorrow|और कल|aur kal|how about tomorrow")
    ) or (previous.topic == "soil_card" and phrase_present(bag, "के बारे में"))
    foreign_region = foreign_region or any(country != "IN" for country in query.countries)
    switched = bool(explicit["topic"] and previous.topic and explicit["topic"] != previous.topic)
    competing_crop = bool(explicit["crop"] and previous.crop and explicit["crop"] != previous.crop)
    competing_region = bool(explicit["state"] and previous.state and explicit["state"] != previous.state)
    new_request = previous.topic is None and not reference
    continuity = correcting or reference or bool(previous.topic and explicit["topic"] == previous.topic
                                                   and not competing_crop and not competing_region)
    memory = previous.model_dump() if continuity else AgriculturalContext().model_dump()
    if switched or competing_crop or competing_region:
        memory["stage"] = memory["season"] = None
    if competing_crop or competing_region:
        memory["soil_type"] = memory["irrigation_method"] = None
    if competing_crop:
        if not correcting:
            memory["state"] = None
        if not explicit["topic"]:
            memory["topic"] = None
    if foreign_region or len(states) > 1:
        memory["state"] = None
    if foreign_region or competing_region or len(states) > 1 or (switched and explicit["topic"] != "weather"):
        memory["weather_place"] = None
    if len(crops) > 1:
        memory["crop"] = None
    if switched and explicit["topic"] in {"market", "schemes", "weather"}:
        memory = AgriculturalContext().model_dump()
    chosen = dict(memory)
    origins = {key: "conversation" for key, value in memory.items() if value is not None and key != "weather_place"}
    for key, value in explicit.items():
        if value is not None:
            chosen[key] = memory[key] = value
            origins[key] = "current"
    farm_eligible = chosen["topic"] in {"soil", "irrigation", "sowing", "harvest", "crop_health", "late_blight"}
    if farm and farm_eligible and not foreign_region and len(states) < 2 and len(crops) < 2:
        profile_values = farm.model_dump()
        for key in ("crop", "state", "season", "soil_type", "irrigation_method"):
            if key in {"soil_type", "irrigation_method"} and (
                explicit["topic"] not in {"soil", "irrigation"} or key == "irrigation_method" and explicit["topic"] != "irrigation"
            ):
                continue
            different_crop = bool(chosen["crop"] and farm.crop and chosen["crop"] != farm.crop)
            different_region = bool(chosen["state"] and farm.state and chosen["state"] != farm.state)
            if different_crop or different_region or key in {"season", "soil_type", "irrigation_method"} and (competing_crop or competing_region):
                continue
            if chosen[key] is None and profile_values[key] is not None:
                chosen[key] = profile_values[key]
                origins[key] = "farm"
    # Recognize a statement introducing a crop without automatically making a provider call.
    declaration = bool(explicit["crop"] and (correcting or new_request and
        not explicit["topic"] and phrase_present(bag, "i grow|we grow|i am growing|खेती करता हूँ|खेती करती हूँ|ugata hun|ugati hun")))
    need_crop = len(crops) > 1 or not chosen["crop"] and chosen["topic"] not in {"weather", "schemes", "market", "soil_card"}
    ambiguous = reference and (need_crop or len(states) > 1)
    missing = tuple(field for field, needed in (
        ("crop", need_crop and (reference or farm is not None and farm_eligible)),
        ("state", len(states) > 1 and reference),
    ) if needed)
    farm_state = ("unavailable" if farm_unavailable else "off" if farm is None else
                  "applied" if "farm" in origins.values() else "no_relevant_fields")
    # Supplement retrieval locally with one allowlisted intent cue. Never replay raw previous messages.
    cue = TOPIC_CUES.get(chosen["topic"]) if chosen["topic"] and (reference or not explicit["topic"]) else None
    stage = chosen["stage"].replace("_", " ") if chosen["stage"] and origins.get("stage") != "current" else None
    tail = " ".join(value for value in (cue, stage) if value)
    enriched = f"{question}; {tail}" if tail and len(question) + len(tail) + 2 <= 512 else question
    return Resolution(AgriculturalContext.model_validate(memory),
                      AppliedContext(**chosen, provenance=origins, missing=missing, farm=farm_state),
                      enriched, ambiguous, declaration)
