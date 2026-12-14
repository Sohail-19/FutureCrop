"""Reusable read-only access to reviewed records for API and future evidence callers."""

from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Literal
from unicodedata import normalize
from zoneinfo import ZoneInfo

from pydantic import ValidationError

from .assessment import GROUP_ORDER, Assessment, AssessmentGroup, EligibilityFacts, Recommendations, assess_scheme
from .schemas import (
    Catalog, CatalogPage, Category, ConditionField, DataStatus, Filters, Freshness, LocalizedText, Scheme,
    SchemeDetail, SchemeStatus, SchemeSummary, Scope, WindowStatus,
)

CATALOG_PATH = Path(__file__).with_name("catalog.json")
INDIA = ZoneInfo("Asia/Kolkata")
REVIEW_DAYS = 90
APPLICATION_REVIEW_DAYS = 30

ATTRIBUTION = LocalizedText(
    en="FutureCrop summaries of the official sources listed with each scheme.",
    hi="हर योजना के साथ दिए गए आधिकारिक स्रोतों का FutureCrop सारांश।",
)
COVERAGE_NOTE = LocalizedText(
    en="Selected central and state-administered schemes. State filters show state catalog coverage, not participating districts or a complete directory.",
    hi="इस सूची में केंद्र और राज्यों की चुनिंदा योजनाएँ हैं। राज्य फ़िल्टर सूची का कवरेज दिखाते हैं, सभी योजनाएँ या भाग लेने वाले जिले नहीं।",
)
AUTHORITY_NOTICE = LocalizedText(
    en="The administering authority determines final eligibility, documents, application availability, and approval.",
    hi="अंतिम पात्रता, ज़रूरी दस्तावेज़, आवेदन की उपलब्धता और मंज़ूरी संबंधित सरकारी विभाग तय करता है।",
)


class CatalogUnavailable(Exception):
    """The schemes catalog could not be loaded and validated."""


def _today() -> date:
    return datetime.now(INDIA).date()


def _search_text(text: str) -> str:
    return " ".join(normalize("NFKC", text).casefold().split())


def _freshness(scheme: Scheme, today: date) -> Freshness:
    oldest = min(source.verified_on for source in scheme.sources)
    review_due_on = oldest + timedelta(days=REVIEW_DAYS)
    review = today >= review_due_on or scheme.status == "review_required" or (
        scheme.status == "active" and scheme.effective_until is not None and today > scheme.effective_until
    )
    window = scheme.application_window
    status = window.status
    window_review = min(source.verified_on for source in scheme.sources if source.id in window.source_ids)
    if status == "open" and (
        review or today >= window_review + timedelta(days=APPLICATION_REVIEW_DAYS)
        or (window.ends_on is not None and today > window.ends_on)
    ):
        status = "unverified"
    return Freshness(
        checked_on=today, oldest_source_verification=oldest, review_due_on=review_due_on,
        information_review_required=review, application_status=status,
    )


def _assessment_fields(scheme: Scheme) -> tuple[ConditionField, ...]:
    rules = scheme.eligibility
    conditions = (*rules.required, *(row for group in rules.alternatives for row in group), *rules.exclusions)
    return tuple(dict.fromkeys(row.field for row in conditions if row.field != "scheme_specific"))


def _detail(scheme: Scheme, today: date) -> SchemeDetail:
    return SchemeDetail(scheme=scheme, freshness=_freshness(scheme, today), assessment_fields=_assessment_fields(scheme))


class SchemeCatalog:
    def __init__(self, catalog: Catalog | None, state: Literal["available", "missing", "invalid"]) -> None:
        self._catalog = catalog
        self._state = state
        self._schemes = {scheme.id: scheme for scheme in sorted(catalog.schemes, key=lambda row: row.id)} if catalog else {}
        self._search = {
            scheme.id: _search_text(" ".join((
                scheme.id.replace("-", " "), scheme.official_name, scheme.name.en, scheme.name.hi,
                scheme.description.text.en, scheme.description.text.hi,
                scheme.geography.text.en, scheme.geography.text.hi,
            )))
            for scheme in self._schemes.values()
        }

    @classmethod
    def load(cls, path: Path = CATALOG_PATH, *, today: date | None = None) -> "SchemeCatalog":
        try:
            catalog = Catalog.model_validate_json(path.read_bytes(), strict=True)
            checked = today or _today()
            if any(scheme.last_verified > checked for scheme in catalog.schemes):
                return cls(None, "invalid")
        except FileNotFoundError:
            return cls(None, "missing")
        except (OSError, ValidationError):
            return cls(None, "invalid")
        return cls(catalog, "available")

    def _require_catalog(self) -> Catalog:
        if self._catalog is None:
            raise CatalogUnavailable
        return self._catalog

    def require_available(self) -> None:
        self._require_catalog()

    def status(self, *, today: date | None = None) -> DataStatus:
        checked = today or _today()
        catalog = self._catalog
        dates = [scheme.last_verified for scheme in self._schemes.values()]
        return DataStatus(
            status=self._state, schema_version=catalog.schema_version if catalog else None,
            catalog_version=catalog.catalog_version if catalog else None, scheme_count=len(dates),
            states=catalog.regions if catalog else (), earliest_verified=min(dates, default=None),
            last_verified=max(dates, default=None), checked_on=checked, review_interval_days=REVIEW_DAYS,
            application_review_days=APPLICATION_REVIEW_DAYS,
            review_required_count=sum(_freshness(scheme, checked).information_review_required for scheme in self._schemes.values()),
            attribution=ATTRIBUTION, coverage_note=COVERAGE_NOTE, authority_notice=AUTHORITY_NOTICE,
        )

    def filters(self, *, today: date | None = None) -> Filters:
        catalog = self._require_catalog()
        checked = today or _today()
        return Filters(
            catalog_version=catalog.catalog_version, states=catalog.regions,
            scopes=tuple(sorted({scheme.scope for scheme in self._schemes.values()})),
            categories=tuple(sorted({scheme.category for scheme in self._schemes.values()})),
            statuses=tuple(sorted({scheme.status for scheme in self._schemes.values()})),
            application_statuses=tuple(sorted({_freshness(scheme, checked).application_status for scheme in self._schemes.values()})),
            assessment_fields=tuple(sorted({field for scheme in self._schemes.values() for field in _assessment_fields(scheme)})),
        )

    def detail(self, scheme_id: str, *, today: date | None = None) -> SchemeDetail | None:
        """Return attributed evidence and review state for an exact public identifier."""
        self._require_catalog()
        scheme = self._schemes.get(scheme_id)
        return _detail(scheme, today or _today()) if scheme else None

    def assess(self, scheme_id: str, facts: EligibilityFacts, *, today: date | None = None) -> Assessment | None:
        catalog = self._require_catalog()
        detail = self.detail(scheme_id, today=today)
        return assess_scheme(detail, facts, catalog.catalog_version) if detail else None

    def recommendations(self, facts: EligibilityFacts, *, today: date | None = None) -> Recommendations:
        catalog = self._require_catalog()
        checked = today or _today()
        results = tuple(assess_scheme(_detail(scheme, checked), facts, catalog.catalog_version) for scheme in self._schemes.values())
        return Recommendations(catalog_version=catalog.catalog_version, groups=tuple(
            AssessmentGroup(state=state, items=tuple(result for result in results if result.state == state))
            for state in GROUP_ORDER
        ))

    def search(
        self, *, query: str = "", scope: Scope | None = None, state: str | None = None,
        category: Category | None = None, status: SchemeStatus | None = None, limit: int = 10, offset: int = 0,
        application_status: WindowStatus | None = None, today: date | None = None,
    ) -> CatalogPage:
        catalog = self._require_catalog()
        if not 1 <= limit <= 25 or not 0 <= offset <= 1000:
            raise ValueError("Catalog pagination is out of bounds")
        checked = today or _today()
        terms = _search_text(query).split()
        # State filters identify catalogs with evidence for that state. Central discovery is separate.
        matches = [
            scheme for scheme in self._schemes.values()
            if (scope is None or scope == scheme.scope)
            and (state is None or state in scheme.states)
            and (category is None or category == scheme.category)
            and (status is None or status == scheme.status)
            and (application_status is None or application_status == _freshness(scheme, checked).application_status)
            and all(term in self._search[scheme.id] for term in terms)
        ]
        return CatalogPage(
            catalog_version=catalog.catalog_version, total=len(matches), limit=limit, offset=offset,
            items=tuple(SchemeSummary(
                id=row.id, name=row.name, department=row.department, scope=row.scope, category=row.category,
                status=row.status, coverage=row.coverage, states=row.states, description=row.description,
                primary_benefit=row.benefits[0], primary_beneficiary=row.beneficiaries[0],
                last_verified=row.last_verified, information_url=row.information_url, freshness=_freshness(row, checked),
            ) for row in matches[offset:offset + limit]),
        )
