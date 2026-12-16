"""On-demand speech for server-selected public answers. No client-supplied transcript."""

import asyncio
import base64
import io
import json
import re
import wave
from dataclasses import dataclass
from time import monotonic
from typing import Literal
from uuid import uuid4

import httpx
from pydantic import Field

from ...core.config import Settings
from .chat import ChatFailure, Limits, _Gate
from .chat_contracts import UUID4_PATTERN, ChatAnswer, ChatRequest
from .gemini import GEMINI_ORIGIN, ProviderFailure, usable_gemini_key
from .knowledge import KnowledgeService
from .knowledge_records.schema import Contract
from .knowledge_records.terminology import QueryLanguage

SPEECH_MODELS = frozenset({"gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"})
_TIMEOUT = 25
_MAX_TEXT_CHARS = 850
_SAMPLE_RATE = 24_000
_MAX_FRAMES = 60 * _SAMPLE_RATE
_MAX_AUDIO_CHARS = 4 * ((_MAX_FRAMES * 2 + 1024 + 2) // 3)
_STYLE = {
    "en": "Read in clear, natural Indian English.",
    "hi": "Read in clear, natural Hindi for listeners in India.",
    "hinglish": "Read in natural conversational Hinglish. Pronounce Roman Hindi as Hindi and English terms in Indian English.",
}
_NON_SPOKEN = re.compile(
    r"(?:https?://|www\.)[^\s<>]+|\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}[^\s<>]*|\bsrc-[a-f\d]{24}\b", re.I,
)


class SpeechRequest(Contract):
    narration_id: str = Field(pattern=UUID4_PATTERN)
    privacy_acknowledged: Literal[True]


class SpeechAudio(Contract):
    audio_base64: str = Field(max_length=_MAX_AUDIO_CHARS)


class GeminiSpeech:
    def __init__(self, key: str, model: str, transport: httpx.AsyncBaseTransport | None = None):
        self._model = model
        self._client = httpx.AsyncClient(
            base_url=GEMINI_ORIGIN, headers={"x-goog-api-key": key}, follow_redirects=False, trust_env=False,
            timeout=httpx.Timeout(_TIMEOUT, connect=5), limits=httpx.Limits(max_connections=1, max_keepalive_connections=1),
            transport=transport,
        )

    async def close(self) -> None:
        await self._client.aclose()

    async def generate(self, text: str, language: QueryLanguage) -> SpeechAudio:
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
                        wait = response.headers.get("retry-after", "")
                        delay = max(1, min(86_400, int(wait))) if re.fullmatch(r"[0-9]{1,6}", wait) else 60
                        raise ProviderFailure("quota", delay)
                    if response.status_code != 200:
                        raise ChatFailure(503)
                    raw = bytearray()
                    async for part in response.aiter_bytes():
                        if len(raw) + len(part) > _MAX_AUDIO_CHARS + 16_384:
                            raise ChatFailure(502)
                        raw.extend(part)
            return _read_audio(raw)
        except (TimeoutError, httpx.TimeoutException):
            raise ChatFailure(504) from None
        except httpx.HTTPError:
            raise ChatFailure(503) from None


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
        raise ChatFailure(502) from None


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
        # Tool output and farm/conversation context may contain personalized details. Grounded claims
        # and the Assistant's fixed note are the only text inputs. Use local speech for safety callouts.
        if (self._provider is None or body.use_farm_context or body.tools is not None or answer.tool_results or
                answer.status != "answered" or not answer.claims or not answer.citations or answer.safety or
                any(claim.safety for claim in answer.claims) or self._knowledge.review_citations(answer.citations) or
                (answer.context and (answer.context.farm != "off" or
                 any(origin != "current" for origin in answer.context.provenance.values())))):
            return answer
        existing = self.restore(uid, body.conversation_id, body.client_request_id, answer) if body.conversation_id else answer
        if existing.narration_id or body.save_only or not answer._grounded_here:
            return existing
        paragraphs = [claim.text for claim in answer.claims] + ([answer.message] if answer.message else [])
        text = "\n".join(dict.fromkeys(" ".join(_NON_SPOKEN.sub("", item).split()) for item in paragraphs)).strip()
        if not text or len(text) > _MAX_TEXT_CHARS:
            return answer
        if len(self._narrations) >= 128:
            del self._narrations[next(iter(self._narrations))]
        handle = str(uuid4())
        self._narrations[handle] = _Narration(uid, body.client_request_id, body.conversation_id,
                                               monotonic() + 1800, text, answer.language)
        return answer.model_copy(update={"narration_id": handle})

    def restore(self, uid: str, conversation: str, turn: str, answer: ChatAnswer) -> ChatAnswer:
        now = monotonic()
        for handle, narration in self._narrations.items():
            if (narration.expires > now and narration.owner == uid and narration.conversation == conversation
                    and narration.turn == turn and not self._knowledge.review_citations(answer.citations)):
                return answer.model_copy(update={"narration_id": handle})
        return answer

    def forget(self, uid: str, conversation: str) -> None:
        for handle, narration in tuple(self._narrations.items()):
            if narration.owner == uid and narration.conversation == conversation:
                del self._narrations[handle]

    async def generate(self, uid: str, handle: str) -> SpeechAudio:
        narration = self._narrations.get(handle)
        if self._provider is None or narration is None or narration.owner != uid or narration.expires <= monotonic():
            raise ChatFailure(404)
        try:
            with self._gate.request(uid, handle, deduplicate=False), self._gate.generation():
                return await self._provider.generate(narration.text, narration.language)
        except ProviderFailure as error:
            raise ChatFailure(429, error.retry_after) from None
