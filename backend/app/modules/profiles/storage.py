import logging
from asyncio import timeout
from typing import TypeVar

import firebase_admin
from fastapi import HTTPException
from firebase_admin import firestore_async
from pydantic import BaseModel

_RPC_TIMEOUT = 5
_logger = logging.getLogger("futurecrop.profiles")
Profile = TypeVar("Profile", bound=BaseModel)


class ProfileStorage:
    """One owner and up to one document of each type per request."""

    def __init__(self, firebase: firebase_admin.App, uid: str, request_id: str) -> None:
        self._firebase = firebase
        self._uid = uid
        self._request_id = request_id

    def _document(self, farm: bool):
        database = firestore_async.client(app=self._firebase, database_id="(default)")
        owner = database.collection("users").document(self._uid)
        return owner.collection("farms").document("primary") if farm else owner

    def _unavailable(self, operation: str) -> HTTPException:
        _logger.warning("Profile storage unavailable. operation=%s request_id=%s", operation, self._request_id)
        return HTTPException(503)

    @staticmethod
    def _profile(snapshot, model: type[Profile]) -> Profile | None:
        if not snapshot.exists:
            return None
        # Firestore metadata is assigned by the server and survives document updates.
        values = snapshot.to_dict()
        return model.model_validate({
            **values, "created_at": snapshot.create_time, "updated_at": snapshot.update_time,
        })

    async def read(self, model: type[Profile], *, farm: bool = False) -> Profile | None:
        try:
            async with timeout(_RPC_TIMEOUT):
                snapshot = await self._document(farm).get(retry=None, timeout=_RPC_TIMEOUT)
                return self._profile(snapshot, model)
        except Exception:
            raise self._unavailable("read") from None

    async def read_fields(self, fields: tuple[str, ...], *, farm: bool = False) -> dict:
        try:
            async with timeout(_RPC_TIMEOUT):
                snapshot = await self._document(farm).get(field_paths=fields, retry=None, timeout=_RPC_TIMEOUT)
                return snapshot.to_dict() if snapshot.exists else {}
        except Exception:
            raise self._unavailable("read_context") from None

    async def save(self, draft: BaseModel, model: type[Profile], *, farm: bool = False) -> Profile:
        try:
            async with timeout(2 * _RPC_TIMEOUT):
                document = self._document(farm)
                await document.set(draft.model_dump(), retry=None, timeout=_RPC_TIMEOUT)
                snapshot = await document.get(retry=None, timeout=_RPC_TIMEOUT)
                saved = self._profile(snapshot, model)
        except Exception:
            raise self._unavailable("save") from None
        if saved is None:
            # A deletion applied between the write and the readback.
            raise HTTPException(409)
        return saved

    async def delete_farm(self) -> None:
        try:
            async with timeout(_RPC_TIMEOUT):
                await self._document(farm=True).delete(retry=None, timeout=_RPC_TIMEOUT)
        except Exception:
            raise self._unavailable("delete") from None
