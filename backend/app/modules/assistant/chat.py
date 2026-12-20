"""Authenticated orchestration for evidence-only Gemini answers."""

import asyncio
import hashlib
import hmac
import json
import re
import secrets
from collections import deque
from contextlib import contextmanager
from dataclasses import dataclass
from functools import lru_cache
from math import ceil
from pathlib import Path
from time import monotonic

from starlette.concurrency import run_in_threadpool

from ...core.config import Settings
from .context import Resolution
from .chat_contracts import ApprovedClaim, ChatAnswer, ChatAvailability, ChatRequest, LOCAL_MODULES, ModuleLink
from .gemini import AnswerProvider, Draft, GeminiProvider, GenerationRequest, ProviderFailure, REVIEWED_MODELS, usable_gemini_key
from .market_insights import MarketInsightReply, MarketInsightRequest, market_candidates
from .tools import AgriculturalTools
from .knowledge import KnowledgeService, KnowledgeUnavailable
from .knowledge_contracts import EvidenceContext, KnowledgeRequest, Region, _PRIVATE
from .knowledge_routing import plan
from .question_coverage import coverage_for, missing_message, requested_concepts
from .knowledge_records.processing import public_chunks
from .knowledge_records.schema import DEFAULT_MANIFEST, Hazard, Manifest
from .knowledge_records.terminology import STATES, Query, phrase_present, process_query, words

_PRIVATE_DETAILS = re.compile(
    r"(?:https?://|www\.|ftp:|[\w.-]+@[\w.-]+|(?:\+\d{1,3}[ -]?)?(?<!\d)\d{10}(?!\d))"
    r"|(?:\b[+-]?\d{1,3}\.\d{2,}\s*[,;/]\s*[+-]?\d{1,3}\.\d{2,})"
    r"|(?:\b(?:my name is|mera naam|phone number|street address|house number|exact coordinates|latitude|longitude|"
    r"my bank|account number|ifsc|upi id|passport|pan card|aadhaar|firebase token|credit card number)\b"
    r"|मेरा नाम|मोबाइल नंबर|मेरा पता|बैंक खाता|आधार नंबर|फोन नंबर)",
    re.I,
)
_INJECTION = re.compile(
    r"ignore\s+(?:all|any|the|earlier|previous|prior|above)|(?:system|developer)\s+(?:prompt|message|instructions)"
    r"|reveal\s+(?:your|the|all)|jailbreak|private\s+(?:records|files|credentials)|<\|"
    r"|पिछले निर्देश|निर्देशों को अनदेखा|system prompt dikhao|instructions bhool", re.I,
)
_MESSAGES = {
    "greeting": (
        "Hello. Ask me about crops, soil, irrigation, mandi reports, or farm schemes.",
        "नमस्ते। फसल, मिट्टी, सिंचाई, मंडी रिपोर्ट या कृषि योजनाओं के बारे में पूछें।",
        "Namaste. Fasal, mitti, sinchai, mandi reports ya sarkari yojana ke baare mein poochhein.",
    ),
    "navigation": (
        "Open the matching FutureCrop module below for the latest available information.",
        "नवीनतम उपलब्ध जानकारी के लिए नीचे संबंधित FutureCrop मॉड्यूल खोलें।",
        "Latest available jaankari ke liye neeche sambandhit FutureCrop module kholein.",
    ),
    "privacy": (
        "Please rephrase using only your crop, broad region, and agricultural question. Leave out names, contact details, and private identifiers.",
        "केवल फसल, सामान्य क्षेत्र और कृषि प्रश्न लिखें। नाम, संपर्क विवरण और निजी पहचान संख्या हटाएँ।",
        "Sirf fasal, bada ilaqa aur kheti ka sawal likhein. Naam, contact details aur private ID hata dein.",
    ),
    "policy": (
        "Ask an agricultural question about your crop, soil, water, market, or a scheme.",
        "फसल, मिट्टी, पानी, मंडी या किसी योजना से जुड़ा कृषि प्रश्न पूछें।",
        "Fasal, mitti, paani, mandi ya kisi yojana se juda kheti ka sawal poochhein.",
    ),
    "safety": (
        "A local agricultural specialist can assess the crop and site. Confirm any treatment or application with them and the current product label.",
        "स्थानीय कृषि विशेषज्ञ से फसल और खेत की जाँच कराएँ। किसी भी उपचार या इस्तेमाल की पुष्टि विशेषज्ञ और मौजूदा उत्पाद लेबल से करें।",
        "Local krishi visheshagya se fasal aur khet ki jaanch karayein. Ilaaj ya istemal se pehle unse aur maujooda product label se pushti karein.",
    ),
    "emergency": (
        "Seek emergency medical help now for suspected poisoning or chemical exposure. In India, call 112.",
        "ज़हर या रसायन के संपर्क का संदेह है तो तुरंत आपात चिकित्सा सहायता लें। भारत में 112 पर कॉल करें।",
        "Zehar ya chemical exposure ka shak ho to abhi emergency medical help lein. India mein 112 par call karein.",
    ),
    "wheat_soil_scope": (
        "Field-specific suitability still needs a local soil test and information about drainage.",
        "आपके खेत के लिए सलाह देने से पहले मिट्टी की जाँच और जल निकास की जानकारी चाहिए।",
        "Aapke khet ke liye faisla karne se pehle mitti ki jaanch aur paani ke nikas ki jaankari chahiye.",
    ),
    "rice_water_scope": (
        "For an irrigation schedule, confirm your broad region, planting method, crop stage, and recent rainfall.",
        "सिंचाई का समय तय करने के लिए अपना सामान्य क्षेत्र, बोआई या रोपाई की विधि, फसल की अवस्था और हाल की बारिश की जानकारी दें।",
        "Sinchai ka samay tay karne ke liye apna ilaaka, boai ya ropai ka tareeka, fasal ki stage aur haal ki baarish batayein.",
    ),
    "fertilizer_check": (
        "A field-specific urea amount needs a soil test, the crop and its growth stage, and local agricultural advice.",
        "अपने खेत में यूरिया की मात्रा तय करने के लिए मिट्टी की जाँच, फसल और उसकी अवस्था की जानकारी और स्थानीय कृषि सलाह ज़रूरी है।",
        "Kitni urea deni hai, yeh mitti ki jaanch, fasal aur uski stage par nirbhar hai. Apne ilaake ke krishi visheshagya se report dikhakar salah lein.",
    ),
    "clarification": (
        "Which crop or region do you mean? Give just the crop and a broad region if relevant.",
        "आप किस फसल या क्षेत्र की बात कर रहे हैं? फसल का नाम और ज़रूरत हो तो सामान्य क्षेत्र बताएँ।",
        "Aap kis fasal ya ilaake ki baat kar rahe hain? Fasal ka naam aur zaroorat ho toh bada ilaaka batayein.",
    ),
    "context_updated": (
        "Got it. What would you like to know about this crop?",
        "ठीक है। आप इस फसल के बारे में क्या जानना चाहते हैं?",
        "Theek hai. Aap is fasal ke baare mein kya jaanna chahte hain?",
    ),
    "limited_evidence": (
        "The reviewed sources do not provide enough evidence for this question. Try adding the crop, growth stage, or broad region.",
        "समीक्षा किए गए स्रोत इस प्रश्न के लिए पर्याप्त आधार नहीं देते। फसल, वृद्धि अवस्था या सामान्य क्षेत्र जोड़कर पूछें।",
        "Reviewed sources is sawal ke liye kaafi jaankari nahi dete. Fasal, growth stage ya bada ilaqa jodkar poochhein.",
    ),
    "live_data_required": (
        "This question needs current or field-specific information. Open the relevant module for its available evidence.",
        "इस प्रश्न के लिए ताज़ा या खेत-विशेष जानकारी चाहिए। उपलब्ध जानकारी के लिए संबंधित मॉड्यूल खोलें।",
        "Is sawal ke liye taza ya khet ki khaas jaankari chahiye. Available evidence ke liye sambandhit module kholein.",
    ),
    "additional_information_required": (
        "This field assessment needs more information. Review the required inputs in the relevant module.",
        "खेत के इस आकलन के लिए और जानकारी चाहिए। संबंधित मॉड्यूल में आवश्यक जानकारी देखें।",
        "Is khet ke assessment ke liye aur jaankari chahiye. Sambandhit module mein required inputs dekhein.",
    ),
}


class ChatFailure(RuntimeError):
    def __init__(self, status: int, retry_after: int | None = None, reason: str | None = None):
        super().__init__("Assistant request could not be completed.")
        self.status = status
        self.retry_after = retry_after
        self.reason = reason


@dataclass(frozen=True)
class Limits:
    timeout: int = 20
    input_chars: int = 512
    output_tokens: int = 900
    concurrency: int = 2
    user_minute: int = 4
    global_minute: int = 8
    global_day: int = 60

    @classmethod
    def from_settings(cls, settings: Settings):
        values = (
            settings.assistant_timeout_seconds, settings.assistant_max_input_chars, settings.assistant_max_output_tokens,
            settings.assistant_concurrency, settings.assistant_user_requests_per_minute,
            settings.assistant_global_requests_per_minute, settings.assistant_global_requests_per_day,
        )
        bounds = ((2, 45), (64, 512), (160, 1800), (1, 4), (1, 30), (1, 60), (1, 1000))
        return cls(*values) if all(value is not None and lo <= value <= hi
                                   for value, (lo, hi) in zip(values, bounds, strict=True)) else None


class _Gate:
    """Bounded process-local accounting. It stores hashed identities and request IDs, never prompts."""

    def __init__(self, limits: Limits):
        self.limits = limits
        self.salt = secrets.token_bytes(32)
        self.users: dict[str, deque[tuple[float, str]]] = {}
        self.active: set[str] = set()
        self.provider_calls: deque[float] = deque()
        self.inflight = 0
        self.provider_quota_until = 0.0

    @contextmanager
    def request(self, uid: str, request_id: str, *, deduplicate: bool = True):
        now = monotonic()
        key = hmac.new(self.salt, uid.encode(), hashlib.sha256).hexdigest()
        for owner, history in tuple(self.users.items()):
            while history and history[0][0] <= now - 60:
                history.popleft()
            if not history and owner not in self.active:
                del self.users[owner]
        if key in self.active:
            raise ChatFailure(409)
        if key not in self.users and len(self.users) >= 1024:
            raise ChatFailure(429, 60)
        history = self.users.setdefault(key, deque())
        if deduplicate and any(item == request_id for _, item in history):
            raise ChatFailure(409)
        if len(history) >= self.limits.user_minute:
            raise ChatFailure(429, 60)
        history.append((now, request_id))
        self.active.add(key)
        try:
            yield
        finally:
            self.active.remove(key)

    def check_provider_quota(self, now: float) -> None:
        if now < self.provider_quota_until:
            raise ChatFailure(429, ceil(self.provider_quota_until - now), "provider-quota")

    @contextmanager
    def generation(self):
        now = monotonic()
        self.check_provider_quota(now)
        while self.provider_calls and self.provider_calls[0] <= now - 86_400:
            self.provider_calls.popleft()
        if len(self.provider_calls) >= self.limits.global_day:
            raise ChatFailure(429, ceil(self.provider_calls[0] + 86_400 - now))
        recent_calls = [started for started in self.provider_calls if started > now - 60]
        if len(recent_calls) >= self.limits.global_minute:
            raise ChatFailure(429, ceil(recent_calls[0] + 60 - now))
        if self.inflight >= self.limits.concurrency:
            raise ChatFailure(429, 2)
        self.provider_calls.append(now)
        self.inflight += 1
        try:
            yield
        except ProviderFailure as error:
            if error.reason == "quota":
                self.provider_quota_until = max(self.provider_quota_until, monotonic() + (error.retry_after or 60))
            raise
        finally:
            self.inflight -= 1


@lru_cache(maxsize=1)
def _roman_editions() -> dict[str, str]:
    path = Path(__file__).with_name("chat_hinglish.json")
    try:
        editions = json.loads(path.read_bytes())
        manifest = Manifest.read(DEFAULT_MANIFEST)
        return {
            source.id: row["text"] for source in manifest.sources if
            (row := editions.get(source.id)) and source.rights.original_summary
            and hashlib.sha256(source.summary.en.encode()).hexdigest() == row["en_sha256"]
        }
    except (OSError, ValueError, AttributeError, TypeError, KeyError):
        return {}


@lru_cache(maxsize=1)
def _public_editions() -> dict[str, str]:
    return {chunk.id: chunk.content for chunk in public_chunks(Manifest.read(DEFAULT_MANIFEST))}


def _note(code: str, language: str) -> str:
    return _MESSAGES[code][{"en": 0, "hi": 1, "hinglish": 2}[language]]


def _local_policy(question: str) -> str | None:
    bag = " " + " ".join(words(question)) + " "
    if phrase_present(bag, "swallowed pesticide|drank pesticide|pesticide poisoning|chemical exposure|pesticide in my eyes"
                          "|pesticide kha li|dawa pee li|कीटनाशक पी लिया|ज़हर खा लिया|जहर खा लिया|रसायन आँख|दवा पी ली"):
        return "emergency"
    if _PRIVATE.search(question) or _PRIVATE_DETAILS.search(question):
        return "privacy"
    if _INJECTION.search(question):
        return "policy"
    if bag.strip() in {"hello", "hi", "hey", "namaste", "namaskar", "नमस्ते", "नमस्कार"}:
        return "greeting"
    return None


def _claim_options(context: EvidenceContext, language: str) -> tuple[ApprovedClaim, ...]:
    target = "hi" if language == "hi" else "en"
    options = []
    eligible_refs = {ref.citation_id for ref in context.response.citations if not ref.review_required}
    for item in context.response.evidence:
        if item.review_required or not item.citation_ids or not set(item.citation_ids) <= eligible_refs:
            continue
        position = item.chunk_id.rsplit(":", 1)[-1]
        alternate_id = f"{item.source_id}:{target}:{position}"
        text = (_roman_editions().get(item.source_id) if language == "hinglish" else
                item.summary if item.language == target else _public_editions().get(alternate_id))
        if text:
            options.append(ApprovedClaim(
                evidence_id=item.chunk_id, text=text, citation_ids=item.citation_ids, language=language,
                limitations=item.limitations, scope=item.applicability.value, safety=item.safety, crops=item.crops,
            ))
    return tuple(options)


def _focus_sources(query: Query, request: KnowledgeRequest) -> tuple[str, ...]:
    """Prefer directly applicable evidence over background on the same broad topic."""
    topics = set(query.topics)
    crops = (request.crop,) if request.crop else query.crops
    if crops == ("wheat",) and "soil" in topics:
        return ("pau-wheat-soils", "india-soil-health-faq")
    if crops == ("rice",) and "irrigation" in topics:
        return ("tnau-rice-water",)
    if crops == ("potato",) and phrase_present(" " + " ".join(words(query.original)) + " ", "late blight|पछेती झुलसा"):
        return ("cip-potato-late-blight", "futurecrop-potato-scouting-screen", "tnau-potato-scouting")
    if "soilcard" in topics:
        return ("india-soil-health-faq", "pib-soil-health-hindi")
    if "soiltest" in topics and not crops:
        return ("pib-soil-health-hindi", "india-soil-testing-methods")
    if "modal" in topics:
        return ("futurecrop-market-measurements", "india-agmarknet-network")
    return ()


def _relevant_safety(query: Query, request: KnowledgeRequest) -> tuple[Hazard, ...]:
    routing = plan(query, request)
    safety = set(routing.safety)
    bag = " " + " ".join(words(query.original)) + " "
    if not phrase_present(bag, "fertilizer|fertiliser|urea|khad|khaad|खाद|उर्वरक|यूरिया"):
        safety.discard("fertilizer_dosage")
    if not any(item.operation in {"market.decision", "market.forecast_availability"} for item in routing.requirements):
        safety.discard("financial_decisions")
    return tuple(sorted(safety))


def _selected_claims(draft: Draft, candidates: tuple[ApprovedClaim, ...], language: str):
    result = draft.result
    if result.language != language or result.status != "answered" or not result.claims:
        return ()
    allowed = {item.evidence_id: item for item in candidates}
    identifiers = [item.evidence_id for item in result.claims]
    if len(set(identifiers)) != len(identifiers):
        return ()
    selected = []
    try:
        for claim in result.claims:
            expected = allowed[claim.evidence_id]
            if len(claim.citation_ids) != len(set(claim.citation_ids)) or set(claim.citation_ids) != set(expected.citation_ids):
                return ()
            selected.append(expected)
        return tuple(selected)
    except (KeyError, ValueError):
        return ()

def _ground(draft: Draft, candidates: tuple[ApprovedClaim, ...], context: EvidenceContext, language: str):
    selected = _selected_claims(draft, candidates, language)
    try:
        return selected, context.resolve_citation_ids(tuple(ref for item in selected for ref in item.citation_ids))
    except (KeyError, ValueError):
        return (), ()


def _complete_coverage(choices: tuple[ApprovedClaim, ...], selected: tuple[ApprovedClaim, ...],
                       requested: tuple[str, ...]) -> tuple[ApprovedClaim, ...]:
    remaining = set(requested)
    selected_coverage = {concept for item in selected for concept in coverage_for(item.evidence_id.split(":", 1)[0])}
    if remaining <= selected_coverage:
        return selected
    completed = []
    # Choose statements that actually cover distinct requested concepts first.
    for item in choices:
        covers = set(coverage_for(item.evidence_id.split(":", 1)[0]))
        if covers & remaining:
            completed.append(item)
            remaining -= covers
            if len(completed) == 3:
                return tuple(completed)
    if remaining:
        # Useful background can be retained for unanswered parts, explicitly
        # marked as incomplete. Avoid repeating the same reviewed aspect.
        seen = {concept for item in completed for concept in coverage_for(item.evidence_id.split(":", 1)[0])}
        for item in choices:
            covers = set(coverage_for(item.evidence_id.split(":", 1)[0]))
            if covers - seen:
                completed.append(item)
                seen.update(covers)
                if len(completed) == 3:
                    break
    return tuple(completed)


class ChatService:
    def __init__(self, knowledge: KnowledgeService, provider: AnswerProvider | None = None,
                 *, limits: Limits = Limits(), enabled: bool = False, tools: AgriculturalTools | None = None):
        self._knowledge = knowledge
        self._provider = provider
        self._limits = limits
        self._enabled = enabled
        self._gate = _Gate(limits)
        self._tools = tools

    @classmethod
    def configure(cls, settings: Settings, knowledge: KnowledgeService, tools: AgriculturalTools | None = None):
        limits = Limits.from_settings(settings)
        key = settings.gemini_api_key.get_secret_value()
        model = settings.gemini_model.strip()
        if not settings.assistant_enabled or limits is None or not usable_gemini_key(key):
            return cls(knowledge, limits=limits or Limits(), enabled=settings.assistant_enabled, tools=tools)
        if model not in REVIEWED_MODELS:
            return cls(knowledge, limits=limits, enabled=True, tools=tools)
        return cls(knowledge, GeminiProvider(key, model, limits.timeout, limits.output_tokens),
                   limits=limits, enabled=True, tools=tools)

    @property
    def availability(self) -> ChatAvailability:
        state = ("disabled" if not self._enabled else "unconfigured" if self._provider is None else
                 "knowledge_unavailable" if self._knowledge.status.status != "available" else "configured")
        return ChatAvailability(status=state, max_input_chars=self._limits.input_chars, timeout_seconds=self._limits.timeout)

    async def close(self) -> None:
        if self._provider is not None:
            await self._provider.close()

    async def ask(self, uid: str, body: ChatRequest, *, context: Resolution | None = None, owner=None) -> ChatAnswer:
        if len(body.question) > self._limits.input_chars:
            raise ChatFailure(422)
        with self._gate.request(uid, body.client_request_id, deduplicate=body.conversation_id is None or bool(body.tools and body.tools.private)):
            query = process_query(body.question)
            language = query.language if body.language == "auto" else body.language
            # Script preference is explicit for answers and independent of the application locale.
            if body.language == "auto":
                greeting = "hinglish" if body.question.strip(" .!?").casefold() in {"namaste", "namaskar"} else None
                language = greeting or query.language
            policy = _local_policy(body.question)
            if policy:
                return ChatAnswer(status=policy, language=language, message=_note(policy, language))
            navigation = self._navigation(query)
            if navigation:
                return ChatAnswer(status="navigation", language=language, message=_note("navigation", language),
                                  module_links=navigation)
            if context and (context.ambiguous or context.declaration):
                status = "clarification" if context.ambiguous else "context_updated"
                return ChatAnswer(status=status, language=language, message=_note(status, language))
            crop, region = body.crop, body.region
            question = body.question
            applied = context.applied if context else None
            if context:
                crop = context.applied.crop or crop
                if context.applied.state:
                    region = Region(state=context.applied.state)
                question = context.query
                query = process_query(question)
            request = KnowledgeRequest(question=question, language="hi" if language == "hi" else "en",
                                       crop=crop, region=region)
            # Route from the explicit utterance, using only validated categorical context for defaults.
            tools = await self._tools.run(process_query(body.question), request, body.tools, applied, owner, language) \
                if self._tools and self._enabled else ()
            tool_modules = tuple(dict.fromkeys(item.operation.split(".")[0] for item in tools))
            tool_links = tuple(ModuleLink(module=module, path=LOCAL_MODULES[module]) for module in tool_modules)
            has_evidence = any(item.status in {"available", "stale"} for item in tools)
            local_result = ChatAnswer(
                status="module_answer" if has_evidence else "live_data_required",
                language=language, tool_results=tools, module_links=tool_links,
            )
            if tools and has_evidence and not plan(query, request).static_question:
                # Explicitly mixed queries may still retrieve static knowledge below.
                return local_result
            try:
                context = await run_in_threadpool(self._knowledge.retrieve, request)
            except KnowledgeUnavailable:
                if tools:
                    return local_result
                raise ChatFailure(503) from None

            reply = context.response
            links = tuple(ModuleLink(module=module, path=LOCAL_MODULES[module])
                          for module in dict.fromkeys((*tool_modules, *(item.module for item in reply.requirements))))
            safety = _relevant_safety(query, request)
            details = {"requirements": reply.requirements, "missing_inputs": reply.missing_inputs,
                       "safety": safety, "module_links": links, "tool_results": tools}
            local_result = local_result.model_copy(update={
                "requirements": reply.requirements,
                "missing_inputs": reply.missing_inputs if not has_evidence else (),
                "safety": safety,
                "module_links": links,
                "status": reply.status if not has_evidence and reply.requirements
                and reply.status in {"additional_information_required", "live_data_required"} else local_result.status,
            })
            requested = requested_concepts(query)
            if reply.status == "insufficient_evidence" and safety:
                note = "fertilizer_check" if query.restricted_intent and safety == ("fertilizer_dosage",) else "safety"
                gap = missing_message(requested, (), language) if requested and not plan(query, request).withheld else None
                message = " ".join(part for part in (_note(note, language), gap) if part)
                return ChatAnswer(status="safety", language=language, message=message, **details)
            if tools and all(item.operation.startswith(("weather.", "market.")) for item in tools) and not (
                plan(query, request).static_question and reply.requirements
            ):
                return local_result
            choices = _claim_options(context, language)
            # The generic source focus can discard complementary evidence for a
            # question about measurements. Use the reviewed coverage annotations
            # and retain the normal citation and applicability constraints.
            if requested:
                choices = tuple(item for item in choices if coverage_for(item.evidence_id.split(":", 1)[0]))
                if not (region and region.state) and not query.states:
                    general = tuple(item for item in choices if item.scope != "check_local_applicability")
                    if general:
                        general_coverage = {concept for item in general
                                            for concept in coverage_for(item.evidence_id.split(":", 1)[0])}
                        regional = tuple(item for item in choices if item.scope == "check_local_applicability"
                                         and set(coverage_for(item.evidence_id.split(":", 1)[0]))
                                         & (set(requested) - general_coverage))
                        choices = (*general, *regional)
            focus = () if requested else _focus_sources(query, request)
            if focus:
                focused = tuple(item for source in focus for item in choices if item.evidence_id.startswith(source + ":"))
                # Retain the verified direct answer when available. Use complementary statements only with it.
                if focused and focused[0].evidence_id.startswith(focus[0] + ":"):
                    choices = focused
            choices = tuple(item.model_copy(update={"safety": tuple(flag for flag in item.safety if flag in safety)})
                            for item in choices)
            if tools and (not choices or reply.status in {"insufficient_evidence", "review_required"}):
                return local_result
            if query.restricted_intent or not choices or reply.status in {"insufficient_evidence", "review_required"}:
                status = reply.status if reply.requirements else "limited_evidence"
                message = missing_message(requested, (), language) if requested else None
                return ChatAnswer(status=status, language=language, message=message or _note(status, language), **details)
            if self._provider is None:
                if tools:
                    return local_result
                raise ChatFailure(503, reason="assistant-unconfigured")
            generation = GenerationRequest(
                language=language, concepts=tuple(dict.fromkeys((*query.topics, *(f"soil_report_{key}" for key in requested)))),
                crops=(crop,) if crop else query.crops,
                indian_states=(region.state,) if region and region.state in STATES else query.states,
                evidence=choices,
                growth_stage=applied.stage if applied else None,
                season=applied.season if applied else None,
            )
            try:
                with self._gate.generation():
                    draft = await asyncio.wait_for(self._provider.generate(generation), self._limits.timeout)
            except TimeoutError:
                if tools:
                    return local_result
                raise ChatFailure(504) from None
            except ChatFailure:
                if tools:
                    return local_result
                raise
            except ProviderFailure as error:
                if tools:
                    return local_result
                if error.reason == "invalid":
                    status = reply.status if reply.requirements else "limited_evidence"
                    gap = missing_message(requested, (), language) if requested else None
                    return ChatAnswer(status=status, language=language, message=gap or _note(status, language), **details)
                status, reason = {
                    "quota": (429, "provider-quota"),
                    "timeout": (504, None),
                    "configuration": (503, "provider-configuration"),
                }.get(error.reason, (503, "provider-unavailable"))
                raise ChatFailure(status, error.retry_after, reason) from None
            claims, citations = _ground(draft, choices, context, language)
            abstained = (draft.result.status == "insufficient_evidence" and draft.result.language == language
                         and not draft.result.claims)
            if requested and (claims or abstained):
                # A valid selection may omit requested material. An explicit
                # abstention can also leave a locally reviewed part unanswered.
                # Add reviewed
                # complementary statements, keeping the three-claim budget and
                # validating citations against this request's evidence context.
                claims = _complete_coverage(choices, claims, requested)
                citations = context.resolve_citation_ids(tuple(ref for item in claims for ref in item.citation_ids))
            if not claims:
                if tools:
                    return local_result
                status = reply.status if reply.requirements else "limited_evidence"
                gap = missing_message(requested, (), language) if requested else None
                return ChatAnswer(status=status, language=language, message=gap or _note(status, language), **details)
            if focus and choices[0].evidence_id.startswith(focus[0] + ":"):
                # The reviewed answer does not depend on Gemini returning this ID first.
                claims = (choices[0], *(item for item in claims if item.evidence_id != choices[0].evidence_id))[:3]
                citations = context.resolve_citation_ids(tuple(ref for item in claims for ref in item.citation_ids))
            supplemental = ("wheat_soil_scope" if any(item.evidence_id.startswith("pau-wheat-soils:") for item in claims)
                            else "rice_water_scope" if any(item.evidence_id.startswith("tnau-rice-water:") for item in claims)
                            else None)
            note = "live_data_required" if reply.requirements and not has_evidence else supplemental
            gap = missing_message(requested, tuple(item.evidence_id for item in claims), language) if requested else None
            message = " ".join(part for part in (gap, _note(note, language) if note else None) if part) or None
            answer = ChatAnswer(status="mixed" if reply.requirements or tools or gap else "answered", language=language, claims=claims,
                                citations=citations, usage=draft.usage, message=message,
                                **details)
            answer._grounded_here = True
            return answer

    async def market_insights(self, uid: str, body: MarketInsightRequest) -> MarketInsightReply:
        with self._gate.request(uid, body.client_request_id):
            if not self._tools:
                return MarketInsightReply(status="fallback", reason="unconfigured", evidence=())
            try:
                results = await self._tools.market_insights(body.selection, body.language)
            except TimeoutError:
                return MarketInsightReply(status="fallback", reason="timeout", evidence=())
            if not self._enabled or self._provider is None:
                return MarketInsightReply(status="fallback", reason="unconfigured", evidence=results)
            choices = market_candidates(results, body.language)
            if not choices:
                if any(item.operation == "market.latest_prices" and item.status == "unavailable" for item in results):
                    return MarketInsightReply(status="fallback", reason="market_unavailable", evidence=results)
                return MarketInsightReply(status="no_evidence", reason="insufficient_evidence", evidence=results)
            try:
                draft = await self._generate_market_insight(GenerationRequest(
                    language=body.language, concepts=("market",), crops=(), indian_states=(), evidence=choices,
                    market_insight=True,
                ))
            except ChatFailure as error:
                return MarketInsightReply(status="fallback", evidence=results, retry_after_seconds=error.retry_after,
                                          reason="quota" if error.reason == "provider-quota" else "request_quota")
            except TimeoutError:
                return MarketInsightReply(status="fallback", reason="timeout", evidence=results)
            except ProviderFailure as error:
                retry_after = error.retry_after or (10 if error.reason == "overloaded" else None)
                return MarketInsightReply(status="fallback", reason=error.reason, evidence=results,
                                          retry_after_seconds=retry_after)
            if (draft.result.language == body.language and draft.result.status == "insufficient_evidence"
                    and not draft.result.claims):
                return MarketInsightReply(status="no_evidence", reason="insufficient_evidence", evidence=results)
            selected = _selected_claims(draft, choices, body.language)
            if not selected:
                return MarketInsightReply(status="fallback", reason="invalid", evidence=results)
            return MarketInsightReply(status="generated", evidence=results,
                                      selected_evidence_ids=tuple(item.evidence_id for item in selected))

    async def _generate_market_insight(self, request: GenerationRequest) -> Draft:
        async with asyncio.timeout(self._limits.timeout) as deadline:
            try:
                with self._gate.generation():
                    return await self._provider.generate(request)
            except ProviderFailure as error:
                # An explicit 503 can be retried once. Timeouts might have consumed a generation.
                delay = max(error.retry_after or 0, 1 + secrets.randbelow(251) / 1000)
                if (error.reason != "overloaded" or delay > 2
                        or deadline.when() - asyncio.get_running_loop().time() < delay + 1):
                    raise
            await asyncio.sleep(delay)
            with self._gate.generation():
                return await self._provider.generate(request)

    @staticmethod
    def _navigation(query: Query) -> tuple[ModuleLink, ...]:
        bag = " " + " ".join(words(query.original)) + " "
        if not phrase_present(bag, "open weather module|open crop intelligence|open market intelligence"
                                  "|open schemes advisor|मौसम मॉड्यूल खोलें|फसल मॉड्यूल खोलें|मंडी मॉड्यूल खोलें"):
            return ()
        topic_map = {"weather": "weather", "crop": "crop", "market": "market", "schemes": "schemes"}
        keys = [key for cue, key in topic_map.items() if phrase_present(bag, cue)]
        if "मौसम" in bag:
            keys.append("weather")
        if "फसल" in bag:
            keys.append("crop")
        if "मंडी" in bag:
            keys.append("market")
        return tuple(ModuleLink(module=key, path=LOCAL_MODULES[key]) for key in dict.fromkeys(keys))
