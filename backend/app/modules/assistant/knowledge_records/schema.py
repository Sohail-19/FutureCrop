"""Contracts for curated agricultural references. All publisher access is opt-in."""

import json
from datetime import date
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import parse_qsl, unquote, urlsplit

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1200)]
Slug = Annotated[str, StringConstraints(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=82)]
Digest = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
DEFAULT_MANIFEST = Path(__file__).with_name("sources.json")
Language = Literal["en", "hi"]
Crop = Literal["rice", "wheat", "maize", "mustard", "potato", "cotton", "sugarcane"]
Category = Literal["cultivation", "soil_nutrients", "water_weather", "crop_health", "markets", "government_support"]
Hazard = Literal["pesticides", "fertilizer_dosage", "chemical_mixing", "disease_treatment", "severe_weather",
                 "financial_decisions", "government_eligibility"]
Permission = Literal["allowed", "conditional", "unknown", "withheld"]

# Exact publisher hosts only. This offline tool is not a general-purpose downloader.
OFFICIAL_HOSTS = frozenset({
    "www.fao.org", "openknowledge.fao.org", "icar.gov.in", "www.icar.gov.in", "epubs.icar.org.in",
    "agritech.tnau.ac.in", "www.agritech.tnau.ac.in", "pau.edu", "mausam.imd.gov.in", "niphm.gov.in",
    "agriculture.uk.gov.in", "soilhealth.dac.gov.in", "www.nic.gov.in", "www.pib.gov.in",
    "static.pib.gov.in", "ies.gov.in", "www.enam.gov.in", "enam.gov.in", "www.agmarknet.gov.in",
    "agmarknet.gov.in", "www.data.gov.in", "data.gov.in", "www.pmkisan.gov.in", "pmkisan.gov.in", "rbi.org.in",
    "mahadbt.maharashtra.gov.in", "www.extension.iastate.edu", "cipotato.org",
})
PUBLIC_QUERY_KEYS = frozenset({"lang", "reg", "ModuleId", "NoteId", "PRID", "id", "str", "page"})
# Reuse only reviewed public project reference surfaces. Private profiles, live responses, and observations
# do not have a permitted project reference path.
REFERENCE_PATHS = frozenset({
    "docs/CROP_SOIL_GUIDANCE.md", "docs/WEATHER_ADVISORIES.md", "docs/MARKET_DATA.md",
    "docs/GOVERNMENT_SCHEMES.md", "backend/app/modules/crop/references.py",
    "backend/app/modules/weather/advisory_rules.py", "backend/app/modules/schemes/catalog.json",
})


def official_url(value: str) -> str:
    try:
        parsed = urlsplit(value)
        query = parse_qsl(parsed.query, strict_parsing=True, max_num_fields=8)
    except ValueError:
        raise ValueError("Invalid publisher URL.") from None
    if (
        parsed.scheme != "https" or parsed.netloc not in OFFICIAL_HOSTS or not parsed.path.startswith("/")
        or any(char.isspace() or ord(char) < 32 or char == "\\" for char in value)
        or any(part in {".", ".."} for part in unquote(parsed.path).split("/"))
        or unquote(parsed.path).startswith("//")
        or any(key not in PUBLIC_QUERY_KEYS or not val.isascii() or not val.isalnum() for key, val in query)
    ):
        raise ValueError("Use a reviewed HTTPS publisher URL with public parameters.")
    return value


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Localized(Contract):
    en: Text
    hi: Text


class Locator(Contract):
    page: int | None = Field(default=None, ge=1)
    section: Text | None = None
    heading: Text | None = None

    @model_validator(mode="after")
    def has_location(self):
        if self.page is None and self.section is None and self.heading is None:
            raise ValueError("Supply an actual page, section or heading.")
        return self


class Geography(Contract):
    scope: Literal["international", "national", "state", "agro_climatic", "unknown"]
    countries: tuple[Annotated[str, StringConstraints(pattern=r"^[A-Z]{2}$")], ...] = ()
    states: tuple[Annotated[str, StringConstraints(pattern=r"^IN-[A-Z]{2}$")], ...] = ()
    regions: tuple[Text, ...] = ()

    @model_validator(mode="after")
    def describes_scope(self):
        if self.scope in {"national", "state", "agro_climatic"} and not self.countries:
            raise ValueError("Geographic scope needs a country.")
        if self.states and "IN" not in self.countries:
            raise ValueError("Indian state codes require India in the country list.")
        if (self.scope == "state" and not self.states) or (self.scope == "agro_climatic" and not self.regions):
            raise ValueError("Provide the documented state or agro-climatic region.")
        if self.scope == "unknown" and (self.countries or self.states or self.regions):
            raise ValueError("Unknown scope cannot assert a geographic area.")
        return self


class Rights(Contract):
    citation: bool
    original_summary: bool
    local_research: bool
    raw_redistribution: Permission
    public_passages: Permission
    basis: Text
    evidence_url: str | None = None

    _url = field_validator("evidence_url")(lambda value: None if value is None else official_url(value))

    @model_validator(mode="after")
    def public_permission_needs_evidence(self):
        if "allowed" in (self.raw_redistribution, self.public_passages) and not self.evidence_url:
            raise ValueError("Permission to publish documents or passages needs source-specific evidence.")
        return self


class Translation(Contract):
    language: Language
    url: str

    _url = field_validator("url")(official_url)


class Source(Contract):
    id: Slug
    title: Text
    publisher: Text
    origin: Literal["official_document", "project_reference"]
    original_url: str | None = None
    document_type: Literal["web_page", "faq", "manual", "guideline", "advisory", "article", "portal", "project_reference"]
    publication_date: date | None = None
    publication_year: int | None = Field(default=None, ge=1900, le=2100)
    revision: Text | None = None
    verified_on: date
    verification: Literal["publisher_page", "indexed_publisher_extract", "project_review"] = "publisher_page"
    language: Language
    translations: tuple[Translation, ...] = ()
    geography: Geography
    crops: tuple[Crop, ...] = ()
    categories: tuple[Category, ...] = Field(min_length=1)
    seasons: tuple[Text, ...] = ()
    growth_stages: tuple[Text, ...] = ()
    rights: Rights
    locators: tuple[Locator, ...] = Field(min_length=1)
    artifact_format: Literal["html", "pdf"] | None = None
    expected_sha256: Digest | None = None
    project_path: str | None = None
    evidence_ids: tuple[Slug, ...] = ()
    summary: Localized
    limitations: tuple[Text, ...] = Field(min_length=1)
    review_status: Literal["educational", "authority_check", "review_required"]
    safety: tuple[Hazard, ...] = ()

    _url = field_validator("original_url")(lambda value: None if value is None else official_url(value))

    @model_validator(mode="after")
    def verify_provenance(self):
        if self.origin == "official_document":
            if (not self.original_url or self.project_path or self.evidence_ids
                or self.document_type == "project_reference" or self.verification == "project_review"):
                raise ValueError("Official records need a publisher URL and a document type.")
            if self.rights.local_research and (not self.artifact_format or not self.rights.evidence_url):
                raise ValueError("Local acquisition requires a document format and evidence of permission.")
        elif (
            self.project_path not in REFERENCE_PATHS or self.document_type != "project_reference"
            or not self.evidence_ids or self.original_url or self.artifact_format or self.rights.local_research
            or self.verification != "project_review"
        ):
            raise ValueError("Project references need a reviewed public path and registered official evidence.")
        if self.expected_sha256 and (not self.artifact_format or not self.rights.local_research):
            raise ValueError("A digest pin requires an eligible local artifact.")
        if self.publication_date and (
            self.publication_date > self.verified_on
            or self.publication_year not in {None, self.publication_date.year}
        ):
            raise ValueError("Publication date conflicts with the year or verification date.")
        if self.publication_year and self.publication_year > self.verified_on.year:
            raise ValueError("Publication year follows verification.")
        if any(edition.language == self.language for edition in self.translations) or len({
            edition.language for edition in self.translations
        }) != len(self.translations):
            raise ValueError("Translations must have different, distinct languages.")
        if self.safety and self.review_status == "educational":
            raise ValueError("Sensitive topics require an authority check or further review.")
        return self

    def public_material(self) -> tuple[str, ...]:
        """List allowed public forms. Keep conditional or unclear third-party rights closed."""
        return tuple(kind for kind, permitted in (
            ("citation", self.rights.citation), ("original_summary", self.rights.original_summary),
            ("raw_document", self.rights.raw_redistribution == "allowed"),
            ("extracted_passages", self.rights.public_passages == "allowed")
        ) if permitted)


class Manifest(Contract):
    schema_version: Literal[1] = 1
    sources: tuple[Source, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def distinct_sources(self):
        by_id = {source.id: source for source in self.sources}
        if len(by_id) != len(self.sources):
            raise ValueError("Duplicate source identifier.")
        urls = []
        for source in self.sources:
            if source.original_url:
                url = urlsplit(source.original_url)
                urls.append((url.netloc, unquote(url.path), tuple(sorted(parse_qsl(url.query)))))
        pins = [source.expected_sha256 for source in self.sources if source.expected_sha256]
        if len(urls) != len(set(urls)) or len(pins) != len(set(pins)):
            raise ValueError("Duplicate source URL or pinned checksum.")
        for source in self.sources:
            for evidence in source.evidence_ids:
                if evidence not in by_id or by_id[evidence].origin != "official_document":
                    raise ValueError("Project reference must cite registered official documents.")
        return self

    @classmethod
    def read(cls, path: Path):
        return cls.model_validate_json(path.read_bytes())

    def canonical_bytes(self) -> bytes:
        ordered = sorted(self.sources, key=lambda source: source.id)
        data = {
            "schema_version": self.schema_version,
            "sources": [source.model_dump(mode="json", exclude_defaults=True, exclude_none=True) for source in ordered],
        }
        return (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


class Receipt(Contract):
    source_id: Slug
    original_url: str
    retrieved_at: AwareDatetime
    method: Literal["download", "verified_import"]
    sha256: Digest
    byte_count: int = Field(gt=0)
    filename: Literal["source.pdf", "source.html"]

    _url = field_validator("original_url")(official_url)
