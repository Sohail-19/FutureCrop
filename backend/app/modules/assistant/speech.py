"""Bounded, authenticated on-demand narration of validated Assistant answers."""

import asyncio
import base64
import io
import json
import re
import wave
from dataclasses import dataclass
from datetime import date, datetime, timezone
from email.utils import parsedate_to_datetime
from math import ceil
from time import monotonic
from typing import Literal
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from pydantic import Field, model_validator

from ...core.config import Settings
from .chat import ChatFailure, Limits, _Gate
from .chat_contracts import UUID4_PATTERN, ChatAnswer, ChatRequest
from .gemini import GEMINI_ORIGIN, ProviderFailure, usable_gemini_key
from .knowledge import KnowledgeService
from .knowledge_records.schema import Contract
from .knowledge_records.terminology import QueryLanguage

SPEECH_MODELS = frozenset({"gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"})
_TIMEOUT = 25
_MAX_TEXT_CHARS = 4000
_SAMPLE_RATE = 24_000
_MAX_FRAMES = 60 * _SAMPLE_RATE
_MAX_AUDIO_CHARS = 4 * ((_MAX_FRAMES * 2 + 1024 + 2) // 3)
_STYLE = {
    "en": "Read in clear, natural Indian English.",
    "hi": "Read in clear, natural Hindi for listeners in India.",
    "hinglish": "Read in natural conversational Hinglish. Pronounce Roman Hindi as Hindi and English terms in Indian English.",
}
# Keep narration aligned with the warning copy shown by AssistantAnswer. These
# messages are selected only from validated answer hazard codes and answer language.
_SAFETY_WARNINGS = {
    "en": {
        "pesticides": "Check the product label and local guidance with an agricultural specialist.",
        "fertilizer_dosage": "Use a compatible soil test and local agricultural advice before deciding how much fertilizer to apply.",
        "chemical_mixing": "Confirm chemical compatibility and application rules with a qualified local adviser.",
        "disease_treatment": "Ask a local specialist to confirm the cause before treating the crop.",
        "severe_weather": "Check current official IMD warnings.",
        "financial_decisions": "Confirm current local prices, units, and costs before making a selling decision.",
        "government_eligibility": "The administering authority makes the final eligibility decision.",
    },
    "hi": {
        "pesticides": "उत्पाद का लेबल और स्थानीय कृषि विशेषज्ञ की सलाह जाँचें।",
        "fertilizer_dosage": "खाद की मात्रा तय करने से पहले उपयुक्त मिट्टी की जाँच और स्थानीय कृषि सलाह लें।",
        "chemical_mixing": "रसायनों को मिलाने और इस्तेमाल की शर्तें स्थानीय विशेषज्ञ से जाँचें।",
        "disease_treatment": "फसल के उपचार से पहले स्थानीय विशेषज्ञ से कारण की पुष्टि कराएँ।",
        "severe_weather": "आईएमडी की ताज़ा आधिकारिक चेतावनी देखें।",
        "financial_decisions": "बेचने से पहले स्थानीय भाव, इकाई और लागत की पुष्टि करें।",
        "government_eligibility": "पात्रता का अंतिम निर्णय संबंधित प्राधिकरण करता है।",
    },
    "hinglish": {
        "pesticides": "Dawa ka label padhein aur apne ilaake ke krishi visheshagya se salah lein.",
        "fertilizer_dosage": "Khaad ki matra tay karne se pehle mitti ki jaanch aur sthaniya krishi salah lein.",
        "chemical_mixing": "Rasayan milane ya istemal karne se pehle krishi visheshagya se pushti karein.",
        "disease_treatment": "Ilaaj se pehle apne ilaake ke krishi visheshagya se rog ka kaaran pata karayein.",
        "severe_weather": "IMD ki taaza adhikarik chetavni dekhein.",
        "financial_decisions": "Bechne se pehle sthaniya bhaav, ikai aur kharch ki pushti karein.",
        "government_eligibility": "Paatrata par aakhiri faisla yojana chalane wala vibhag karta hai.",
    },
}
_MODELED_WEATHER_CAUTION = {
    "en": "Forecast conditions, including any soil estimates, come from models. Check conditions on your farm before acting.",
    "hi": "मौसम का पूर्वानुमान और मिट्टी के अनुमान मॉडल पर आधारित हैं। कोई कदम उठाने से पहले अपने खेत की स्थिति जाँचें।",
}
_NON_SPOKEN = re.compile(
    r"(?:https?://|www\.)[^\s<>]+|\bsrc-[a-f\d]{24}\b", re.I,
)

_INPUT_LABELS = {
    "en": {
        "missing": "Information needed",
        "location": "Confirmed location",
        "target_time": "Time window",
        "activity": "Field activity",
        "crop": "Crop",
        "growth_stage": "Growth stage",
        "soil_test": "Soil test",
        "season": "Season",
        "market": "Market",
        "commodity": "Commodity",
        "variety": "Variety",
        "date_range": "Date range",
        "price_unit": "Price unit",
        "cost_assumptions": "Cost assumptions",
        "scheme": "Scheme",
        "scheme_facts": "Scheme eligibility details"
    },
    "hi": {
        "missing": "ज़रूरी जानकारी",
        "location": "पुष्टि किया गया स्थान",
        "target_time": "समय की अवधि",
        "activity": "खेत का काम",
        "crop": "फसल",
        "growth_stage": "वृद्धि अवस्था",
        "soil_test": "मिट्टी की जाँच",
        "season": "मौसम",
        "market": "मंडी",
        "commodity": "जिंस",
        "variety": "किस्म",
        "date_range": "तारीख की अवधि",
        "price_unit": "भाव की इकाई",
        "cost_assumptions": "लागत के अनुमान",
        "scheme": "योजना",
        "scheme_facts": "योजना की पात्रता की जानकारी"
    }
}

_ISO_STAMP = re.compile(r"\b\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?\b")
_MONTHS_HI = ("जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर")


def _spoken_dates(text: str, language: str, zone: str | None = None) -> str:
    def replace_stamp(match):
        raw = match.group()
        try:
            stamp = datetime.fromisoformat(raw.replace("Z", "+00:00")) if "T" in raw else date.fromisoformat(raw)
            if isinstance(stamp, datetime) and zone and stamp.tzinfo:
                stamp = stamp.astimezone(ZoneInfo(zone))
        except (ValueError, ZoneInfoNotFoundError):
            return raw
        month = _MONTHS_HI[stamp.month - 1] if language == "hi" else stamp.strftime("%B")
        day = f"{stamp.day} {month} {stamp.year}"
        if isinstance(stamp, datetime):
            return f"{day}, {stamp:%H:%M} {stamp.tzname() or ''}".strip()
        return day
    return _ISO_STAMP.sub(replace_stamp, text)


class SpeechRequest(Contract):
    narration_id: str | None = Field(default=None, pattern=UUID4_PATTERN)
    conversation_id: str | None = Field(default=None, pattern=UUID4_PATTERN)
    turn_id: str | None = Field(default=None, pattern=UUID4_PATTERN)
    privacy_acknowledged: Literal[True]

    @model_validator(mode="after")
    def one_answer(self):
        if bool(self.narration_id) == bool(self.conversation_id and self.turn_id):
            raise ValueError("Identify one Assistant answer.")
        if bool(self.conversation_id) != bool(self.turn_id):
            raise ValueError("Both saved conversation and turn are required.")
        return self


class SpeechAudio(Contract):
    audio_base64: str = Field(max_length=_MAX_AUDIO_CHARS)


def _retry_delay(header: str | None, default: int) -> int:
    if header:
        try:
            if re.fullmatch(r"[0-9]{1,12}", header):
                seconds = int(header)
            else:
                stamp = parsedate_to_datetime(header)
                seconds = ceil((stamp - datetime.now(timezone.utc)).total_seconds())
            return max(1, min(86_400, seconds))
        except (ValueError, TypeError, OverflowError):
            pass
    return default


class GeminiSpeech:
    def __init__(self, key: str, model: str, transport: httpx.AsyncBaseTransport | None = None):
        self._model = model
        self._unavailable_until = 0.0
        self._client = httpx.AsyncClient(
            base_url=GEMINI_ORIGIN, headers={"x-goog-api-key": key}, follow_redirects=False, trust_env=False,
            timeout=httpx.Timeout(_TIMEOUT, connect=5), limits=httpx.Limits(max_connections=1, max_keepalive_connections=1),
            transport=transport,
        )

    async def close(self) -> None:
        await self._client.aclose()

    def check_available(self) -> None:
        remaining = ceil(self._unavailable_until - monotonic())
        if remaining > 0:
            raise ChatFailure(503, remaining, "provider-unavailable")

    async def generate(self, text: str, language: QueryLanguage) -> SpeechAudio:
        self.check_available()
        style = (_STYLE[language] + " Speak warmly at a steady pace for farmers. Read the supplied text verbatim, "
                 "including all warnings, numbers and units. Do not add, omit or summarize anything.")
        body = {
            "model": self._model, "store": False,
            "input": [{"type": "user_input", "content": [{"type": "text", "text": text,
                       "annotations": [{"type": "speech_metadata", "style": style}]}]}],
            "response_format": {"type": "audio", "mime_type": "audio/wav"},
            "generation_config": {"speech_config": [{"voice": "Kore"}]},
        }
        try:
            async with asyncio.timeout(_TIMEOUT):
                async with self._client.stream("POST", "/v1beta/interactions", json=body) as response:
                    if response.status_code == 429:
                        raise ProviderFailure("quota", _retry_delay(response.headers.get("retry-after"), 60))
                    if response.status_code == 503:
                        delay = _retry_delay(response.headers.get("retry-after"), 10)
                        self._unavailable_until = monotonic() + delay
                        raise ChatFailure(503, delay, "provider-unavailable")
                    if response.status_code in {400, 401, 402, 403}:
                        raise ChatFailure(503, reason="provider-configuration")
                    if response.status_code != 200:
                        raise ChatFailure(503, reason="provider-unavailable")
                    raw = bytearray()
                    async for part in response.aiter_bytes():
                        if len(raw) + len(part) > _MAX_AUDIO_CHARS + 16_384:
                            raise ChatFailure(502, reason="provider-response")
                        raw.extend(part)
            return _read_audio(raw)
        except (TimeoutError, httpx.TimeoutException):
            raise ChatFailure(504, reason="provider-timeout") from None
        except httpx.HTTPError:
            raise ChatFailure(503, reason="provider-unavailable") from None


def _read_audio(raw: bytearray) -> SpeechAudio:
    try:
        audio, = [part for step in json.loads(raw)["steps"] if step["type"] == "model_output"
                  for part in step["content"] if part["type"] == "audio"]
        encoded = audio["data"]
        if audio["mime_type"] != "audio/wav" or not isinstance(encoded, str) or len(encoded) > _MAX_AUDIO_CHARS:
            raise ValueError
        with wave.open(io.BytesIO(base64.b64decode(encoded, validate=True)), "rb") as wav:
            frames = wav.getnframes()
            if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (_SAMPLE_RATE, 1, 2) or not 0 < frames <= _MAX_FRAMES:
                raise ValueError
            if len(wav.readframes(frames)) != frames * 2:
                raise ValueError
        return SpeechAudio(audio_base64=encoded)
    except (ValueError, TypeError, KeyError, EOFError, wave.Error, RecursionError):
        raise ChatFailure(502, reason="provider-response") from None


@dataclass(frozen=True)
class _Narration:
    owner: str
    turn: str
    conversation: str | None
    expires: float
    text: str
    language: QueryLanguage


class AssistantSpeech:
    def __init__(self, knowledge: KnowledgeService, provider: GeminiSpeech | None = None):
        self._knowledge = knowledge
        self._provider = provider
        self._narrations: dict[str, _Narration] = {}
        self._gate = _Gate(Limits(concurrency=1, user_minute=2, global_minute=4, global_day=24))

    @classmethod
    def configure(cls, settings: Settings, knowledge: KnowledgeService):
        key, model = settings.gemini_api_key.get_secret_value(), settings.gemini_tts_model.strip()
        return cls(knowledge, GeminiSpeech(key, model) if settings.assistant_enabled and model in SPEECH_MODELS
                   and usable_gemini_key(key) else None)

    async def close(self) -> None:
        if self._provider is not None:
            await self._provider.close()
        self._narrations.clear()

    def register(self, uid: str, body: ChatRequest, answer: ChatAnswer) -> ChatAnswer:
        if body.save_only:
            return answer
        text = _answer_text(answer)
        if body.conversation_id:
            existing = self._active_handle(uid, body.conversation_id, body.client_request_id)
            if existing:
                return answer.model_copy(update={"narration_id": existing})
        if len(self._narrations) >= 128:
            del self._narrations[next(iter(self._narrations))]
        handle = str(uuid4())
        self._narrations[handle] = _Narration(uid, body.client_request_id, body.conversation_id,
                                               monotonic() + 86_400, text, answer.language)
        return answer.model_copy(update={"narration_id": handle})

    def restore(self, uid: str, conversation: str, turn: str, answer: ChatAnswer) -> ChatAnswer:
        handle = self._active_handle(uid, conversation, turn) if self._provider else None
        return answer.model_copy(update={"narration_id": handle}) if handle else answer

    def _active_handle(self, uid: str, conversation: str, turn: str) -> str | None:
        now = monotonic()
        for handle, narration in self._narrations.items():
            if (narration.expires > now and narration.owner == uid and narration.conversation == conversation
                    and narration.turn == turn):
                return handle
        return None

    def forget(self, uid: str, conversation: str) -> None:
        for handle, narration in tuple(self._narrations.items()):
            if narration.owner == uid and narration.conversation == conversation:
                del self._narrations[handle]

    async def generate(self, uid: str, request: SpeechRequest, owner=None) -> SpeechAudio:
        if self._provider is None:
            raise ChatFailure(503, reason="provider-configuration")
        if request.narration_id:
            narration = self._narrations.get(request.narration_id)
            if narration is None or narration.owner != uid or narration.expires <= monotonic():
                raise ChatFailure(404)
        else:
            if owner is None:
                raise ChatFailure(404)
            from .history import FirestoreHistory, HistoryError
            try:
                page = await FirestoreHistory(owner).read(request.conversation_id)
            except HistoryError as error:
                if error.status == 503:
                    raise ChatFailure(503, reason="history-unavailable") from None
                raise ChatFailure(404) from None
            except Exception:
                raise ChatFailure(404) from None
            turn = next((item for item in page.turns if item.id == request.turn_id), None)
            if turn is None:
                raise ChatFailure(404)
            text = _answer_text(turn.answer, review_required=bool(self._knowledge.review_citations(turn.answer.citations)))
            narration = _Narration(uid, turn.id, request.conversation_id, monotonic() + 60, text, turn.answer.language)
        if not narration.text:
            raise ChatFailure(422, reason="speech-content-limit")
        self._provider.check_available()
        self._gate.check_provider_quota(monotonic())
        request_key = request.narration_id or f"{request.conversation_id}:{request.turn_id}"
        try:
            with self._gate.request(uid, request_key, deduplicate=False), self._gate.generation():
                return await self._provider.generate(narration.text, narration.language)
        except ProviderFailure as error:
            raise ChatFailure(429, error.retry_after, "provider-quota") from None


def _answer_text(answer: ChatAnswer, *, review_required: bool = False) -> str:
    language = answer.language if answer.language in _SAFETY_WARNINGS else "en"
    warnings = _SAFETY_WARNINGS[language]
    response_hazards = list(dict.fromkeys((*answer.safety, *(hazard for claim in answer.claims for hazard in claim.safety))))
    # AssistantAnswer suppresses this separate warning when it is already
    # expressed in a fertilizer-only safety response message.
    suppress_fertilizer_warning = answer.status == "safety" and response_hazards == ["fertilizer_dosage"]
    included_hazards = set()
    values = []
    for claim in answer.claims:
        values.append(claim.text)
        values.extend(claim.limitations)
        for hazard in claim.safety:
            if hazard in warnings and hazard not in included_hazards and not (suppress_fertilizer_warning and hazard == "fertilizer_dosage"):
                values.append(warnings[hazard])
                included_hazards.add(hazard)
    if answer.message:
        values.append(answer.message)
    used_citations = {identifier for claim in answer.claims for identifier in claim.citation_ids}
    for citation in answer.citations:
        if citation.citation_id in used_citations:
            values.extend(citation.limitations)
    if review_required or any(citation.review_required for citation in answer.citations):
        values.append("कुछ संदर्भों की फिर से जाँच ज़रूरी है। इस मार्गदर्शन पर अमल करने से पहले स्रोत देखें।"
                      if language == "hi" else
                      "Some references need a fresh check. See Sources before relying on this guidance.")
    if answer.missing_inputs:
        labels = _INPUT_LABELS["hi" if language == "hi" else "en"]
        values.append(labels["missing"] + ": " + ", ".join(labels[field] for field in answer.missing_inputs))
    weather_modeled = any(
        result.operation.startswith("weather.") and result.status in {"available", "stale"}
        for result in answer.tool_results
    )
    for result in answer.tool_results:
        values.append(result.title)
        if result.public_place and result.public_place not in result.title:
            values.append(result.public_place)
        if result.status in {"missing_inputs", "ambiguous"}:
            values.append("और जानकारी चाहिए।" if language == "hi" else "More information is needed.")
        elif result.status in {"blocked", "unavailable", "no_data"}:
            values.append("उपयोग करने योग्य नतीजा उपलब्ध नहीं है।" if language == "hi" else "No usable result is available.")
        if result.summary:
            values.append(result.summary)
        if result.observed_at:
            label = "अवलोकन की तारीख" if language == "hi" else "Report date"
            values.append(_spoken_dates(f"{label}: {result.observed_at.isoformat()}", language, result.timezone))
        if result.valid_until:
            label = "इस समय तक मान्य" if language == "hi" else "Valid until"
            values.append(_spoken_dates(f"{label}: {result.valid_until.isoformat()}", language, result.timezone))
        if result.status == "stale":
            values.append("यह पुरानी रिपोर्ट है।" if language == "hi" else "This is an earlier report.")
        values.extend(_spoken_dates(f"{fact.label}: {fact.value}{' ' + fact.unit if fact.unit else ''}",
                                     language, result.timezone) for fact in result.facts if fact.value)
        if result.operation == "market.latest_prices" and any(
            fact.label in {"Reported modal price", "दर्ज प्रचलित भाव"} and fact.value and not fact.unit
            for fact in result.facts
        ):
            values.append("भाव की इकाई सत्यापित नहीं है, इसलिए इसकी तुलना या इकाई बदलना संभव नहीं है।"
                          if language == "hi" else
                          "The price unit is unverified, so the report cannot support price comparisons or conversions.")
        if result.operation == "weather.field_operation" and any(
            fact.label in {"Activity", "गतिविधि"} and fact.value == "irrigation" for fact in result.facts
        ):
            values.append({
                "en": "This is a weather check. Whether the crop needs irrigation depends on root-zone moisture, crop stage and drainage. Check the field before deciding.",
                "hi": "यह मौसम का आकलन है। सिंचाई की जरूरत जड़ों के पास की नमी, फसल की अवस्था और जल निकास पर निर्भर है। फैसला करने से पहले खेत की जाँच करें।",
                "hinglish": "Yeh mausam ki jaanch hai. Sinchai ki zaroorat jadon ke paas ki nami, fasal ki avastha aur paani ki nikasi par nirbhar hai. Faisle se pehle khet dekhein.",
            }[language])
        values.extend(result.limitations)
    if weather_modeled:
        values.append(_MODELED_WEATHER_CAUTION["hi" if language == "hi" else "en"])
    for hazard in response_hazards:
        if hazard in warnings and hazard not in included_hazards and not (
            suppress_fertilizer_warning and hazard == "fertilizer_dosage"
        ):
            values.append(warnings[hazard])
            included_hazards.add(hazard)
    parts = (" ".join(_spoken_dates(_NON_SPOKEN.sub("", item), language).split()) for item in values)
    clean = "\n".join(dict.fromkeys(part for part in parts if part))
    return clean if clean and len(clean) <= _MAX_TEXT_CHARS else ""
