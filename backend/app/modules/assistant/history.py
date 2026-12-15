"""Private, bounded Firestore conversations with atomic turn and deletion operations."""

import logging
import re
from asyncio import timeout
from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import uuid4

from firebase_admin import firestore_async
from pydantic import AwareDatetime, Field, TypeAdapter, field_validator

from ...core.firestore import FirestoreOwner
from .chat import _local_policy
from .chat_contracts import ChatAnswer, UUID4_PATTERN
from .context import AgriculturalContext
from .knowledge_records.schema import Contract

MAX_CONVERSATIONS = 20
MAX_TURNS = 24
MAX_TURN_BYTES = 20_480
PAGE_LIMIT = 10
RPC_SECONDS = 5
LEASE_SECONDS = 90
_HEX = r"^[0-9a-f]{64}$"
_TITLE = re.compile(r"[\w \-–—·.,!?()'’\u0900-\u097F]+")
_log = logging.getLogger("futurecrop.assistant.history")


class HistoryError(RuntimeError):
    def __init__(self, status: int):
        super().__init__("Assistant history operation failed.")
        self.status = status


class Rename(Contract):
    title: str = Field(min_length=1, max_length=80)

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        title = value.strip()
        if not _TITLE.fullmatch(title) or not any(char.isalnum() for char in title) or _local_policy(title) in {
            "privacy", "emergency", "policy",
        }:
            raise ValueError("Use a short agricultural title without private details.")
        return title


class Conversation(Contract):
    id: str = Field(pattern=UUID4_PATTERN)
    title: str | None = Field(default=None, max_length=80)
    created_at: AwareDatetime
    updated_at: AwareDatetime
    turn_count: int = Field(ge=0, le=MAX_TURNS)


class StoredTurn(Contract):
    id: str = Field(pattern=UUID4_PATTERN)
    fingerprint: str = Field(pattern=_HEX)
    question: str = Field(min_length=1, max_length=512)
    answer: ChatAnswer
    created_at: AwareDatetime


class HistoryTurn(Contract):
    id: str
    question: str
    answer: ChatAnswer
    created_at: AwareDatetime
    review_citations: tuple[str, ...] = ()


class HistoryPage(Contract):
    items: tuple[Conversation, ...]
    next_after: str | None = None


class ConversationPage(Contract):
    conversation: Conversation
    turns: tuple[HistoryTurn, ...]
    next_before: int | None = None


class Deleted(Contract):
    deleted: Literal[True] = True


class Lease(Contract):
    id: str = Field(pattern=UUID4_PATTERN)
    fingerprint: str = Field(pattern=_HEX)
    until: AwareDatetime


class Record(Contract):
    summary: Conversation
    context: AgriculturalContext
    turns: tuple[StoredTurn, ...] = Field(max_length=MAX_TURNS)
    lease: Lease | None = None


_TURNS = TypeAdapter(tuple[StoredTurn, ...])


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class FirestoreHistory:
    """Each authorized owner has an independent collection and quota counter."""

    def __init__(self, owner: FirestoreOwner):
        self._owner = owner

    def _locations(self):
        database = firestore_async.client(app=self._owner.firebase, database_id="(default)")
        user = database.collection("users").document(self._owner.uid)
        return database, user.collection("conversations"), user.collection("assistant_private").document("history")

    async def _operation(self, name, action):
        try:
            async with timeout(2 * RPC_SECONDS):
                return await action()
        except HistoryError:
            raise
        except Exception:
            _log.warning("Assistant history unavailable. operation=%s request_id=%s", name, self._owner.request_id)
            raise HistoryError(503) from None

    @staticmethod
    def _summary(snapshot) -> Conversation:
        data = snapshot.to_dict()
        return Conversation(id=snapshot.id, title=data.get("title"), created_at=snapshot.create_time,
                            updated_at=data["activity_at"], turn_count=data["turn_count"])

    @classmethod
    def _record(cls, snapshot) -> Record:
        if not snapshot.exists:
            raise HistoryError(404)
        data = snapshot.to_dict()
        raw = data["transcript"]
        if not isinstance(raw, bytes) or len(raw) > MAX_TURN_BYTES * MAX_TURNS + 1024:
            raise HistoryError(503)
        turns = _TURNS.validate_json(raw)
        record = Record(summary=cls._summary(snapshot), turns=turns,
                        context=AgriculturalContext.model_validate(data["context"]), lease=data.get("lease"))
        if record.summary.turn_count != len(turns):
            raise HistoryError(503)
        return record

    @staticmethod
    def _count(snapshot) -> int:
        count = snapshot.get("count") if snapshot.exists else 0
        if type(count) is not int or not 0 <= count <= MAX_CONVERSATIONS:
            raise HistoryError(503)
        return count

    async def list(self, limit: int, after: str | None) -> HistoryPage:
        async def action():
            _, collection, _ = self._locations()
            query = collection.order_by("activity_at", direction="DESCENDING").select(("title", "activity_at", "turn_count"))
            if after:
                cursor = await collection.document(after).get(field_paths=("activity_at",), retry=None, timeout=RPC_SECONDS)
                if not cursor.exists:
                    raise HistoryError(404)
                query = query.start_after(cursor)
            rows = await query.limit(limit + 1).get(retry=None, timeout=RPC_SECONDS)
            items = tuple(self._summary(row) for row in rows[:limit])
            return HistoryPage(items=items, next_after=items[-1].id if len(rows) > limit else None)
        return await self._operation("list", action)

    async def create(self) -> Conversation:
        async def action():
            database, collection, counter = self._locations()
            document = collection.document(str(uuid4()))

            @firestore_async.async_transactional
            async def transaction(tx):
                count = self._count(await counter.get(transaction=tx, retry=None, timeout=RPC_SECONDS))
                if count >= MAX_CONVERSATIONS:
                    raise HistoryError(409)
                tx.create(document, {"title": None, "activity_at": firestore_async.SERVER_TIMESTAMP,
                                     "turn_count": 0, "context": {}, "transcript": b"[]"})
                tx.set(counter, {"count": count + 1})

            await transaction(database.transaction(max_attempts=3))
            return self._summary(await document.get(retry=None, timeout=RPC_SECONDS))
        return await self._operation("create", action)

    async def read(self, conversation: str) -> Record:
        async def action():
            _, collection, _ = self._locations()
            return self._record(await collection.document(conversation).get(retry=None, timeout=RPC_SECONDS))
        return await self._operation("read", action)

    async def rename(self, conversation: str, title: str) -> Conversation:
        async def action():
            database, collection, _ = self._locations()
            document = collection.document(conversation)

            @firestore_async.async_transactional
            async def transaction(tx):
                snapshot = await document.get(field_paths=("activity_at",), transaction=tx, retry=None, timeout=RPC_SECONDS)
                if not snapshot.exists:
                    raise HistoryError(404)
                tx.update(document, {"title": title, "activity_at": firestore_async.SERVER_TIMESTAMP})

            await transaction(database.transaction(max_attempts=3))
            snapshot = await document.get(field_paths=("title", "activity_at", "turn_count"), retry=None, timeout=RPC_SECONDS)
            if not snapshot.exists:
                raise HistoryError(404)
            return self._summary(snapshot)
        return await self._operation("rename", action)

    async def delete(self, conversation: str) -> None:
        async def action():
            database, collection, counter = self._locations()
            document = collection.document(conversation)

            @firestore_async.async_transactional
            async def transaction(tx):
                snapshot = await document.get(field_paths=("activity_at",), transaction=tx, retry=None, timeout=RPC_SECONDS)
                if not snapshot.exists:
                    raise HistoryError(404)
                count = self._count(await counter.get(transaction=tx, retry=None, timeout=RPC_SECONDS))
                tx.delete(document)
                tx.set(counter, {"count": max(0, count - 1)})

            await transaction(database.transaction(max_attempts=3))
        await self._operation("delete", action)

    async def reserve(self, conversation: str, request_id: str, fingerprint: str) -> tuple[Record, StoredTurn | None]:
        async def action():
            database, collection, _ = self._locations()
            document = collection.document(conversation)

            @firestore_async.async_transactional
            async def transaction(tx):
                record = self._record(await document.get(transaction=tx, retry=None, timeout=RPC_SECONDS))
                existing = next((turn for turn in record.turns if turn.id == request_id), None)
                if existing:
                    if existing.fingerprint != fingerprint:
                        raise HistoryError(409)
                    return record, existing
                now = utcnow()
                if len(record.turns) >= MAX_TURNS or (record.lease and record.lease.until > now):
                    raise HistoryError(409)
                lease = Lease(id=request_id, fingerprint=fingerprint, until=now + timedelta(seconds=LEASE_SECONDS))
                tx.update(document, {"lease": lease.model_dump()})
                return record, None

            return await transaction(database.transaction(max_attempts=3))
        return await self._operation("reserve", action)

    async def finish(self, conversation: str, turn: StoredTurn, context: AgriculturalContext) -> str | None:
        async def action():
            database, collection, _ = self._locations()
            document = collection.document(conversation)

            @firestore_async.async_transactional
            async def transaction(tx):
                record = self._record(await document.get(transaction=tx, retry=None, timeout=RPC_SECONDS))
                existing = next((old for old in record.turns if old.id == turn.id), None)
                if existing:
                    if existing.fingerprint != turn.fingerprint:
                        raise HistoryError(409)
                    return record.summary.title
                lease = record.lease
                if not lease or lease.id != turn.id or lease.fingerprint != turn.fingerprint or len(record.turns) >= MAX_TURNS:
                    raise HistoryError(409)
                if len(turn.model_dump_json().encode()) > MAX_TURN_BYTES:
                    raise HistoryError(413)
                title = record.summary.title or turn.answer.conversation_title
                tx.update(document, {"title": title, "transcript": _TURNS.dump_json((*record.turns, turn)),
                                     "turn_count": len(record.turns) + 1, "context": context.model_dump(exclude_none=True),
                                     "activity_at": firestore_async.SERVER_TIMESTAMP, "lease": firestore_async.DELETE_FIELD})
                return title

            return await transaction(database.transaction(max_attempts=3))
        return await self._operation("append", action)

    async def release(self, conversation: str, request_id: str) -> None:
        async def action():
            database, collection, _ = self._locations()
            document = collection.document(conversation)

            @firestore_async.async_transactional
            async def transaction(tx):
                snap = await document.get(field_paths=("lease",), transaction=tx, retry=None, timeout=RPC_SECONDS)
                if snap.exists and (snap.to_dict().get("lease") or {}).get("id") == request_id:
                    tx.update(document, {"lease": firestore_async.DELETE_FIELD})

            await transaction(database.transaction(max_attempts=2))
        await self._operation("release", action)
