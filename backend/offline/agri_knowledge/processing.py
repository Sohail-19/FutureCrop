"""Conservative processing of reviewed original summaries."""

import hashlib
import re
import unicodedata
from datetime import date
from typing import Literal

from pydantic import Field, field_validator, model_validator

from .schema import Category, Contract, Crop, Digest, Geography, Hazard, Language, Locator, Manifest, Slug, Source, official_url

CHUNK_SCHEMA = 1
MAX_WORDS = 260
SPACE_TRANSLATION = str.maketrans({"\u00a0": " ", "\u202f": " ", "‘": "'", "’": "'", "“": '"', "”": '"'})


def normalize_text(text: str) -> str:
    """Keep paragraph boundaries, visible hyphens, units, and original meaning."""
    text = unicodedata.normalize("NFC", text).translate(SPACE_TRANSLATION)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"\u00ad[ \t]*\n[ \t]*", "", text).replace("\u00ad", "")
    text = re.sub(r"(?<=[^\W\d_])-[ \t]*\n[ \t]*(?=[^\W\d_])", "-", text)
    paragraphs = re.split(r"\n[ \t]*\n", text)
    return "\n\n".join(part for paragraph in paragraphs if (part := " ".join(paragraph.split())))


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def section_chunks(sections: tuple[str, ...], limit: int = MAX_WORDS) -> tuple[str, ...]:
    """Pack whole reviewed sections in order. Ask for editorial boundaries on oversized sections."""
    if not 1 <= limit <= MAX_WORDS:
        raise ValueError("Invalid word limit.")
    chunks = []
    current = []
    words = 0
    for section in map(normalize_text, sections):
        if not section:
            continue
        count = len(section.split())
        if count > limit:
            raise ValueError("Oversized atomic section requires editorial review.")
        if words + count > limit:
            chunks.append("\n\n".join(current))
            current, words = [], 0
        current.append(section)
        words += count
    if current:
        chunks.append("\n\n".join(current))
    return tuple(chunks)


class Citation(Contract):
    source_id: Slug
    title: str
    publisher: str
    source_url: str | None
    original_language: Language
    publication_date: date | None
    publication_year: int | None
    verified_on: date
    verification: Literal["publisher_page", "indexed_publisher_extract", "project_review"]
    locators: tuple[Locator, ...] = ()
    source_checksum: Digest | None = None

    _valid_url = field_validator("source_url")(lambda url: None if url is None else official_url(url))


class PublicChunk(Contract):
    id: str
    citation: Citation
    lineage: tuple[Citation, ...] = ()
    content: str = Field(min_length=1, max_length=6000)
    language: Language
    crops: tuple[Crop, ...]
    categories: tuple[Category, ...]
    geography: Geography
    growth_stages: tuple[str, ...]
    seasons: tuple[str, ...]
    eligibility: Literal["public"]
    kind: Literal["original_summary", "internal_reference"]
    safety: tuple[Hazard, ...]
    review_status: Literal["educational", "authority_check", "review_required"]
    content_checksum: Digest
    limitations: tuple[str, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_content(self):
        if self.content_checksum != sha256_text(self.content):
            raise ValueError("Knowledge chunk checksum does not match.")
        if not re.fullmatch(re.escape(f"{self.citation.source_id}:{self.language}:") + r"[1-9][0-9]*", self.id):
            raise ValueError("Invalid knowledge chunk identity.")
        if self.kind == "internal_reference":
            if self.citation.source_url or self.citation.verification != "project_review" or not self.lineage:
                raise ValueError("Internal knowledge requires cited official evidence.")
        elif not self.citation.source_url or self.lineage:
            raise ValueError("Original summary requires a publisher citation.")
        if any(evidence.source_url is None for evidence in self.lineage):
            raise ValueError("Lineage requires public publisher citations.")
        for citation in (self.citation, *self.lineage):
            if citation.verification == "indexed_publisher_extract" and citation.locators:
                raise ValueError("Indexed evidence cannot establish precise citation locators.")
        return self


def _cite(source: Source) -> Citation:
    return Citation(
        source_id=source.id, title=source.title, publisher=source.publisher, source_url=source.original_url,
        original_language=source.language, publication_date=source.publication_date, publication_year=source.publication_year,
        verified_on=source.verified_on, verification=source.verification,
        locators=() if source.verification == "indexed_publisher_extract" else source.locators,
        source_checksum=source.expected_sha256,
    )


def public_chunks(manifest: Manifest) -> tuple[PublicChunk, ...]:
    """Only accept reviewed summaries. Local artifacts and extracted text are separate inputs."""
    by_id = {source.id: source for source in manifest.sources}
    chunks = []
    for source in sorted(by_id.values(), key=lambda item: item.id):
        evidence = tuple(by_id[item] for item in source.evidence_ids)
        if not {"citation", "original_summary"} <= set(source.public_material()):
            continue
        if any("citation" not in row.public_material() for row in evidence):
            continue
        for language in ("en", "hi"):
            # Each curated translation is an atomic semantic unit, including when it contains paragraphs.
            for position, content in enumerate(section_chunks((getattr(source.summary, language),)), 1):
                chunks.append(PublicChunk(
                    id=f"{source.id}:{language}:{position}", citation=_cite(source),
                    lineage=tuple(map(_cite, evidence)), content=content, language=language,
                    crops=source.crops, categories=source.categories, geography=source.geography,
                    growth_stages=source.growth_stages, seasons=source.seasons, eligibility="public",
                    kind="original_summary" if source.original_url else "internal_reference",
                    safety=source.safety, review_status=source.review_status, content_checksum=sha256_text(content),
                    limitations=source.limitations,
                ))
    return tuple(chunks)
