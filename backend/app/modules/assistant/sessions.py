"""Coordinate the chat engine, optional profile projections and private history."""

import hmac
from asyncio import CancelledError, create_task, shield
from collections import OrderedDict
from contextlib import suppress
from dataclasses import dataclass
from hashlib import sha256
from secrets import token_bytes
from time import monotonic

from fastapi import HTTPException

from ...core.firestore import FirestoreOwner
from ..profiles.storage import ProfileStorage
from .chat import ChatFailure, ChatService, _local_policy
from .chat_contracts import ChatAnswer, ChatRequest
from .context import AgriculturalContext, Resolution, resolve
from .history import FirestoreHistory, HistoryError, MAX_TURN_BYTES, StoredTurn, utcnow

_TEMPORARY_SECONDS = 30 * 60
_SAVE_RETRY_SECONDS = 5 * 60
_CROPS_HI = {"wheat": "गेहूँ", "rice": "धान", "maize": "मक्का", "mustard": "सरसों",
             "potato": "आलू", "cotton": "कपास", "sugarcane": "गन्ना"}
_TOPICS = {
    "soil": ("Soil", "मिट्टी"), "soil_card": ("Soil Health Card", "मृदा स्वास्थ्य कार्ड"), "irrigation": ("Irrigation", "सिंचाई"), "sowing": ("Sowing", "बोआई"),
    "harvest": ("Harvest", "कटाई"), "late_blight": ("Late blight", "पछेती झुलसा"),
    "crop_health": ("Crop health", "फसल स्वास्थ्य"), "market": ("Mandi reports", "मंडी रिपोर्ट"),
    "schemes": ("Farm schemes", "कृषि योजनाएँ"), "weather": ("Farm weather", "खेत का मौसम"),
}
_UNSAVED_OUTCOMES = frozenset({"privacy", "emergency", "policy"})


def _title(answer: ChatAnswer, context: AgriculturalContext) -> str:
    hindi = answer.language == "hi"
    crop = (_CROPS_HI[context.crop] if hindi else context.crop.title()) if context.crop else None
    topic = _TOPICS[context.topic][int(hindi)] if context.topic else None
    return " · ".join(word for word in (crop, topic) if word) or ("कृषि प्रश्न" if hindi else "Farming question")


def _remembered_context(context: Resolution, answer: ChatAnswer) -> AgriculturalContext:
    weather = [item for item in answer.tool_results if item.operation.startswith("weather.")]
    if not weather:
        return context.remembered
    place = next((item.public_place for item in weather if item.public_place), None)
    return context.remembered.model_copy(update={"weather_place": place, "topic": "weather"})


async def _farm(owner: FirestoreOwner) -> AgriculturalContext:
    store = ProfileStorage(owner.firebase, owner.uid, owner.request_id)
    farm = await store.read_fields(("current_crops", "state", "growing_season", "soil_type", "irrigation_method"), farm=True)
    farmer_state = (await store.read_fields(("state",))).get("state") if not farm.get("state") else None
    return AgriculturalContext.from_profile(farm, farmer_state)


@dataclass(frozen=True)
class SaveRetry:
    turn: StoredTurn
    context: AgriculturalContext
    expires_at: float


class ChatSessions:
    def __init__(self):
        self._salt = token_bytes(32)
        self._temporary: OrderedDict[tuple[str, str], tuple[float, AgriculturalContext]] = OrderedDict()
        self._unsaved: OrderedDict[tuple[str, str, str], SaveRetry] = OrderedDict()
        self._cleanup = set()

    def _owner_key(self, uid: str) -> str:
        return hmac.new(self._salt, uid.encode(), sha256).hexdigest()

    def _prune(self, now: float) -> None:
        for key, (expires, _) in tuple(self._temporary.items()):
            if expires <= now:
                self._temporary.pop(key, None)
        for key, entry in tuple(self._unsaved.items()):
            if entry.expires_at <= now:
                self._unsaved.pop(key, None)

    def forget(self, uid: str, conversation: str) -> None:
        owner = self._owner_key(uid)
        for key in tuple(self._unsaved):
            if key[:2] == (owner, conversation):
                self._unsaved.pop(key, None)

    async def close(self) -> None:
        for task in tuple(self._cleanup):
            task.cancel()
            with suppress(CancelledError):
                await task
        self._temporary.clear()
        self._unsaved.clear()

    async def _resolve(self, body: ChatRequest, previous: AgriculturalContext, owner: FirestoreOwner | None) -> Resolution:
        crop = body.crop
        region = body.region.state if body.region else None
        foreign = bool(body.region and body.region.country != "IN")
        base = resolve(body.question, crop, region, previous, None, foreign_region=foreign)
        if not body.use_farm_context:
            return base
        if base.applied.topic not in {"soil", "irrigation", "sowing", "harvest", "crop_health", "late_blight"}:
            return base
        farm = None
        if owner is not None:
            try:
                farm = await _farm(owner)
            except HTTPException:
                pass
        return resolve(body.question, crop, region, previous, farm, farm_unavailable=farm is None, foreign_region=foreign)

    async def ask(self, assistant: ChatService, uid: str, body: ChatRequest, owner: FirestoreOwner | None) -> ChatAnswer:
        if len(body.question) > assistant.availability.max_input_chars:
            raise ChatFailure(422)
        if not (body.temporary_id or body.conversation_id or body.use_farm_context):
            return await assistant.ask(uid, body, owner=owner)
        now = monotonic()
        self._prune(now)
        key = self._owner_key(uid)
        if body.conversation_id:
            if owner is None:
                raise ChatFailure(503, reason="history-unavailable")
            return await self._saved(assistant, FirestoreHistory(owner), key, uid, body, owner)

        if _local_policy(body.question) in _UNSAVED_OUTCOMES:
            return await assistant.ask(uid, body, owner=owner)
        session_key = (key, body.temporary_id)
        previous = self._temporary.get(session_key, (0, AgriculturalContext()))[1] if body.temporary_id else AgriculturalContext()
        context = await self._resolve(body, previous, owner)
        result = await assistant.ask(uid, body, context=context, owner=owner)
        if body.temporary_id and result.status not in {"clarification", "navigation", "greeting"}:
            self._temporary[session_key] = (monotonic() + _TEMPORARY_SECONDS, _remembered_context(context, result))
            self._temporary.move_to_end(session_key)
            if len(self._temporary) > 256:
                self._temporary.popitem(last=False)
        return result.model_copy(update={"context": context.applied})

    async def _saved(self, assistant, history, owner_key, uid, body, owner) -> ChatAnswer:
        conversation = body.conversation_id
        request_id = body.client_request_id
        cache_key = (owner_key, conversation, request_id)
        excluded = {"save_only"} if body.tools is not None else {"save_only", "tools"}
        fingerprint = sha256(body.model_dump_json(exclude=excluded).encode()).hexdigest()
        if _local_policy(body.question) in _UNSAVED_OUTCOMES:
            await history.read(conversation)
            reply = await assistant.ask(uid, body)
            return reply.model_copy(update={"persistence": "not_saved"})
        if body.tools and body.tools.private:
            record = await history.read(conversation)
            if body.save_only:
                raise HistoryError(409)
            context = await self._resolve(body, record.context, owner)
            reply = await assistant.ask(uid, body, context=context, owner=owner)
            return reply.model_copy(update={"persistence": "not_saved", "context": context.applied})
        retry = self._unsaved.get(cache_key)
        if retry:
            if retry.turn.fingerprint != fingerprint:
                raise HistoryError(409)
            return await self._finish(history, conversation, cache_key, retry)

        if body.save_only:
            record = await history.read(conversation)
            saved = next((turn for turn in record.turns if turn.id == request_id and turn.fingerprint == fingerprint), None)
            if saved:
                return saved.answer.model_copy(update={"persistence": "saved", "conversation_title": record.summary.title})
            raise HistoryError(409)

        previous, existing = await history.reserve(conversation, request_id, fingerprint)
        if existing:
            return existing.answer.model_copy(update={"persistence": "saved", "conversation_title": previous.summary.title})
        try:
            context = await self._resolve(body, previous.context, owner)
            reply = await assistant.ask(uid, body, context=context, owner=owner)
        except (Exception, CancelledError) as error:
            # The bounded lease also expires if cancellation interrupts recovery or the process exits.
            task = create_task(self._release(history, conversation, request_id))
            self._cleanup.add(task)
            task.add_done_callback(self._cleanup.discard)
            if not isinstance(error, CancelledError):
                await shield(task)
            raise
        if reply.status in {"clarification", "navigation", "greeting"}:
            remembered = previous.context
        else:
            remembered = _remembered_context(context, reply)
        reply = reply.model_copy(update={"context": context.applied, "persistence": "saved",
                                         "conversation_title": previous.summary.title or _title(reply, remembered)})
        # Citation snapshots and the user question commit together, after output validation.
        turn = StoredTurn(id=request_id, fingerprint=fingerprint, question=body.question, answer=reply, created_at=utcnow())
        if len(turn.model_dump_json().encode()) > MAX_TURN_BYTES:
            await self._release(history, conversation, request_id)
            return reply.model_copy(update={"persistence": "not_saved"})
        retry = SaveRetry(turn, remembered, monotonic() + _SAVE_RETRY_SECONDS)
        self._unsaved[cache_key] = retry
        if len(self._unsaved) > 128:
            self._unsaved.popitem(last=False)
        return await self._finish(history, conversation, cache_key, retry)

    async def _finish(self, history, conversation, key, retry: SaveRetry) -> ChatAnswer:
        try:
            title = await history.finish(conversation, retry.turn, retry.context)
        except HistoryError as error:
            if error.status != 503:
                self._unsaved.pop(key, None)
            return retry.turn.answer.model_copy(update={"persistence": "not_saved", "save_retryable": error.status == 503})
        self._unsaved.pop(key, None)
        return retry.turn.answer.model_copy(update={"persistence": "saved", "conversation_title": title})

    @staticmethod
    async def _release(history, conversation, request_id):
        with suppress(HistoryError):
            await history.release(conversation, request_id)
