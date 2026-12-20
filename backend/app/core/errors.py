import logging
from collections.abc import Mapping
from enum import StrEnum
from typing import Literal

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.utils import is_body_allowed_for_status_code
from pydantic import BaseModel
from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse, Response

from .provider_limits import PROVIDER_ERROR_HEADER, PROVIDER_ERRORS

REQUEST_ID_HEADER = "X-Request-ID"


class ErrorCode(StrEnum):
    BAD_REQUEST = "BAD_REQUEST"
    UNAUTHORIZED = "UNAUTHORIZED"
    FORBIDDEN = "FORBIDDEN"
    NOT_FOUND = "NOT_FOUND"
    METHOD_NOT_ALLOWED = "METHOD_NOT_ALLOWED"
    CONFLICT = "CONFLICT"
    VALIDATION_ERROR = "VALIDATION_ERROR"
    RATE_LIMITED = "RATE_LIMITED"
    INTERNAL_ERROR = "INTERNAL_ERROR"
    BAD_GATEWAY = "BAD_GATEWAY"
    SERVICE_UNAVAILABLE = "SERVICE_UNAVAILABLE"
    GATEWAY_TIMEOUT = "GATEWAY_TIMEOUT"
    HTTP_ERROR = "HTTP_ERROR"


class ValidationIssue(BaseModel):
    source: Literal["body", "path", "query", "header", "cookie", "request"]
    code: Literal["REQUIRED", "INVALID"]


class ErrorDetail(BaseModel):
    code: ErrorCode
    message: str
    request_id: str
    field_errors: list[ValidationIssue] | None = None


class ErrorResponse(BaseModel):
    error: ErrorDetail


_ERRORS = {
    400: (ErrorCode.BAD_REQUEST, "The request could not be processed."),
    401: (ErrorCode.UNAUTHORIZED, "Authentication is required."),
    403: (ErrorCode.FORBIDDEN, "You do not have permission to access this resource."),
    404: (ErrorCode.NOT_FOUND, "The requested resource was not found."),
    405: (ErrorCode.METHOD_NOT_ALLOWED, "This HTTP method is not supported for this resource."),
    409: (ErrorCode.CONFLICT, "The request conflicts with the current resource state."),
    422: (ErrorCode.VALIDATION_ERROR, "The request contains missing or invalid information."),
    429: (ErrorCode.RATE_LIMITED, "Too many requests. Try again later."),
    500: (ErrorCode.INTERNAL_ERROR, "An unexpected error occurred."),
    502: (ErrorCode.BAD_GATEWAY, "An upstream service returned an invalid response."),
    503: (ErrorCode.SERVICE_UNAVAILABLE, "The service is temporarily unavailable."),
    504: (ErrorCode.GATEWAY_TIMEOUT, "An upstream service did not respond in time."),
}
_FALLBACK = (ErrorCode.HTTP_ERROR, "The request could not be completed.")
_SEMANTIC_HEADERS = {
    304: {"cache-control", "content-location", "etag", "expires", "last-modified", "vary"},
    401: {"www-authenticate"},
    403: {"www-authenticate"},
    405: {"allow"},
    407: {"proxy-authenticate"},
    413: {"retry-after"},
    416: {"content-range"},
    426: {"upgrade"},
    429: {"retry-after"},
    503: {"retry-after"},
}
_REDIRECT_STATUSES = {300, 301, 302, 303, 307, 308}
_logger = logging.getLogger("futurecrop.api")


def _error_response(
    request: Request,
    status: int,
    headers: Mapping[str, str] | None = None,
    field_errors: list[ValidationIssue] | None = None,
) -> Response:
    if request.method == "HEAD" or not is_body_allowed_for_status_code(status):
        response = Response(status_code=status, headers=headers)
        if request.method == "HEAD" and "content-length" in response.headers:
            del response.headers["content-length"]
        return response

    code, message = _ERRORS.get(status, _FALLBACK)
    payload = ErrorResponse(error=ErrorDetail(
        code=code,
        message=message,
        request_id=request.state.request_id,
        field_errors=field_errors,
    ))
    return JSONResponse(payload.model_dump(mode="json", exclude_none=True), status_code=status, headers=headers)


async def handle_http_exception(request: Request, exc: HTTPException) -> Response:
    allowed = _SEMANTIC_HEADERS.get(exc.status_code, set())
    if exc.status_code in _REDIRECT_STATUSES:
        allowed = allowed | {"location", "retry-after"}
    headers = {
        name: value for name, value in (exc.headers or {}).items()
        if name.lower() in allowed and all(32 <= ord(character) <= 126 for character in value)
    }
    if request.url.path.startswith(("/api/v1/weather/", "/api/v1/market/")):
        reason = (exc.headers or {}).get(PROVIDER_ERROR_HEADER)
        if (exc.status_code, reason) in PROVIDER_ERRORS:
            headers[PROVIDER_ERROR_HEADER] = reason
    if request.url.path.startswith("/api/v1/assistant/"):
        kind = (exc.headers or {}).get("X-Assistant-Error")
        if (exc.status_code, kind) in {
            (429, "provider-quota"), (422, "speech-content-limit"),
            (503, "history-unavailable"),
            (503, "auth-unconfigured"), (503, "auth-unavailable"),
            (503, "provider-configuration"), (503, "provider-unavailable"),
            (503, "assistant-unconfigured"), (502, "provider-response"), (504, "provider-timeout"),
        }:
            headers["X-Assistant-Error"] = kind
    return _error_response(request, exc.status_code, headers)


async def handle_request_validation(request: Request, exc: RequestValidationError) -> Response:
    issues = []
    seen = set()
    for error in exc.errors():
        location = error.get("loc", ())
        source = location[0] if location else "request"
        if source not in ("body", "path", "query", "header", "cookie"):
            source = "request"
        code = "REQUIRED" if error.get("type") == "missing" else "INVALID"
        if (source, code) not in seen:
            seen.add((source, code))
            issues.append(ValidationIssue(source=source, code=code))
    return _error_response(request, 422, field_errors=issues or None)


def unexpected_error_response(request: Request) -> Response:
    return _error_response(request, 500)


def log_unexpected_error(request_id: str, response_started: bool) -> None:
    _logger.error("Unexpected API failure. request_id=%s response_started=%s", request_id, response_started)
