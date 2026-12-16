import logging
import os
import re
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated
from uuid import uuid4

import firebase_admin
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth, credentials
from google.auth.exceptions import DefaultCredentialsError, RefreshError
from pydantic import BaseModel

_bearer = HTTPBearer(auto_error=False, scheme_name="FirebaseIDToken", bearerFormat="JWT")
_token = re.compile(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")
_logger = logging.getLogger("futurecrop.auth")
_emulator_host = "FIREBASE_AUTH_EMULATOR_HOST"


class VerifiedIdentity(BaseModel):
    uid: str
    email: str | None
    email_verified: bool


@contextmanager
def firebase_admin_app(project_id: str | None, credentials_file: str = "") -> Iterator[firebase_admin.App | None]:
    app = None
    if project_id and _emulator_host not in os.environ:
        try:
            credential = None
            if credentials_file.strip():
                path = Path(credentials_file).expanduser()
                if not path.is_absolute() or not path.is_file():
                    raise ValueError("Expected an absolute path to a service-account file.")
                credential = credentials.Certificate(str(path))
                if credential.project_id != project_id:
                    raise ValueError("The configured service account belongs to a different project.")
            # Passing explicit options avoids inheriting a project from FIREBASE_CONFIG or ADC.
            app = firebase_admin.initialize_app(
                credential=credential,
                options={"projectId": project_id, "httpTimeout": 5},
                name=f"futurecrop-{uuid4().hex}",
            )
        except Exception:
            if credentials_file.strip():
                _logger.warning("Firebase Admin could not load the configured service-account file for this project.")
            else:
                _logger.warning("Firebase Admin initialization failed.")
    try:
        yield app
    finally:
        if app is not None:
            firebase_admin.delete_app(app)


def require_identity(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> VerifiedIdentity:
    if request.app.state.settings.environment == "production" and request.scope["scheme"] != "https":
        raise HTTPException(403)

    unauthorized = HTTPException(401, headers={"WWW-Authenticate": "Bearer"})
    if credentials is None or len(request.headers.getlist("authorization")) != 1:
        raise unauthorized

    token = credentials.credentials
    if len(token) > 8192 or not _token.fullmatch(token):
        raise unauthorized

    app = request.app.state.firebase_auth
    if app is None or _emulator_host in os.environ:
        raise HTTPException(503, headers={"X-Assistant-Error": "auth-unconfigured"})

    try:
        claims = auth.verify_id_token(token, app=app, check_revoked=True)
    except DefaultCredentialsError:
        _logger.warning("Firebase Admin credentials unavailable. request_id=%s", request.state.request_id)
        raise HTTPException(503, headers={"X-Assistant-Error": "auth-unconfigured"}) from None
    except RefreshError:
        _logger.warning("Firebase Admin credential refresh failed. request_id=%s", request.state.request_id)
        raise HTTPException(503, headers={"X-Assistant-Error": "auth-unavailable"}) from None
    except auth.CertificateFetchError:
        _logger.warning("Firebase certificates unavailable. request_id=%s", request.state.request_id)
        raise HTTPException(503, headers={"X-Assistant-Error": "auth-unavailable"}) from None
    except (auth.InvalidIdTokenError, auth.UserDisabledError, auth.UserNotFoundError):
        raise unauthorized from None
    except Exception:
        _logger.warning("Firebase verification unavailable. request_id=%s", request.state.request_id)
        raise HTTPException(503, headers={"X-Assistant-Error": "auth-unavailable"}) from None

    uid, email, verified = claims.get("uid"), claims.get("email"), claims.get("email_verified", False)
    if (
        not isinstance(uid, str) or not 1 <= len(uid) <= 128
        or (email is not None and (not isinstance(email, str) or not 1 <= len(email) <= 320))
        or not isinstance(verified, bool)
    ):
        _logger.warning("Firebase returned invalid identity claims. request_id=%s", request.state.request_id)
        raise HTTPException(503, headers={"X-Assistant-Error": "auth-unavailable"})
    return VerifiedIdentity(uid=uid, email=email, email_verified=verified)
