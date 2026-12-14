"""Versioned contracts for manually reviewed government scheme evidence."""

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, HttpUrl, StringConstraints, model_validator

Identifier = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$", max_length=72)]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1200)]
StateCode = Annotated[str, StringConstraints(pattern=r"^[A-Z]{2}$")]
Scope = Literal["central", "state"]
Category = Literal[
    "income_support", "insurance", "credit", "irrigation", "soil_health", "pension",
    "infrastructure", "horticulture", "mechanization", "energy", "crop_support",
]
SchemeStatus = Literal["active", "season_ended", "review_required"]
WindowStatus = Literal["open", "closed", "unverified", "local_schedule", "no_direct_application"]


def _official_https(url: HttpUrl) -> HttpUrl:
    host = url.host or ""
    if (
        url.scheme != "https" or url.username is not None or url.password is not None or url.port != 443
        or not (host.endswith((".gov.in", ".nic.in")) or host in {"rbi.org.in", "www.rbi.org.in"})
    ):
        raise ValueError("Expected an official government HTTPS destination")
    return url


OfficialURL = Annotated[HttpUrl, AfterValidator(_official_https)]


class CatalogModel(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, hide_input_in_errors=True)


class LocalizedText(CatalogModel):
    en: Text
    hi: Text

    @model_validator(mode="after")
    def expected_scripts(self) -> Self:
        if not any("a" <= letter <= "z" for letter in self.en.lower()) or not any(
            "\u0904" <= letter <= "\u0939" for letter in self.hi
        ):
            raise ValueError("Bilingual text needs Latin and Devanagari letters in the corresponding fields")
        return self


class Region(CatalogModel):
    code: StateCode
    name: LocalizedText


class Source(CatalogModel):
    id: Identifier
    title: Text
    publisher: Text
    url: OfficialURL
    language: Literal["en", "hi", "mr", "pa", "multilingual"]
    geography: Text
    verified_on: date
    published_on: date | None = None
    effective_on: date | None = None
    guideline_version: Text | None = None

    @model_validator(mode="after")
    def publication_precedes_review(self) -> Self:
        if self.published_on and self.published_on > self.verified_on:
            raise ValueError("Publication cannot be later than verification")
        return self


class Claim(CatalogModel):
    text: LocalizedText
    source_ids: Annotated[tuple[Identifier, ...], Field(min_length=1)]


class OfficialRequirement(Claim):
    blocks_potential: bool = False


BenefitType = Literal[
    "fixed_payment", "percentage_subsidy", "maximum_assistance", "subsidy",
    "credit_facility", "insurance_coverage", "nonfinancial",
]


class Benefit(Claim):
    kind: BenefitType
    amount: Annotated[Decimal, Field(gt=0, max_digits=15, decimal_places=2)] | None = None
    unit: Literal["INR", "percent"] | None = None
    basis: Literal["per_year", "per_month", "per_hectare", "per_project", "indicative_unit_cost"] | None = None

    @model_validator(mode="after")
    def quantity_matches_kind(self) -> Self:
        unit = {"fixed_payment": "INR", "maximum_assistance": "INR", "percentage_subsidy": "percent"}.get(self.kind)
        if self.unit != unit or (self.amount is None) != (unit is None) or (self.basis is None) != (unit is None):
            raise ValueError("Quantified benefits need an amount, its measurement basis and the appropriate unit")
        if self.unit == "percent" and self.amount is not None and self.amount > 100:
            raise ValueError("Percentage must be at most 100")
        return self


ConditionField = Literal[
    "residence_state", "farm_state", "farmer_category", "age_years", "land_tenure", "landholding_hectares",
    "crop", "irrigation_available", "income_taxpayer", "scheme_participation", "scheme_specific",
]
NumericOperand = Annotated[float, Field(strict=True, ge=0, allow_inf_nan=False)]


class Condition(Claim):
    field: ConditionField
    operator: Literal["one_of", "at_least", "at_most", "equals"]
    operand: tuple[Text, ...] | NumericOperand | bool

    @model_validator(mode="after")
    def operand_matches_operator(self) -> Self:
        if self.operator == "one_of":
            if (
                not isinstance(self.operand, tuple) or not self.operand or len(set(self.operand)) != len(self.operand)
                or self.field in {"age_years", "landholding_hectares", "irrigation_available", "income_taxpayer"}
            ):
                raise ValueError("Membership needs unique options on a categorical field")
        elif self.operator == "equals":
            if not isinstance(self.operand, bool) or self.field not in {
                "irrigation_available", "income_taxpayer", "scheme_specific",
            }:
                raise ValueError("Boolean equality needs a boolean field")
        elif (
            type(self.operand) is not float or self.field not in {"age_years", "landholding_hectares"}
            or (self.field == "age_years" and (not self.operand.is_integer() or self.operand > 130))
        ):
            raise ValueError("Numerical bounds need an age or landholding value")
        return self


class Eligibility(CatalogModel):
    # All required predicates and every alternative group must pass. Each group is an OR.
    required: tuple[Condition, ...] = ()
    alternatives: tuple[Annotated[tuple[Condition, ...], Field(min_length=2)], ...] = ()
    exclusions: tuple[Condition, ...] = ()
    official_checks: Annotated[tuple[OfficialRequirement, ...], Field(min_length=1)]
    unknown_information: tuple[Claim, ...] = ()


class SchemeDocument(Claim):
    purpose: LocalizedText | None = None


class ConditionalDocument(SchemeDocument):
    when: LocalizedText
    context: Literal["condition", "state_or_component"] = "condition"


class ApplicationStep(Claim):
    stage: Literal["check", "prepare", "register", "submit", "verify", "track", "contact"]


class ApplicationLink(CatalogModel):
    kind: Literal["registration", "direct_application", "portal", "status"]
    source_id: Identifier


class ApplicationWindow(Claim):
    status: WindowStatus
    starts_on: date | None = None
    ends_on: date | None = None


class Scheme(CatalogModel):
    id: Identifier
    official_name: Text
    name: LocalizedText
    department: LocalizedText
    scope: Scope
    coverage: Literal["national", "notified_areas", "selected_states"]
    states: tuple[StateCode, ...] = ()
    geography: Claim
    category: Category
    description: Claim
    beneficiaries: Annotated[tuple[Claim, ...], Field(min_length=1)]
    benefits: Annotated[tuple[Benefit, ...], Field(min_length=1)]
    eligibility: Eligibility
    explicit_exclusions: tuple[OfficialRequirement, ...] = ()
    required_documents: tuple[SchemeDocument, ...] = ()
    conditional_documents: tuple[ConditionalDocument, ...] = ()
    document_confirmation: Claim
    application_steps: Annotated[tuple[ApplicationStep, ...], Field(min_length=1)]
    application_channels: Annotated[
        tuple[Literal["online", "offline", "bank", "department", "state_implementation"], ...], Field(min_length=1)
    ]
    application_links: tuple[ApplicationLink, ...] = ()
    information_url: OfficialURL
    application_url: OfficialURL | None = None
    status: SchemeStatus
    status_note: Claim
    application_window: ApplicationWindow
    effective_from: date | None = None
    effective_until: date | None = None
    last_verified: date
    sources: Annotated[tuple[Source, ...], Field(min_length=1)]
    limitations: Annotated[tuple[Claim, ...], Field(min_length=1)]

    @model_validator(mode="after")
    def check_evidence(self) -> Self:
        dates = (self.effective_from, self.effective_until)
        window = self.application_window
        if any(start and end and start > end for start, end in (dates, (window.starts_on, window.ends_on))):
            raise ValueError("Date ranges must be ordered")
        if (
            len(set(self.states)) != len(self.states)
            or (self.coverage == "selected_states") != bool(self.states)
            or (self.scope == "state" and len(self.states) != 1)
        ):
            raise ValueError("Geographic coverage and state codes disagree")
        source_ids = {source.id for source in self.sources}
        urls = {source.url for source in self.sources}
        if (
            len(source_ids) != len(self.sources) or len(urls) != len(self.sources) or self.information_url not in urls
            or (self.application_url is not None and self.application_url not in urls)
        ):
            raise ValueError("Scheme links must resolve to reviewed official references")
        linked_ids = {link.source_id for link in self.application_links}
        destinations = {source.id: source.url for source in self.sources}
        if (
            linked_ids - source_ids or len(linked_ids) != len(self.application_links)
            or len(set(self.application_channels)) != len(self.application_channels)
            or (self.application_url is not None and not any(
                destinations.get(link.source_id) == self.application_url and link.kind != "status"
                for link in self.application_links
            ))
        ):
            raise ValueError("Application channels and links must use distinct reviewed destinations")
        if self.last_verified != max(source.verified_on for source in self.sources):
            raise ValueError("Scheme review date must match the latest source verification")
        if window.status == "open" and (
            not window.ends_on or window.ends_on < self.last_verified
            or (window.starts_on and window.starts_on > self.last_verified)
            or self.status != "active"
        ):
            raise ValueError("An open window needs current dated evidence on an active scheme")
        rules = self.eligibility
        claims = (
            self.geography, self.description, self.status_note, window, *self.beneficiaries, *self.benefits,
            *rules.required, *(rule for group in rules.alternatives for rule in group), *rules.exclusions,
            *rules.official_checks, *rules.unknown_information, *self.explicit_exclusions,
            *self.required_documents, *self.conditional_documents, self.document_confirmation,
            *self.application_steps, *self.limitations,
        )
        if any(set(claim.source_ids) - source_ids for claim in claims):
            raise ValueError("Every claim must point to sources in this scheme")
        return self


class Catalog(CatalogModel):
    schema_version: Literal[2]
    catalog_version: Identifier
    regions: tuple[Region, ...]
    schemes: Annotated[tuple[Scheme, ...], Field(min_length=1)]

    @model_validator(mode="after")
    def unique_schemes_and_supported_regions(self) -> Self:
        states = {region.code for region in self.regions}
        if len({scheme.id for scheme in self.schemes}) != len(self.schemes) or len(states) != len(self.regions):
            raise ValueError("Duplicate schemes or regions")
        if states != {code for scheme in self.schemes for code in scheme.states}:
            raise ValueError("Catalog state options must reflect the actual catalog")
        return self


class Freshness(CatalogModel):
    checked_on: date
    oldest_source_verification: date
    review_due_on: date
    information_review_required: bool
    application_status: WindowStatus


class SchemeSummary(CatalogModel):
    id: Identifier
    name: LocalizedText
    department: LocalizedText
    scope: Scope
    category: Category
    status: SchemeStatus
    coverage: Literal["national", "notified_areas", "selected_states"]
    states: tuple[StateCode, ...]
    description: Claim
    primary_benefit: Benefit
    primary_beneficiary: Claim
    last_verified: date
    information_url: OfficialURL
    freshness: Freshness


class SchemeDetail(CatalogModel):
    scheme: Scheme
    freshness: Freshness
    assessment_fields: tuple[ConditionField, ...] = ()


class CatalogPage(CatalogModel):
    catalog_version: Identifier
    items: tuple[SchemeSummary, ...]
    total: int
    limit: int
    offset: int


class Filters(CatalogModel):
    catalog_version: Identifier
    scopes: tuple[Scope, ...]
    states: tuple[Region, ...]
    categories: tuple[Category, ...]
    statuses: tuple[SchemeStatus, ...]
    application_statuses: tuple[WindowStatus, ...]
    assessment_fields: tuple[ConditionField, ...]


class DataStatus(CatalogModel):
    status: Literal["available", "missing", "invalid"]
    schema_version: Literal[2] | None = None
    catalog_version: Identifier | None = None
    scheme_count: int = 0
    states: tuple[Region, ...] = ()
    earliest_verified: date | None = None
    last_verified: date | None = None
    review_required_count: int = 0
    checked_on: date
    review_interval_days: int
    application_review_days: int
    attribution: LocalizedText
    coverage_note: LocalizedText
    authority_notice: LocalizedText
