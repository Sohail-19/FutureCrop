"""Shared owner boundary for Admin SDK storage."""

import os
from dataclasses import dataclass
from typing import Annotated

import firebase_admin
from fastapi import Depends, HTTPException, Request, Response

from .auth import VerifiedIdentity, require_identity


@dataclass(frozen=True)
class FirestoreOwner:
    firebase: firebase_admin.App
    uid: str
    request_id: str


async def require_firestore_owner(
    request: Request, response: Response, identity: Annotated[VerifiedIdentity, Depends(require_identity)],
) -> FirestoreOwner:
    owner = firestore_owner(request, identity)
    response.headers["Cache-Control"] = "no-store"
    return owner


def firestore_owner(request: Request, identity: VerifiedIdentity) -> FirestoreOwner:
    uid = identity.uid
    if "/" in uid or uid in (".", "..") or (uid.startswith("__") and uid.endswith("__")):
        raise HTTPException(403)
    firebase = request.app.state.firebase_auth
    if not request.app.state.settings.firestore_enabled or firebase is None or "FIRESTORE_EMULATOR_HOST" in os.environ:
        raise HTTPException(503)
    return FirestoreOwner(firebase=firebase, uid=uid, request_id=request.state.request_id)
