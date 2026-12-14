from typing import Annotated

from fastapi import Depends, HTTPException, Path, Query, Request, Response

from ...core.errors import ErrorResponse
from ...core.firestore import FirestoreOwner, require_firestore_owner
from ..schemas import ModuleId
from ..status import create_status_router
from .assessment import Assessment, AssessmentRequest, RecommendationRequest, Recommendations
from .saved import SavedDeletion, SavedPage, SavedScheme, SavedSchemeStore, resolve_bookmark
from .schemas import CatalogPage, Category, DataStatus, Filters, Identifier, SchemeDetail, SchemeStatus, Scope, WindowStatus
from .service import CatalogUnavailable, SchemeCatalog

router = create_status_router(ModuleId.SCHEMES)

UNAVAILABLE = {503: {"model": ErrorResponse, "description": "Scheme catalog unavailable"}}
DETAIL_ERRORS = {**UNAVAILABLE, 404: {"model": ErrorResponse, "description": "Scheme identifier not found"}}
SAVED_ERRORS = {
    401: {"model": ErrorResponse, "description": "Missing or rejected Firebase ID token"},
    403: {"model": ErrorResponse, "description": "Access denied"},
    503: {"model": ErrorResponse, "description": "Private storage or identity verification unavailable"},
}


def _service(request: Request) -> SchemeCatalog:
    return request.app.state.scheme_catalog


def _available(service: Annotated[SchemeCatalog, Depends(_service)]) -> SchemeCatalog:
    try:
        service.require_available()
    except CatalogUnavailable:
        raise HTTPException(status_code=503) from None
    return service


Service = Annotated[SchemeCatalog, Depends(_service)]
AvailableService = Annotated[SchemeCatalog, Depends(_available)]
Owner = Annotated[FirestoreOwner, Depends(require_firestore_owner)]


@router.get("/saved", response_model=SavedPage, responses=SAVED_ERRORS)
async def list_saved_schemes(
    owner: Owner, service: Service, limit: Annotated[int, Query(ge=1, le=25)] = 25,
    after: Annotated[Identifier | None, Query()] = None,
) -> SavedPage:
    bookmarks, cursor = await SavedSchemeStore(owner).list(limit, after)
    return SavedPage(items=tuple(resolve_bookmark(bookmark, service) for bookmark in bookmarks), next_after=cursor)


@router.put("/saved/{scheme_id}", response_model=SavedScheme, responses={
    **SAVED_ERRORS, 404: DETAIL_ERRORS[404],
    409: {"model": ErrorResponse, "description": "A concurrent bookmark change interrupted saving"},
})
async def save_scheme(scheme_id: Identifier, owner: Owner, service: Service) -> SavedScheme:
    try:
        detail = service.detail(scheme_id)
    except CatalogUnavailable:
        raise HTTPException(503) from None
    if detail is None:
        raise HTTPException(404)
    return resolve_bookmark(await SavedSchemeStore(owner).save(scheme_id), service)


@router.delete("/saved/{scheme_id}", response_model=SavedDeletion, responses=SAVED_ERRORS)
async def delete_saved_scheme(scheme_id: Identifier, owner: Owner) -> SavedDeletion:
    await SavedSchemeStore(owner).delete(scheme_id)
    return SavedDeletion()


@router.get("/catalog", response_model=CatalogPage, responses=UNAVAILABLE)
def list_schemes(
    service: AvailableService,
    q: Annotated[str, Query(max_length=120)] = "",
    scope: Scope | None = None,
    state: Annotated[str | None, Query(pattern=r"^[A-Z]{2}$")] = None,
    category: Category | None = None,
    status: SchemeStatus | None = None,
    application_status: WindowStatus | None = None,
    limit: Annotated[int, Query(ge=1, le=25)] = 10,
    offset: Annotated[int, Query(ge=0, le=1000)] = 0,
) -> CatalogPage:
    return service.search(query=q, scope=scope, state=state, category=category, status=status,
                          application_status=application_status, limit=limit, offset=offset)


@router.get("/catalog/{scheme_id}", response_model=SchemeDetail, responses=DETAIL_ERRORS)
def get_scheme(
    scheme_id: Annotated[str, Path(pattern=r"^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$", max_length=72)],
    service: AvailableService,
) -> SchemeDetail:
    result = service.detail(scheme_id)
    if result is None:
        raise HTTPException(status_code=404)
    return result


@router.get("/filters", response_model=Filters, responses=UNAVAILABLE)
def get_filters(service: AvailableService) -> Filters:
    return service.filters()


@router.get("/data/status", response_model=DataStatus)
def get_data_status(service: Service) -> DataStatus:
    return service.status()


@router.post("/eligibility", response_model=Assessment, responses=DETAIL_ERRORS)
def check_eligibility(body: AssessmentRequest, service: AvailableService, response: Response) -> Assessment:
    result = service.assess(body.scheme_id, body.facts)
    if result is None:
        raise HTTPException(status_code=404)
    response.headers["Cache-Control"] = "no-store"
    return result


@router.post("/recommendations", response_model=Recommendations, responses=UNAVAILABLE)
def recommend_schemes(body: RecommendationRequest, service: AvailableService, response: Response) -> Recommendations:
    response.headers["Cache-Control"] = "no-store"
    return service.recommendations(body.facts)
