"""Extract reviewed local copies for research, separately from public indexing."""

import logging
import re
import unicodedata
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Literal

from .acquire import read_artifact
from app.modules.assistant.knowledge_records.processing import normalize_text
from app.modules.assistant.knowledge_records.schema import Contract, Digest, Language, Manifest, Slug, Source

MAX_PAGES = 150
MAX_PAGE_TEXT = 150_000
BLOCK_TAGS = frozenset({"div", "article", "main", "p", "li", "tr", "h1", "h2", "h3", "h4"})
DISCARD_TAGS = frozenset({"script", "style", "svg", "noscript", "form", "nav", "footer", "input", "button"})
VOID_TAGS = frozenset({"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param",
                       "source", "track", "wbr"})


class ResearchPage(Contract):
    physical_page: int | None
    printed_label: str | None = None
    headings: tuple[str, ...] = ()
    original_text: str
    normalized_text: str
    issues: tuple[str, ...] = ()


class ResearchExtraction(Contract):
    source_id: Slug
    title: str
    publisher: str
    original_language: Language
    checksum: Digest
    eligibility: Literal["restricted_research"] = "restricted_research"
    kind: Literal["extracted_text"] = "extracted_text"
    pages: tuple[ResearchPage, ...]


class _ArticleParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack: list[tuple[str, bool, bool]] = []
        self.parts: list[str] = []
        self.headings: list[str] = []
        self._heading: list[str] | None = None
        self.table = False

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == "meta" and attributes.get("property") == "og:title" and attributes.get("content"):
            self.headings.append(normalize_text(attributes["content"]))
        selected = any(entry[1] for entry in self.stack)
        hidden = any(entry[2] for entry in self.stack)
        # Permit only an identified publication body. Page chrome and forms are outside extraction.
        selected = selected or tag in {"article", "main"} or attributes.get("id") == "pibReleaseBody"
        hidden = hidden or (tag in DISCARD_TAGS and selected)
        if tag not in VOID_TAGS:
            self.stack.append((tag, selected, hidden))
        if selected and not hidden:
            if tag in BLOCK_TAGS or tag == "br":
                self.parts.append("\n\n")
            if tag.startswith("h") and tag[1:].isdigit():
                self._heading = []
            if tag == "table":
                self.table = True

    def handle_endtag(self, tag):
        found = next((index for index in range(len(self.stack) - 1, -1, -1) if self.stack[index][0] == tag), None)
        if found is None:
            return
        _, selected, hidden = self.stack[found]
        if selected and not hidden:
            if tag.startswith("h") and tag[1:].isdigit() and self._heading is not None:
                heading = normalize_text("".join(self._heading))
                if heading:
                    self.headings.append(heading)
                self._heading = None
            if tag in BLOCK_TAGS:
                self.parts.append("\n\n")
        del self.stack[found:]

    def handle_data(self, data):
        if self.stack and self.stack[-1][1] and not self.stack[-1][2]:
            self.parts.append(data)
            if self._heading is not None:
                self._heading.append(data)


def _text_issues(text: str) -> list[str]:
    issues = []
    if "\ufffd" in text or re.search(r"\(cid:\d+\)", text):
        issues.append("broken_text_encoding")
    if text.strip() and not any(unicodedata.category(char).startswith("L") for char in text):
        issues.append("unreliable_text")
    return issues


def _html(path: Path) -> tuple[ResearchPage, ...]:
    parser = _ArticleParser()
    try:
        markup = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        markup = path.read_text(encoding="utf-8", errors="replace")
    parser.feed(markup)
    raw = "".join(parser.parts).strip()
    issues = _text_issues(raw)
    if not raw:
        issues.append("missing_article_section")
    if parser.table:
        issues.append("table_cells_not_reconstructed")
    return (ResearchPage(physical_page=None, headings=tuple(parser.headings),
                         original_text=raw, normalized_text=normalize_text(raw), issues=tuple(issues)),)


def _pdf_outline(reader) -> dict[int, tuple[str, ...]]:
    titles: dict[int, list[str]] = {}

    def visit(rows, depth=0):
        if depth >= 12:
            return
        for item in rows:
            if isinstance(item, list):
                visit(item, depth + 1)
            else:
                page = reader.get_destination_page_number(item)
                if page is not None and page >= 0 and item.title:
                    titles.setdefault(page, []).append(normalize_text(item.title))

    visit(reader.outline)
    return {page: tuple(dict.fromkeys(items)) for page, items in titles.items()}


def _has_page_images(page) -> bool:
    resources = page.get("/Resources")
    if resources is None:
        return False
    xobjects = resources.get_object().get("/XObject")
    return bool(xobjects and any(obj.get_object().get("/Subtype") == "/Image"
                                for obj in xobjects.get_object().values()))


def _remove_repeat_margins(pages: tuple[ResearchPage, ...], title: str) -> tuple[ResearchPage, ...]:
    edges = Counter()
    for page in pages:
        lines = [line.strip() for line in page.original_text.splitlines() if line.strip()]
        if len(lines) >= 4:
            edges.update({lines[0], lines[-1]})
    # Remove only exact recurring running document titles. Other repeated warnings and measurements remain.
    protected = re.compile(r"\d|not|never|warning|caution|danger|risk|avoid|नहीं|सावधान|चेतावनी", re.I)
    repeated = {line for line, count in edges.items()
                if count >= max(3, len(pages) * 0.6) and 15 <= len(line) <= 120
                and normalize_text(line).casefold() in title.casefold() and not protected.search(line)}
    if not repeated:
        return pages
    result = []
    for page in pages:
        lines = page.original_text.strip().splitlines()
        retained = [line for index, line in enumerate(lines)
                    if not (index in (0, len(lines) - 1) and line.strip() in repeated)]
        result.append(page.model_copy(update={"normalized_text": normalize_text("\n".join(retained))}))
    return tuple(result)


class _LayoutIssues(logging.Handler):
    def __init__(self):
        super().__init__()
        self.issues: set[str] = set()

    def emit(self, record):
        message = record.getMessage()
        if "Rotated text discovered" in message:
            self.issues.add("rotated_text_not_retained")
        if "uninterpretable font" in message:
            self.issues.add("broken_text_encoding")


def _pdf(path: Path, title: str) -> tuple[ResearchPage, ...]:
    try:
        from pypdf import PdfReader
        from pypdf.errors import PdfReadError
    except ModuleNotFoundError:
        raise ValueError("Install the locked knowledge-extract group for PDF research extraction.") from None

    with path.open("rb") as stream:
        reader = PdfReader(stream, strict=False)
        if reader.is_encrypted or len(reader.pages) > MAX_PAGES:
            raise ValueError("Encrypted or oversized research PDF requires separate review.")
        try:
            outline = _pdf_outline(reader)
            labels = reader.page_labels if "/PageLabels" in reader.root_object else None
        except (PdfReadError, KeyError, TypeError, ValueError):
            outline, labels = {}, None
        pages = []
        for index, page in enumerate(reader.pages):
            issues = []
            layout_warnings = _LayoutIssues()
            logger = logging.getLogger("pypdf._text_extraction._layout_mode._fixed_width_page")
            logger.addHandler(layout_warnings)
            try:
                raw = page.extract_text(extraction_mode="layout") or ""
            except (PdfReadError, KeyError, UnicodeError, TypeError, ValueError):
                raw = ""
                issues.append("unreliable_text")
            finally:
                logger.removeHandler(layout_warnings)
            issues.extend(sorted(layout_warnings.issues))
            if len(raw) > MAX_PAGE_TEXT:
                raw = ""
                issues.append("page_text_exceeded_limit")
            issues.extend(_text_issues(raw))
            if not raw.strip() and not issues:
                issues.append("scanned_without_text" if _has_page_images(page) else "empty_page")
            if re.search(r"\btable\b|[^\s].*\S {3,}\S+ {3,}\S", raw, flags=re.I):
                issues.append("table_cells_not_reconstructed")
            headings = outline.get(index, ())
            if not headings and raw.strip():
                issues.append("no_verified_section_marker")
            pages.append(ResearchPage(
                physical_page=index + 1, printed_label=labels[index] if labels and index < len(labels) else None,
                headings=headings, original_text=raw, normalized_text=normalize_text(raw), issues=tuple(dict.fromkeys(issues)),
            ))
    return _remove_repeat_margins(tuple(pages), title)


def extract_local(source: Source, artifact_root: Path) -> ResearchExtraction | None:
    if not source.rights.local_research:
        return None
    receipt = read_artifact(source, artifact_root)
    if receipt is None:
        return None
    path = artifact_root / source.id / receipt.filename
    pages = _pdf(path, source.title) if receipt.filename == "source.pdf" else _html(path)
    return ResearchExtraction(
        source_id=source.id, title=source.title, publisher=source.publisher, original_language=source.language,
        checksum=receipt.sha256, pages=pages,
    )


def extract_research(manifest: Manifest, artifact_root: Path) -> dict:
    """Write local research snapshots only under the ignored acquisition directory."""
    research = artifact_root / "research"
    extracted = []
    for source in manifest.sources:
        result = extract_local(source, artifact_root)
        if result is None:
            continue
        research.mkdir(parents=True, exist_ok=True, mode=0o700)
        with NamedTemporaryFile(dir=research, delete=False) as staging:
            temporary = Path(staging.name)
            try:
                staging.write((result.model_dump_json(indent=2) + "\n").encode("utf-8"))
                staging.close()
                temporary.replace(research / f"{result.source_id}.json")
            finally:
                temporary.unlink(missing_ok=True)
        extracted.append(result)
    return {
        "documents": len(extracted),
        "page_records": sum(len(row.pages) for row in extracted),
        "pdf_pages": sum(page.physical_page is not None for row in extracted for page in row.pages),
        "issues": dict(sorted(Counter(issue for row in extracted for page in row.pages for issue in page.issues).items())),
        "documents_by_source": {row.source_id: {"pages": len(row.pages),
            "with_text": sum(bool(page.normalized_text) for page in row.pages),
            "printed_labels": sum(page.printed_label is not None for page in row.pages),
            "with_section_headings": sum(bool(page.headings) for page in row.pages)} for row in extracted},
    }
