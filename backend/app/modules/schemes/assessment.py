"""Evidence-based screening of volunteered facts. This module does not read profiles."""

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal
from unicodedata import normalize

from pydantic import BeforeValidator, Field, StringConstraints

from ..profiles.schemas import AreaUnit, HECTARES_PER_UNIT
from .schemas import (
    CatalogModel, Claim, Condition, ConditionField, Freshness, Identifier, LocalizedText, SchemeDetail,
    SchemeStatus, Scope, Source, StateCode,
)

AssessmentState = Literal[
    "potentially_eligible", "conditions_not_met", "more_information_required",
    "official_verification_required", "information_requires_review",
]
ConditionState = Literal["satisfied", "not_satisfied", "missing", "official_verification"]
Role = Literal["required", "alternative", "exclusion", "official_check"]

INDIAN_STATES = frozenset("""
    AN AP AR AS BR CH CG DH DL GA GJ HR HP JK JH KA KL LA LD MP MH MN ML MZ NL OD PY PB RJ SK TN TS TR UP UK WB
""".split())


def _state(value: object) -> object:
    if not isinstance(value, str) or value not in INDIAN_STATES:
        raise ValueError("Expected an Indian state or union territory code")
    return value


def _number(value: object) -> object:
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        raise ValueError("Expected a JSON number")
    return value


IndianState = Annotated[StateCode, BeforeValidator(_state)]
Crop = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


class Landholding(CatalogModel):
    amount: Annotated[Decimal, Field(gt=0, le=1_000_000_000, max_digits=18, decimal_places=8), BeforeValidator(_number)]
    unit: AreaUnit

    @property
    def hectares(self) -> Decimal:
        return self.amount * Decimal(str(HECTARES_PER_UNIT[self.unit]))


class EligibilityFacts(CatalogModel):
    residence_state: IndianState | None = None
    farm_state: IndianState | None = None
    age_years: Annotated[int, Field(strict=True, ge=0, le=130)] | None = None
    landholding: Landholding | None = None
    land_tenure: Literal["owner", "tenant", "oral-lessee", "sharecropper", "other"] | None = None
    farmer_category: Literal[
        "small", "marginal", "farmer-self-help-group", "farmer-joint-liability-group", "other",
    ] | None = None
    crop: Annotated[tuple[Crop, ...], Field(min_length=1, max_length=12)] | None = None
    irrigation_available: Annotated[bool, Field(strict=True)] | None = None
    income_taxpayer: Annotated[bool, Field(strict=True)] | None = None
    scheme_participation: Annotated[tuple[Identifier, ...], Field(max_length=12)] | None = None


class AssessmentRequest(CatalogModel):
    scheme_id: Identifier
    facts: EligibilityFacts


class RecommendationRequest(CatalogModel):
    facts: EligibilityFacts


class EvaluatedCondition(Claim):
    role: Role
    state: ConditionState
    field: ConditionField | None = None
    alternative_group: int | None = None
    blocks_potential: bool = False


class Assessment(CatalogModel):
    catalog_version: Identifier
    scheme_id: Identifier
    name: LocalizedText
    scope: Scope
    state: AssessmentState
    scheme_status: SchemeStatus
    last_verified: date
    freshness: Freshness
    conditions: tuple[EvaluatedCondition, ...]
    missing_fields: tuple[ConditionField, ...]
    sources: tuple[Source, ...]
    limitations: tuple[Claim, ...]


class AssessmentGroup(CatalogModel):
    state: AssessmentState
    items: tuple[Assessment, ...]


class Recommendations(CatalogModel):
    catalog_version: Identifier
    groups: tuple[AssessmentGroup, ...]


# Order conveys evidence sufficiency, not likelihood of approval.
GROUP_ORDER: tuple[AssessmentState, ...] = (
    "potentially_eligible", "more_information_required", "official_verification_required",
    "information_requires_review", "conditions_not_met",
)


def _normalized(value: str) -> str:
    return " ".join(normalize("NFKC", value).casefold().split())


def _result(condition: Condition, facts: EligibilityFacts) -> ConditionState:
    if condition.field == "scheme_specific":
        return "official_verification"
    value = (
        facts.landholding.hectares if facts.landholding else None
    ) if condition.field == "landholding_hectares" else getattr(facts, condition.field)
    if value is None:
        return "missing"
    match condition.operator:
        case "one_of":
            options = {_normalized(option) for option in condition.operand}
            values = value if isinstance(value, tuple) else (value,)
            match_term = any(_normalized(entry) in options for entry in values)
        case "equals":
            match_term = condition.operand is value
        case "at_least":
            match_term = value >= Decimal(str(condition.operand))
        case "at_most":
            match_term = value <= Decimal(str(condition.operand))
    return "satisfied" if match_term else "not_satisfied"


def _evaluate(
    rule: Condition, facts: EligibilityFacts, role: Role, group: int | None = None,
) -> EvaluatedCondition:
    return EvaluatedCondition(
        text=rule.text, source_ids=rule.source_ids, role=role, state=_result(rule, facts),
        field=rule.field, alternative_group=group,
    )


def _official(claim: Claim, role: Role = "official_check", *, blocks_potential: bool = False) -> EvaluatedCondition:
    return EvaluatedCondition(
        text=claim.text, source_ids=claim.source_ids, role=role, state="official_verification",
        blocks_potential=blocks_potential,
    )


def assess_scheme(detail: SchemeDetail, facts: EligibilityFacts, catalog_version: str) -> Assessment:
    """Apply only machine-readable reviewed rules. An exclusion match is disqualifying."""
    scheme = detail.scheme
    rules = scheme.eligibility
    required = tuple(_evaluate(rule, facts, "required") for rule in rules.required)
    exclusions = tuple(_evaluate(rule, facts, "exclusion") for rule in rules.exclusions)
    alternatives = tuple(
        tuple(_evaluate(rule, facts, "alternative", position) for rule in group)
        for position, group in enumerate(rules.alternatives, start=1)
    )
    unresolved = tuple(group for group in alternatives if all(row.state != "satisfied" for row in group))
    missing = tuple(dict.fromkeys(
        row.field for row in (*required, *exclusions, *(row for group in unresolved for row in group))
        if row.state == "missing" and row.field is not None
    ))
    outcome: AssessmentState
    if detail.freshness.information_review_required:
        outcome = "information_requires_review"
    elif (
        any(row.state == "satisfied" for row in exclusions)
        or any(row.state == "not_satisfied" for row in required)
        or any(all(row.state == "not_satisfied" for row in group) for group in unresolved)
    ):
        outcome = "conditions_not_met"
    elif missing:
        outcome = "more_information_required"
    elif (
        scheme.coverage == "notified_areas"
        or any(item.blocks_potential for item in (*rules.official_checks, *scheme.explicit_exclusions))
        or any(row.state == "official_verification" for row in (*required, *exclusions))
        or unresolved
        or not any(
            row.state == "satisfied" and row.field not in {"farm_state", "residence_state"}
            for row in (*required, *(row for group in alternatives for row in group))
        )
    ):
        # Geography alone, or a notice without executable requirements, cannot establish a positive screen.
        outcome = "official_verification_required"
    else:
        outcome = "potentially_eligible"
    official = (*(_official(item, blocks_potential=item.blocks_potential) for item in rules.official_checks),
                *(_official(item) for item in rules.unknown_information))
    if scheme.coverage == "notified_areas" or (scheme.states and not any(row.field == "farm_state" for row in required)):
        official += (_official(scheme.geography, blocks_potential=True),)
    return Assessment(
        catalog_version=catalog_version, scheme_id=scheme.id, name=scheme.name, scope=scheme.scope, state=outcome,
        scheme_status=scheme.status, last_verified=scheme.last_verified, freshness=detail.freshness,
        conditions=(*required, *(row for group in alternatives for row in group), *exclusions,
                    *(_official(item, "exclusion", blocks_potential=item.blocks_potential)
                      for item in scheme.explicit_exclusions), *official),
        missing_fields=missing, sources=scheme.sources, limitations=scheme.limitations,
    )
