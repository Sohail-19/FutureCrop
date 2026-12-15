import asyncio
from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.routing import APIRoute
from starlette.concurrency import run_in_threadpool

from ...core.auth import VerifiedIdentity, require_identity
from ...core.errors import ErrorResponse
from ..schemas import ModuleId
from ..status import create_status_router
from .chat import ChatFailure
from .chat_contracts import ChatAnswer, ChatAvailability, ChatRequest
from .knowledge import KnowledgeUnavailable
from .knowledge_contracts import MAX_BODY_BYTES, KnowledgeRequest, KnowledgeStatus, RetrievalResponse

router = create_status_router(ModuleId.ASSISTANT)


class _BoundedAssistantRoute(APIRoute):
    def get_route_handler(self) -> Callable[[Request], Awaitable[Response]]:
        handler = super().get_route_handler()

        async def limited(request: Request) -> Response:
            length = request.headers.get("content-length")
            if length is not None and (not length.isascii() or not length.isdecimal()):
                raise HTTPException(400)
            if length is not None and (len(length) > 12 or int(length) > MAX_BODY_BYTES):
                raise HTTPException(413)
            consumed = 0

            async def receive():
                nonlocal consumed
                message = await request.receive()
                if message["type"] == "http.request":
                    consumed += len(message.get("body", b""))
                    if consumed > MAX_BODY_BYTES:
                        raise HTTPException(413)
                return message

            return await handler(Request(request.scope, receive))

        return limited


knowledge = APIRouter(prefix="/knowledge", route_class=_BoundedAssistantRoute)


@knowledge.get("/status", response_model=KnowledgeStatus)
def knowledge_status(request: Request, response: Response) -> KnowledgeStatus:
    response.headers["Cache-Control"] = "no-store"
    return request.app.state.knowledge.status


@knowledge.post(
    "/retrieve", response_model=RetrievalResponse, dependencies=[Depends(require_identity)],
    responses={
        code: {"model": ErrorResponse, "description": description}
        for code, description in (
            (400, "Invalid request framing"), (401, "Verified Firebase identity required"),
            (403, "HTTPS required in production"), (413, "Knowledge request exceeds the byte limit"),
            (422, "Invalid or sensitive knowledge request"), (503, "Approved evidence retrieval unavailable"),
        )
    },
)
async def retrieve_knowledge(body: KnowledgeRequest, request: Request, response: Response) -> RetrievalResponse:
    response.headers["Cache-Control"] = "no-store"
    try:
        context = await run_in_threadpool(request.app.state.knowledge.retrieve, body)
    except KnowledgeUnavailable:
        raise HTTPException(503, headers={"Retry-After": "1"}) from None
    return context.response


router.include_router(knowledge)

chat = APIRouter(route_class=_BoundedAssistantRoute)


@chat.get("/chat/status", response_model=ChatAvailability)
def chat_status(request: Request, response: Response) -> ChatAvailability:
    response.headers["Cache-Control"] = "no-store"
    return request.app.state.assistant.availability


async def _wait_for_disconnect(request: Request) -> None:
    while (await request.receive())["type"] != "http.disconnect":
        pass


@chat.post("/chat", response_model=ChatAnswer, responses={
    code: {"model": ErrorResponse, "description": description}
    for code, description in (
        (400, "Invalid request framing"), (401, "Firebase sign-in required"), (403, "HTTPS required in production"),
        (409, "Another request is active or this request ID was already used"), (413, "Request body too large"),
        (422, "Invalid chat request"), (429, "Assistant or provider quota reached"), (499, "Client disconnected"),
        (503, "Assistant, knowledge index or provider unavailable"), (504, "Provider timeout"),
    )
})
async def ask_assistant(body: ChatRequest, request: Request, response: Response,
                        identity: Annotated[VerifiedIdentity, Depends(require_identity)]) -> ChatAnswer:
    response.headers["Cache-Control"] = "no-store"
    work = asyncio.create_task(request.app.state.assistant.ask(identity.uid, body))
    disconnected = asyncio.create_task(_wait_for_disconnect(request))
    try:
        done, _ = await asyncio.wait((work, disconnected), return_when=asyncio.FIRST_COMPLETED)
        if work not in done:
            raise HTTPException(499)
        return work.result()
    except ChatFailure as error:
        headers = {"Retry-After": str(error.retry_after)} if error.retry_after else None
        raise HTTPException(error.status, headers=headers) from None
    finally:
        for task in (work, disconnected):
            if not task.done():
                task.cancel()
        await asyncio.gather(work, disconnected, return_exceptions=True)


router.include_router(chat)
