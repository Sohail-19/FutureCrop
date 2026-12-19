import asyncio
from collections.abc import Awaitable, Callable
from typing import Annotated, TypeVar

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response
from fastapi.routing import APIRoute
from starlette.concurrency import run_in_threadpool

from ...core.auth import VerifiedIdentity, require_identity
from ...core.errors import ErrorResponse
from ...core.firestore import FirestoreOwner, firestore_owner, require_firestore_owner
from ..schemas import ModuleId
from ..status import create_status_router
from .chat import ChatFailure
from .chat_contracts import ChatAnswer, ChatAvailability, ChatRequest, UUID4_PATTERN
from .history import (
    MAX_TURNS, PAGE_LIMIT, Conversation, ConversationPage, Deleted, FirestoreHistory,
    HistoryError, HistoryPage, HistoryTurn, Rename,
)
from .knowledge import KnowledgeUnavailable
from .market_insights import MarketInsightReply, MarketInsightRequest
from .knowledge_contracts import MAX_BODY_BYTES, KnowledgeRequest, KnowledgeStatus, RetrievalResponse
from .speech import SpeechAudio, SpeechRequest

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


Reply = TypeVar("Reply")


async def _until_disconnect(request: Request, result: Awaitable[Reply]) -> Reply:
    work = asyncio.ensure_future(result)
    disconnected = asyncio.create_task(_wait_for_disconnect(request))
    try:
        done, _ = await asyncio.wait((work, disconnected), return_when=asyncio.FIRST_COMPLETED)
        if work not in done:
            raise HTTPException(499)
        return work.result()
    finally:
        for task in (work, disconnected):
            if not task.done():
                task.cancel()
        await asyncio.gather(work, disconnected, return_exceptions=True)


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
    owner = None
    if body.conversation_id or body.use_farm_context or (body.tools and body.tools.use_farm_location):
        try:
            owner = firestore_owner(request, identity)
        except HTTPException as error:
            if error.status_code != 503 or body.conversation_id:
                raise HTTPException(error.status_code, headers={"X-Assistant-Error": "history-unavailable"}) from None
    try:
        answer = await _until_disconnect(request, request.app.state.chat_sessions.ask(
            request.app.state.assistant, identity.uid, body, owner,
        ))
        return request.app.state.assistant_speech.register(identity.uid, body, answer)
    except ChatFailure as error:
        headers = {"Retry-After": str(error.retry_after)} if error.retry_after else {}
        if error.reason:
            headers["X-Assistant-Error"] = error.reason
        raise HTTPException(error.status, headers=headers) from None
    except HistoryError as error:
        raise history_failure(error) from None


@chat.post("/chat/speech", response_model=SpeechAudio)
async def narrate_answer(body: SpeechRequest, request: Request, response: Response,
                         identity: Annotated[VerifiedIdentity, Depends(require_identity)]) -> SpeechAudio:
    response.headers["Cache-Control"] = "no-store"
    try:
        owner = None
        if body.conversation_id:
            try:
                owner = firestore_owner(request, identity)
            except HTTPException as error:
                if error.status_code == 503:
                    raise HTTPException(503, headers={"X-Assistant-Error": "history-unavailable"}) from None
                raise HTTPException(404) from None
        return await _until_disconnect(request, request.app.state.assistant_speech.generate(identity.uid, body, owner))
    except ChatFailure as error:
        headers = {"Retry-After": str(error.retry_after)} if error.retry_after else {}
        if error.reason:
            headers["X-Assistant-Error"] = error.reason
        raise HTTPException(error.status, headers=headers or None) from None


@chat.post("/market-insights", response_model=MarketInsightReply)
async def generate_market_insights(body: MarketInsightRequest, request: Request, response: Response,
                                   identity: Annotated[VerifiedIdentity, Depends(require_identity)]) -> MarketInsightReply:
    response.headers["Cache-Control"] = "no-store"
    try:
        return await _until_disconnect(request, request.app.state.assistant.market_insights(identity.uid, body))
    except ChatFailure as error:
        headers = {"Retry-After": str(error.retry_after)} if error.retry_after else None
        raise HTTPException(error.status, headers=headers) from None


router.include_router(chat)

history_routes = APIRouter(prefix="/conversations", route_class=_BoundedAssistantRoute)
Owner = Annotated[FirestoreOwner, Depends(require_firestore_owner)]
ConversationId = Annotated[str, Path(pattern=UUID4_PATTERN)]
Limit = Annotated[int, Query(ge=1, le=PAGE_LIMIT)]


def history_failure(error: HistoryError) -> HTTPException:
    headers = {"X-Assistant-Error": "history-unavailable"} if error.status == 503 else None
    return HTTPException(error.status, headers=headers)


@history_routes.get("", response_model=HistoryPage)
async def history_list(owner: Owner, limit: Limit = PAGE_LIMIT,
                       after: Annotated[str | None, Query(pattern=UUID4_PATTERN)] = None):
    try:
        return await FirestoreHistory(owner).list(limit, after)
    except HistoryError as error:
        raise history_failure(error) from None


@history_routes.post("", response_model=Conversation, status_code=201)
async def history_create(owner: Owner):
    try:
        return await FirestoreHistory(owner).create()
    except HistoryError as error:
        raise history_failure(error) from None


@history_routes.get("/{conversation_id}", response_model=ConversationPage)
async def history_read(conversation_id: ConversationId, owner: Owner, request: Request,
                       limit: Limit = PAGE_LIMIT, before: Annotated[int | None, Query(ge=1, le=MAX_TURNS)] = None):
    try:
        saved = await FirestoreHistory(owner).read(conversation_id)
    except HistoryError as error:
        raise history_failure(error) from None
    end = min(before - 1, len(saved.turns)) if before else len(saved.turns)
    start = max(0, end - limit)
    speech = request.app.state.assistant_speech
    return ConversationPage(conversation=saved.summary, next_before=start + 1 if start else None,
                            turns=tuple(HistoryTurn(id=turn.id, question=turn.question,
                                answer=speech.restore(owner.uid, conversation_id, turn.id, turn.answer),
                                created_at=turn.created_at, review_citations=request.app.state.knowledge.review_citations(
                                    turn.answer.citations)) for turn in saved.turns[start:end]))


@history_routes.patch("/{conversation_id}", response_model=Conversation)
async def history_rename(conversation_id: ConversationId, body: Rename, owner: Owner):
    try:
        return await FirestoreHistory(owner).rename(conversation_id, body.title)
    except HistoryError as error:
        raise history_failure(error) from None


@history_routes.delete("/{conversation_id}", response_model=Deleted)
async def history_delete(conversation_id: ConversationId, owner: Owner, request: Request):
    try:
        await FirestoreHistory(owner).delete(conversation_id)
    except HistoryError as error:
        raise history_failure(error) from None
    request.app.state.chat_sessions.forget(owner.uid, conversation_id)
    request.app.state.assistant_speech.forget(owner.uid, conversation_id)
    return Deleted()


router.include_router(history_routes)
