"""Private bookmarks. Firestore stores only the slug and its original timestamp."""

import logging
from asyncio import timeout
from datetime import date
from typing import Literal

from fastapi import HTTPException
from firebase_admin import firestore_async
from google.api_core.exceptions import Conflict
from pydantic import AwareDatetime

from ...core.firestore import FirestoreOwner
from .schemas import CatalogModel, Freshness, Identifier, LocalizedText, SchemeStatus, Scope
from .service import CatalogUnavailable, SchemeCatalog

_RPC_TIMEOUT = 5
_logger = logging.getLogger("futurecrop.schemes.saved")


class Bookmark(CatalogModel):
    scheme_id: Identifier
    saved_at: AwareDatetime


class SavedCatalogEntry(CatalogModel):
    name: LocalizedText
    scope: Scope
    status: SchemeStatus
    last_verified: date
    freshness: Freshness


class SavedScheme(Bookmark):
    catalog_state: Literal["current", "removed", "catalog_unavailable"]
    scheme: SavedCatalogEntry | None = None


class SavedPage(CatalogModel):
    items: tuple[SavedScheme, ...]
    next_after: Identifier | None = None


class SavedDeletion(CatalogModel):
    deleted: Literal[True] = True


class SavedSchemeStore:
    def __init__(self, owner: FirestoreOwner) -> None:
        self._owner = owner

    def _collection(self):
        database = firestore_async.client(app=self._owner.firebase, database_id="(default)")
        return database.collection("users").document(self._owner.uid).collection("saved_schemes")

    def _unavailable(self, operation: str) -> HTTPException:
        _logger.warning("Saved schemes storage unavailable. operation=%s request_id=%s", operation, self._owner.request_id)
        return HTTPException(503)

    @staticmethod
    def _bookmark(snapshot) -> Bookmark:
        return Bookmark(scheme_id=snapshot.id, saved_at=snapshot.get("saved_at"))

    async def list(self, limit: int, after: str | None) -> tuple[list[Bookmark], str | None]:
        try:
            async with timeout(_RPC_TIMEOUT):
                collection = self._collection()
                query = collection.order_by("__name__").limit(limit + 1)
                if after is not None:
                    query = query.start_after({"__name__": collection.document(after)})
                rows = [self._bookmark(snapshot) async for snapshot in query.stream(retry=None, timeout=_RPC_TIMEOUT)]
        except Exception:
            raise self._unavailable("list") from None
        return rows[:limit], rows[limit - 1].scheme_id if len(rows) > limit else None

    async def save(self, scheme_id: str) -> Bookmark:
        try:
            async with timeout(2 * _RPC_TIMEOUT):
                doc = self._collection().document(scheme_id)
                try:
                    written = await doc.create({"saved_at": firestore_async.SERVER_TIMESTAMP}, retry=None, timeout=_RPC_TIMEOUT)
                    return Bookmark(scheme_id=scheme_id, saved_at=written.update_time)
                except Conflict:
                    # A conditional create preserves the original timestamp across tabs and concurrent requests.
                    snapshot = await doc.get(retry=None, timeout=_RPC_TIMEOUT)
                    if snapshot.exists:
                        return self._bookmark(snapshot)
        except Exception:
            raise self._unavailable("save") from None
        # The existing copy was removed between the rejected create and the readback.
        raise HTTPException(409)

    async def delete(self, scheme_id: str) -> None:
        try:
            async with timeout(_RPC_TIMEOUT):
                await self._collection().document(scheme_id).delete(retry=None, timeout=_RPC_TIMEOUT)
        except Exception:
            raise self._unavailable("delete") from None


def resolve_bookmark(bookmark: Bookmark, catalog: SchemeCatalog) -> SavedScheme:
    try:
        detail = catalog.detail(bookmark.scheme_id)
    except CatalogUnavailable:
        return SavedScheme(**bookmark.model_dump(), catalog_state="catalog_unavailable")
    if detail is None:
        return SavedScheme(**bookmark.model_dump(), catalog_state="removed")
    scheme = detail.scheme
    return SavedScheme(
        **bookmark.model_dump(), catalog_state="current",
        scheme=SavedCatalogEntry(name=scheme.name, scope=scheme.scope, status=scheme.status,
                                 last_verified=scheme.last_verified, freshness=detail.freshness),
    )
