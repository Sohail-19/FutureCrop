from uuid import uuid4

from starlette.middleware.cors import CORSMiddleware
from starlette.datastructures import MutableHeaders
from starlette.requests import Request
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .errors import REQUEST_ID_HEADER, log_unexpected_error, unexpected_error_response
from .provider_limits import PROVIDER_ERROR_HEADER


PUBLIC_POST_PATHS = frozenset({
    "/api/v1/crop/suitability", "/api/v1/crop/soil-health", "/api/v1/crop/fertilizer-advice",
    "/api/v1/market/decision",
    "/api/v1/schemes/eligibility", "/api/v1/schemes/recommendations",
})
ASSISTANT_HISTORY_PATH = "/api/v1/assistant/conversations"
SAVED_SCHEMES_PATH = "/api/v1/schemes/saved"
ASSISTANT_POST_PATHS = frozenset({
    "/api/v1/assistant/knowledge/retrieve", "/api/v1/assistant/chat", "/api/v1/assistant/market-insights",
    "/api/v1/assistant/chat/speech",
})


class ApiCorsMiddleware:
    def __init__(self, app: ASGIApp, *, allow_origins: tuple[str, ...]) -> None:
        policy = {
            "allow_origins": allow_origins,
            "allow_credentials": False,
            "expose_headers": [REQUEST_ID_HEADER, "Retry-After", PROVIDER_ERROR_HEADER],
        }
        self.default = CORSMiddleware(app, allow_methods=["GET", "PUT", "DELETE"],
                                      allow_headers=["Content-Type", "Authorization"], **policy)
        self.public_posts = CORSMiddleware(app, allow_methods=["POST"], allow_headers=["Content-Type"], **policy)
        assistant_policy = policy | {"expose_headers": [*policy["expose_headers"], "X-Assistant-Error"]}
        self.assistant_posts = CORSMiddleware(app, allow_methods=["POST"], allow_headers=["Content-Type", "Authorization"],
                                       **assistant_policy)
        self.history_collection = CORSMiddleware(app, allow_methods=["GET", "POST"],
                                                 allow_headers=["Content-Type", "Authorization"], **assistant_policy)
        self.history_item = CORSMiddleware(app, allow_methods=["GET", "PATCH", "DELETE"],
                                           allow_headers=["Content-Type", "Authorization"], **assistant_policy)
        self.saved_list = CORSMiddleware(app, allow_methods=["GET"], allow_headers=["Authorization"], **policy)
        self.saved_item = CORSMiddleware(app, allow_methods=["PUT", "DELETE"], allow_headers=["Authorization"], **policy)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        root = scope.get("root_path", "").rstrip("/")
        path = scope.get("path", "")
        if root and path.startswith(root + "/"):
            path = path.removeprefix(root)
        middleware = self.default
        if path in PUBLIC_POST_PATHS:
            middleware = self.public_posts
        elif path in ASSISTANT_POST_PATHS:
            middleware = self.assistant_posts
        elif path == ASSISTANT_HISTORY_PATH:
            middleware = self.history_collection
        elif path.startswith(ASSISTANT_HISTORY_PATH + "/") and len(path.split("/")) == 6:
            middleware = self.history_item
        elif path == SAVED_SCHEMES_PATH:
            middleware = self.saved_list
        elif path.startswith(SAVED_SCHEMES_PATH + "/") and len(path.split("/")) == 6:
            middleware = self.saved_item
        await middleware(scope, receive, send)


class RequestIdMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = uuid4().hex
        scope.setdefault("state", {})["request_id"] = request_id

        async def send_with_request_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers[REQUEST_ID_HEADER] = request_id
                headers["X-Content-Type-Options"] = "nosniff"
                path = scope.get("path", "")
                if scope.get("method") != "OPTIONS" and path.startswith(("/api/", "/health/")):
                    headers["Cache-Control"] = "no-store"
            await send(message)

        await self.app(scope, receive, send_with_request_id)


class UnexpectedErrorMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        response_started = False

        async def track_response_start(message: Message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, receive, track_response_start)
        except Exception:
            request = Request(scope, receive)
            log_unexpected_error(request.state.request_id, response_started)
            if response_started:
                # The status and headers are committed. Let the server terminate the response safely.
                raise RuntimeError("API response failed after it started.") from None
            response = unexpected_error_response(request)
            await response(scope, receive, send)
